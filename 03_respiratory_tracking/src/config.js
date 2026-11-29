// Lokasi file yang dimuat aplikasi (semua dari folder public/, bukan CDN).
// BASE_URL = './' supaya tetap jalan di sub-path GitHub Pages.
const BASE = import.meta.env.BASE_URL;

export const PATHS = {
  opencv: `${BASE}opencv/opencv.js`,
  haarCascade: `${BASE}cascades/haarcascade_frontalface_default.xml`,
  mediapipeWasm: `${BASE}mediapipe/wasm`,
  poseModel: `${BASE}models/pose_landmarker_full.task`,
};
