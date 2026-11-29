import { useEffect, useRef } from 'react';

/**
 * Memanggil onFrame(tMs) sekali per frame video baru.
 * tMs = performance.now() saat frame diproses (dipakai sebagai sumbu waktu sinyal).
 * Kalau onFrame melempar error, error diteruskan ke onError dan loop TETAP berjalan.
 */
export function useFrameLoop(videoRef, active, onFrame, onError) {
  const frameRef = useRef(onFrame);
  const errorRef = useRef(onError);
  frameRef.current = onFrame;
  errorRef.current = onError;

  useEffect(() => {
    const video = videoRef.current;
    if (!active || !video) return undefined;

    let stopped = false;
    let handle = 0;
    const useRVFC = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
    const schedule = () => {
      handle = useRVFC ? video.requestVideoFrameCallback(tick) : requestAnimationFrame(tick);
    };

    function tick() {
      if (stopped) return;
      schedule();                         // jadwalkan frame berikutnya lebih dulu
      if (video.readyState < 2) return;
      try {
        frameRef.current(performance.now());
      } catch (err) {
        errorRef.current?.(err);
      }
    }
    schedule();

    return () => {
      stopped = true;
      if (useRVFC) video.cancelVideoFrameCallback(handle);
      else cancelAnimationFrame(handle);
    };
  }, [videoRef, active]);
}
