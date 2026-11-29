import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Status: 'idle' | 'requesting' | 'running' | 'denied' | 'unavailable' | 'error'
 */
export function useCamera(videoRef, { width, height }) {
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState(null);
  const streamRef = useRef(null);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus('unavailable');
      setError('Browser tidak mendukung kamera, atau halaman tidak dibuka lewat HTTPS.');
      return;
    }
    setStatus('requesting');
    setError(null);
    // Kalau lama tidak ada jawaban, biasanya pop-up izin kamera tertutup/terlewat.
    const hint = setTimeout(() => {
      setError('Belum ada respons dari kamera. Cek pop-up izin kamera di address bar (ikon kamera/gembok), '
        + 'dan pastikan kamera tidak sedang dipakai aplikasi lain.');
    }, 8000);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: width }, height: { ideal: height }, facingMode: 'user' },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      video.srcObject = stream;
      await video.play();
      clearTimeout(hint);
      setError(null);
      setStatus('running');
    } catch (err) {
      clearTimeout(hint);
      stop();
      if (err.name === 'NotAllowedError' || err.name === 'SecurityError') {
        setStatus('denied');
        setError('Izin kamera ditolak. Klik ikon kamera/gembok di address bar, izinkan kamera, lalu muat ulang halaman.');
      } else if (err.name === 'NotReadableError' || err.name === 'TrackStartError' || err.name === 'AbortError') {
        setStatus('error');
        setError('Kamera sedang dipakai aplikasi lain (misalnya run_local.py, Zoom, atau tab lain). '
          + 'Tutup aplikasi itu, lalu klik Mulai Kamera lagi.');
      } else if (err.name === 'NotFoundError' || err.name === 'OverconstrainedError') {
        setStatus('unavailable');
        setError('Kamera tidak ditemukan.');
      } else {
        setStatus('error');
        setError(`Kamera gagal dibuka: ${err.message}`);
      }
    }
  }, [videoRef, width, height, stop]);

  useEffect(() => stop, [stop]);

  return { status, error, start };
}
