"""
Semua parameter program dikumpulkan di sini supaya mudah diubah saat tuning.
(Lihat dokumen rancangan, bagian 12 "Parameter awal dan rentang tuning".)
"""
from pathlib import Path

# Folder 03_respiratory_tracking/
PROJECT_DIR = Path(__file__).resolve().parent.parent


# ---------------------------------------------------------------------------
# Kamera
# ---------------------------------------------------------------------------
CAMERA_INDEX = 0       # ganti ke 1, 2, ... kalau punya lebih dari satu kamera
CAMERA_WIDTH = 640
CAMERA_HEIGHT = 480
CAMERA_FPS = 30        # permintaan ke kamera; di cahaya redup webcam bisa turun sendiri ke ±7.5


# ---------------------------------------------------------------------------
# Metode A (klasik): Haar sekali -> ROI bahu -> CLAHE + blur -> optical flow
# ---------------------------------------------------------------------------
# Kalibrasi: wajah harus terdeteksi di posisi yang sama selama beberapa frame.
HAAR_SCALE_FACTOR = 1.1
HAAR_MIN_NEIGHBORS = 5
HAAR_MIN_FACE_PX = 60
CALIBRATION_FRAMES = 5           # berapa frame berturut-turut wajah harus stabil
CALIBRATION_MAX_SHIFT_PX = 8     # pergeseran pusat wajah maksimum antar frame

# Letak dan ukuran ROI bahu, dalam kelipatan lebar/tinggi kotak wajah.
ROI_SIDE_OFFSET = 1.0            # pusat ROI: 1.0 x lebar wajah ke kiri/kanan (atur live: tombol J/L)
ROI_DOWN_OFFSET = 1.0            # pusat ROI: 1.0 x tinggi wajah ke bawah (atur live: tombol I/K)
ROI_WIDTH = 1.2                  # lebar ROI  = 1.2 x lebar wajah
ROI_HEIGHT = 0.6                 # tinggi ROI = 0.6 x tinggi wajah
ROI_MARGIN_PX = 16               # margin crop agar CLAHE/blur tidak terganggu tepi

# Preprocessing citra (hanya di area ROI). USE_* bisa dimatikan untuk eksperimen.
USE_CLAHE = True
USE_BLUR = True
CLAHE_CLIP_LIMIT = 2.0
CLAHE_TILE_GRID = 8
BLUR_KERNEL = 5

# Pilihan yang dibandingkan lewat eksperimen:
TRACKER = "lk"                   # "lk" (Lucas-Kanade, titik) atau "farneback" (semua piksel) -> E7
AGGREGATION = "trimmed_mean"     # "trimmed_mean" atau "median"                              -> E8
TRIM_FRACTION = 0.1              # trimmed mean: buang 10% nilai terkecil dan 10% terbesar

# Lucas-Kanade
LK_MAX_POINTS = 30               # per ROI
LK_QUALITY = 0.01
LK_MIN_DISTANCE = 5
LK_WINDOW = 21
LK_PYRAMID_LEVELS = 3
LK_MIN_POINTS = 5                # kurang dari ini -> ROI dianggap tidak bisa dilacak
LK_REDETECT_FRACTION = 0.5       # cari titik baru kalau sisa titik < 50% ...
LK_REDETECT_SECONDS = 10         # ... atau setiap 10 detik
LOST_FRAMES_RECALIBRATE = 10     # tracking hilang 10 frame berturut-turut -> kalibrasi ulang otomatis

# Farneback
FARNEBACK_WINDOW = 15


# ---------------------------------------------------------------------------
# Metode B (pose)
# ---------------------------------------------------------------------------
# Model "full" dipilih dari uji rekaman: jitter landmark 0.99 px vs 1.38 px (lite),
# korelasi dengan napas 0.58 vs 0.24, dan masih real-time (±32 ms/frame).
# "heavy" sedikit lebih halus tapi ±111 ms/frame (terlalu lambat).
POSE_MODEL_PATH = PROJECT_DIR / "public" / "models" / "pose_landmarker_full.task"

# Landmark dengan visibility di bawah nilai ini dianggap tidak terlihat.
MIN_VISIBILITY = 0.5


# ---------------------------------------------------------------------------
# Sinyal (sama untuk Metode A dan B)
# ---------------------------------------------------------------------------
BUFFER_SECONDS = 35      # berapa detik sampel mentah yang disimpan
CHART_SECONDS = 30       # berapa detik yang digambar di grafik
MIN_DATA_SECONDS = 15    # data minimal sebelum laju napas boleh dihitung

# Kalau dua frame berjarak lebih dari ini (misalnya program sempat macet),
# sinyal dianggap putus dan buffer dikosongkan.
MAX_FRAME_GAP_SECONDS = 2.0

# 1. Resample: samakan jarak antar sampel. 10 Hz >> 2 x 0.7 Hz (Nyquist).
RESAMPLE_HZ = 10
ANALYSIS_EVERY_SECONDS = 1.0     # laju napas dihitung ulang tiap 1 detik

# 2. Motion gate: lonjakan gerak (bukan napas) ditandai lalu ditambal.
MOTION_SMOOTH_SECONDS = 0.5      # haluskan dulu agar noise tracking tidak dianggap gerakan
MOTION_THRESHOLD = 3.0           # |kecepatan| > 3 x SD (robust) dianggap gerakan
MOTION_PAD_SECONDS = 1.0         # ikut tandai 1 detik di sekitar lonjakan
MOTION_MAX_FRACTION = 0.2        # > 20% jendela bergerak -> angka ditahan

# 3–4. Detrend lalu band-pass Butterworth (rentang napas 6–42 kali/menit).
BANDPASS_LOW_HZ = 0.1
BANDPASS_HIGH_HZ = 0.7
BANDPASS_ORDER = 2

# 5. Jendela analisis: 20 detik terakhir, 1 detik paling ujung diabaikan
#    karena terkena efek tepi filter.
WINDOW_SECONDS = 20
EDGE_SECONDS = 1.0
MIN_COVERAGE = 0.7               # minimal 70% jendela harus berisi data tracking

# 6. Estimasi laju napas.
PEAK_MIN_DISTANCE_SECONDS = 1.5  # jarak minimal antar puncak (= maks 40 napas/menit)
PEAK_PROMINENCE = 1.0            # dalam z-score; napas bersih ~2.8, riak noise jauh di bawahnya
MIN_PEAKS = 3                    # kurang dari ini -> pakai FFT
FFT_SIZE = 1024                  # zero-padding (menghaluskan spektrum, bukan menambah resolusi)
FFT_MIN_QUALITY = 0.6            # porsi daya di sekitar puncak FFT (uji sintetis: napas >= 0.82, noise median 0.42)
MAX_DISAGREEMENT_BPM = 3.0       # selisih puncak vs FFT yang masih dianggap sepakat
SMOOTHING_COUNT = 5              # angka tampil = median 5 estimasi terakhir


# ---------------------------------------------------------------------------
# Output
# ---------------------------------------------------------------------------
DATA_DIR = PROJECT_DIR / "data"   # tempat menyimpan rekaman CSV
SCREENSHOT_DIR = PROJECT_DIR / "img"   # screenshot tombol P (bukti untuk README)

# Hitungan manual (tombol Spasi): laju dihitung dari ketukan 30 detik terakhir.
MANUAL_WINDOW_SECONDS = 30

# Pemandu napas di layar (tombol 1–4, 0 = mati): target napas per menit.
PACER_RATES = {"1": 6, "2": 12, "3": 20, "4": 30}
PACER_INHALE_FRACTION = 0.4      # 40% siklus untuk tarik napas, 60% buang napas
