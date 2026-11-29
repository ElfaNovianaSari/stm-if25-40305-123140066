// Membuat detektor wajah Haar dari file XML (dipakai Metode A di dalam Web Worker).

/** Salin file Haar cascade ke filesystem virtual OpenCV.js, lalu buat detektornya. */
export async function loadFaceDetector(cv, xmlUrl) {
  const response = await fetch(xmlUrl);
  if (!response.ok) throw new Error('Gagal memuat Haar cascade.');
  const data = new Uint8Array(await response.arrayBuffer());
  const fileName = 'haarcascade_frontalface_default.xml';
  try {
    cv.FS_unlink(`/${fileName}`);
  } catch {
    // belum ada, tidak apa-apa
  }
  cv.FS_createDataFile('/', fileName, data, true, false, false);
  const detector = new cv.CascadeClassifier();
  if (!detector.load(fileName)) throw new Error('Haar cascade tidak bisa dibaca.');
  return detector;
}
