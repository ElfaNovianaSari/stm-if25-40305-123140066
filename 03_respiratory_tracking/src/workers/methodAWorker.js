// Web Worker untuk Metode A: OpenCV.js dimuat dan dijalankan di thread terpisah,
// supaya halaman tetap responsif walaupun deteksi wajah / optical flow berat.
//
// Pesan dari halaman:
//   { type: 'init', opencvUrl, haarUrl }             -> { type: 'progress', step } ... { type: 'ready' }
//   { type: 'frame', time, width, height, buffer }   -> { type: 'result', time, result, procMs }
//   { type: 'recalibrate' } / { type: 'moveRoi', down, side }
// Kalau ada error -> { type: 'error', stage, message }
import { MethodA } from '../methods/methodA.js';
import { loadFaceDetector } from '../lib/loadOpenCV.js';

let cv = null;
let tracker = null;

const progress = (step) => {
  console.log(`[Metode A] ${step}`);
  self.postMessage({ type: 'progress', step });
};

self.onmessage = async ({ data: msg }) => {
  try {
    if (msg.type === 'init') {
      progress('worker aktif');
      cv = await loadOpenCVInWorker(msg.opencvUrl);
      progress('memuat Haar cascade');
      const detector = await loadFaceDetector(cv, msg.haarUrl);
      tracker = new MethodA(cv, detector);
      progress('siap');
      self.postMessage({ type: 'ready' });
    } else if (msg.type === 'frame' && tracker) {
      const image = new ImageData(new Uint8ClampedArray(msg.buffer), msg.width, msg.height);
      const frame = cv.matFromImageData(image);
      const start = performance.now();
      const result = tracker.process(frame, msg.time);
      frame.delete();
      self.postMessage({ type: 'result', time: msg.time, result, procMs: performance.now() - start });
    } else if (msg.type === 'recalibrate') {
      tracker?.recalibrate();
    } else if (msg.type === 'moveRoi') {
      tracker?.moveRoi(msg.down, msg.side);
    }
  } catch (err) {
    console.error('[Metode A] error:', err);
    self.postMessage({ type: 'error', stage: msg.type, message: String(err?.message ?? err) });
  }
};

/** Jalankan opencv.js (skrip UMD) di dalam worker, lalu tunggu sampai runtime siap. */
async function loadOpenCVInWorker(url) {
  progress('mengunduh opencv.js');
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Gagal mengunduh OpenCV.js (HTTP ${response.status}).`);
  const code = await response.text();

  progress(`menjalankan opencv.js (${(code.length / 1e6).toFixed(1)} MB)`);
  // Dijalankan di cakupan global worker, sehingga opencv.js mendaftarkan `self.cv`.
  new Function(code).call(self);

  progress('menyiapkan runtime OpenCV');
  let module = self.cv;
  if (module && typeof module.then === 'function' && !module.Mat) {
    // Beberapa versi mengekspor Promise / objek "thenable" yang selesai saat runtime siap.
    module = await new Promise((resolve) => {
      module.then((ready) => {
        if (ready && typeof ready === 'object') delete ready.then;   // cegah await berulang tanpa akhir
        resolve(ready);
      });
    });
  }
  const started = performance.now();
  while (!module?.Mat) {
    if (performance.now() - started > 45000) throw new Error('Runtime OpenCV tidak siap dalam 45 detik.');
    await new Promise((resolve) => setTimeout(resolve, 100));
    module = module?.Mat ? module : self.cv;
  }
  return module;
}
