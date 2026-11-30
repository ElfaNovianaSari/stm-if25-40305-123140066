// Semua parameter pipeline. Nilainya SAMA dengan backend/config.py
// (versi Python dipakai untuk uji lokal; versi ini dipakai di web).

// --- Kamera ---
export const CAMERA_WIDTH = 640;
export const CAMERA_HEIGHT = 480;

// --- Metode A (klasik) ---
export const HAAR_SCALE_FACTOR = 1.1;
export const HAAR_MIN_NEIGHBORS = 5;
export const HAAR_MIN_FACE_PX = 60;
export const CALIBRATION_FRAMES = 5;
export const CALIBRATION_MAX_SHIFT_PX = 8;

export const ROI_SIDE_OFFSET = 1.0;
export const ROI_DOWN_OFFSET = 1.0;
export const ROI_WIDTH = 1.2;
export const ROI_HEIGHT = 0.6;
export const ROI_MARGIN_PX = 16;

export const USE_CLAHE = true;
export const USE_BLUR = true;
export const CLAHE_CLIP_LIMIT = 2.0;
export const CLAHE_TILE_GRID = 8;
export const BLUR_KERNEL = 5;

export const TRACKER = 'lk';                 // 'lk' atau 'farneback'
export const AGGREGATION = 'trimmed_mean';   // 'trimmed_mean' atau 'median'
export const TRIM_FRACTION = 0.1;
export const LK_MAX_POINTS = 30;
export const LK_QUALITY = 0.01;
export const LK_MIN_DISTANCE = 5;
export const LK_WINDOW = 21;
export const LK_PYRAMID_LEVELS = 3;
export const LK_MIN_POINTS = 5;
export const LK_REDETECT_FRACTION = 0.5;
export const LK_REDETECT_SECONDS = 10;
export const LOST_FRAMES_RECALIBRATE = 10;

// Farneback (hanya dipakai kalau TRACKER = 'farneback')
export const FARNEBACK_WINDOW = 15;

// --- Metode B (pose) ---
export const MIN_VISIBILITY = 0.5;

// --- Sinyal ---
export const BUFFER_SECONDS = 35;
export const CHART_SECONDS = 30;
export const MIN_DATA_SECONDS = 15;
export const MAX_FRAME_GAP_SECONDS = 2.0;

export const RESAMPLE_HZ = 10;
export const ANALYSIS_EVERY_SECONDS = 1.0;

export const MOTION_SMOOTH_SECONDS = 0.5;
export const MOTION_THRESHOLD = 3.0;
export const MOTION_PAD_SECONDS = 1.0;
export const MOTION_MAX_FRACTION = 0.2;

export const BANDPASS_LOW_HZ = 0.1;
export const BANDPASS_HIGH_HZ = 0.7;

export const WINDOW_SECONDS = 20;
export const EDGE_SECONDS = 1.0;
export const MIN_COVERAGE = 0.7;

export const PEAK_MIN_DISTANCE_SECONDS = 1.5;
export const PEAK_PROMINENCE = 1.0;
export const MIN_PEAKS = 3;
export const FFT_SIZE = 1024;
export const FFT_MIN_QUALITY = 0.6;
export const MAX_DISAGREEMENT_BPM = 3.0;
export const SMOOTHING_COUNT = 5;

// Koefisien Butterworth orde 2, band-pass 0.1–0.7 Hz, fs 10 Hz (bentuk SOS).
// Dihitung dengan scipy: butter(2, [0.1, 0.7], btype="bandpass", fs=10, output="sos"),
// beserta kondisi awal sosfilt_zi dan padlen default sosfiltfilt.
export const BANDPASS_SOS = [
  [0.02785976611713602, 0.05571953223427204, 0.02785976611713602, 1, -1.508924752924338, 0.6360497210788614],
  [1, -2, 1, 1, -1.9180685547852867, 0.9227572760595867],
];
export const BANDPASS_ZI = [
  [0.8487505967903869, -0.5297080107050333],
  [-0.8766103629075228, 0.8766103629075228],
];
export const BANDPASS_PADLEN = 15;

// --- Pemandu napas ---
export const PACER_RATES = [6, 12, 20, 30];
export const PACER_INHALE_FRACTION = 0.4;
