"""
Metode A – pelacakan bahu secara klasik (tanpa model deep learning).

Cara kerja: deteksi letak bahu SEKALI, lalu lacak pergeseran pikselnya.

    Kalibrasi (sekali, atau saat tombol C):
        gray -> Haar cascade -> kotak wajah stabil -> 2 ROI bahu dikunci

    Setiap frame, untuk tiap ROI:
        crop -> CLAHE -> blur -> optical flow -> gerak vertikal (dy) -> agregasi
    lalu:
        rata-rata ROI kiri & kanan -> dijumlahkan (integrasi) -> posisi bahu

Kenapa Haar hanya sekali: kotak Haar bergeser beberapa piksel tiap frame walau
kepala diam, lebih besar dari gerak napas (1–3 piksel).
"""
from dataclasses import dataclass, field

import cv2
import numpy as np
from scipy.stats import trim_mean

import config

HAAR_FILE = cv2.data.haarcascades + "haarcascade_frontalface_default.xml"


@dataclass
class TrackingResult:
    status: str                          # ok | no-face | calibrating | roi-outside | lost
    face: tuple | None = None            # kotak wajah (x, y, w, h)
    rois: list = field(default_factory=list)     # kotak ROI bahu [(x, y, w, h), ...]
    points: list = field(default_factory=list)   # titik LK per ROI (koordinat frame)
    shoulder_y: float | None = None      # posisi bahu relatif (satuan: tinggi frame)

    @property
    def ok(self) -> bool:
        return self.status == "ok"

    def csv_fields(self) -> dict:
        return {"n_points": sum(len(p) for p in self.points)}


class MethodA:
    def __init__(self):
        self.face_detector = cv2.CascadeClassifier(HAAR_FILE)
        if self.face_detector.empty():
            raise FileNotFoundError(f"Haar cascade tidak ditemukan: {HAAR_FILE}")
        self.clahe = cv2.createCLAHE(
            clipLimit=config.CLAHE_CLIP_LIMIT,
            tileGridSize=(config.CLAHE_TILE_GRID, config.CLAHE_TILE_GRID),
        )
        self.recalibrate()

    def recalibrate(self) -> None:
        """Lupakan ROI lama; kalibrasi ulang dimulai di frame berikutnya."""
        self.face = None
        self.rois: list[ShoulderRoi] = []
        self.recent_faces = []
        self.position_px = 0.0        # posisi bahu kumulatif (hasil integrasi dy)
        self.lost_frames = 0          # berapa frame berturut-turut tracking gagal

    def process(self, frame_bgr, time_ms: float) -> TrackingResult:
        gray = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY)

        if not self.rois:
            return self._calibrate(gray, time_ms)

        # Gerak vertikal tiap ROI (None kalau ROI itu sedang tidak bisa dilacak).
        motions = [roi.vertical_motion(self._preprocess(gray, roi), time_ms) for roi in self.rois]
        valid = [m for m in motions if m is not None]

        result = TrackingResult(
            status="ok",
            face=self.face,
            rois=[roi.rect for roi in self.rois],
            points=[roi.points_in_frame() for roi in self.rois],
        )
        if not valid:
            # Tracking gagal terus (misalnya orang bergerak besar) -> cari bahu lagi otomatis.
            self.lost_frames += 1
            if self.lost_frames >= config.LOST_FRAMES_RECALIBRATE:
                self.recalibrate()
                return TrackingResult(status="calibrating")
            result.status = "lost"
            return result
        self.lost_frames = 0

        # Gabung kiri + kanan, lalu integrasi: optical flow mengukur KECEPATAN
        # (pergeseran antar frame), padahal yang kita butuhkan POSISI naik-turun.
        self.position_px += float(np.mean(valid))

        # Dibagi tinggi frame supaya satuannya sama dengan Metode B (0–1).
        result.shoulder_y = self.position_px / gray.shape[0]
        return result

    # -- kalibrasi ------------------------------------------------------------

    def _calibrate(self, gray, time_ms: float) -> TrackingResult:
        faces = self.face_detector.detectMultiScale(
            gray,
            scaleFactor=config.HAAR_SCALE_FACTOR,
            minNeighbors=config.HAAR_MIN_NEIGHBORS,
            minSize=(config.HAAR_MIN_FACE_PX, config.HAAR_MIN_FACE_PX),
        )
        if len(faces) == 0:
            self.recent_faces.clear()
            return TrackingResult(status="no-face")

        face = max(faces, key=lambda f: f[2] * f[3])     # wajah terbesar = paling dekat

        # Wajah harus diam: kalau bergeser terlalu jauh, hitungan diulang.
        if self.recent_faces and _center_shift(face, self.recent_faces[-1]) > config.CALIBRATION_MAX_SHIFT_PX:
            self.recent_faces.clear()
        self.recent_faces.append(face)

        if len(self.recent_faces) < config.CALIBRATION_FRAMES:
            return TrackingResult(status="calibrating", face=tuple(face))

        # Wajah stabil -> kunci kotak wajah (rata-rata) dan bangun ROI bahu.
        self.face = tuple(np.mean(self.recent_faces, axis=0).astype(int))
        rects = _shoulder_rois(self.face, gray.shape)
        if not rects:
            self.recent_faces.clear()
            return TrackingResult(status="roi-outside", face=self.face)

        self.rois = [ShoulderRoi(rect, gray.shape) for rect in rects]
        for roi in self.rois:
            roi.start(self._preprocess(gray, roi), time_ms)

        return TrackingResult(status="calibrating", face=self.face, rois=rects)

    # -- preprocessing citra ----------------------------------------------------

    def _preprocess(self, gray, roi: "ShoulderRoi"):
        """
        Crop ROI (+ margin) -> CLAHE -> Gaussian blur.
          CLAHE : meratakan kontras lokal supaya fitur tetap terlihat saat cahaya berubah
          blur  : meredam noise sensor yang membuat titik tracking bergetar
        """
        crop = gray[roi.y0:roi.y1, roi.x0:roi.x1]
        if config.USE_CLAHE:
            crop = self.clahe.apply(crop)
        if config.USE_BLUR:
            crop = cv2.GaussianBlur(crop, (config.BLUR_KERNEL, config.BLUR_KERNEL), 0)
        return np.ascontiguousarray(crop)


class ShoulderRoi:
    """Satu ROI bahu beserta state tracker-nya."""

    def __init__(self, rect, frame_shape):
        x, y, w, h = rect
        frame_h, frame_w = frame_shape
        margin = config.ROI_MARGIN_PX

        self.rect = rect
        # Daerah crop = ROI + margin (dipotong di tepi frame).
        self.x0, self.y0 = max(0, x - margin), max(0, y - margin)
        self.x1, self.y1 = min(frame_w, x + w + margin), min(frame_h, y + h + margin)

        # Mask: hanya area ROI (tanpa margin) yang dipakai untuk mengukur gerak.
        self.mask = np.zeros((self.y1 - self.y0, self.x1 - self.x0), np.uint8)
        self.mask[y - self.y0:y + h - self.y0, x - self.x0:x + w - self.x0] = 255

        self.prev = None          # crop frame sebelumnya (sudah di-preprocess)
        self.points = None        # titik LK, koordinat crop, bentuk (N, 1, 2)
        self.n_detected = 0
        self.detected_at_ms = 0.0

    def start(self, crop, time_ms: float) -> None:
        self.prev = crop
        if config.TRACKER == "lk":
            self._detect_points(crop, time_ms)

    def vertical_motion(self, crop, time_ms: float) -> float | None:
        """Gerak vertikal ROI dari frame sebelumnya ke frame ini (piksel, + = turun)."""
        if config.TRACKER == "lk":
            dys = self._lucas_kanade(crop, time_ms)
        else:
            dys = self._farneback(crop)
        self.prev = crop

        if dys is None or len(dys) < config.LK_MIN_POINTS:
            return None
        return _aggregate(dys)

    def points_in_frame(self) -> np.ndarray:
        if self.points is None:
            return np.empty((0, 2))
        return self.points.reshape(-1, 2) + (self.x0, self.y0)

    # -- dua pilihan tracker (E7) -----------------------------------------------

    def _lucas_kanade(self, crop, time_ms: float):
        """Lacak titik pojok (goodFeaturesToTrack) dengan LK piramida."""
        if self._needs_new_points(time_ms):
            # Titik baru dicari di frame SEBELUMNYA lalu langsung dilacak ke frame ini,
            # jadi posisi kumulatif tetap nyambung (tidak ada lonjakan).
            self._detect_points(self.prev, time_ms)
        if self.points is None or len(self.points) == 0:
            return None

        new_points, found, _ = cv2.calcOpticalFlowPyrLK(
            self.prev, crop, self.points, None,
            winSize=(config.LK_WINDOW, config.LK_WINDOW),
            maxLevel=config.LK_PYRAMID_LEVELS,
            criteria=(cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 30, 0.01),
        )
        found = found.ravel() == 1
        dys = new_points[found, 0, 1] - self.points[found, 0, 1]
        self.points = new_points[found].reshape(-1, 1, 2)
        return dys

    def _farneback(self, crop):
        """Optical flow padat: gerak vertikal SEMUA piksel di dalam ROI."""
        flow = cv2.calcOpticalFlowFarneback(
            self.prev, crop, None,
            pyr_scale=0.5, levels=3, winsize=config.FARNEBACK_WINDOW,
            iterations=3, poly_n=5, poly_sigma=1.2, flags=0,
        )
        return flow[..., 1][self.mask > 0]

    def _needs_new_points(self, time_ms: float) -> bool:
        if self.points is None:
            return True
        too_few = len(self.points) < self.n_detected * config.LK_REDETECT_FRACTION
        too_old = time_ms - self.detected_at_ms > config.LK_REDETECT_SECONDS * 1000
        return too_few or too_old

    def _detect_points(self, crop, time_ms: float) -> None:
        self.points = cv2.goodFeaturesToTrack(
            crop,
            maxCorners=config.LK_MAX_POINTS,
            qualityLevel=config.LK_QUALITY,
            minDistance=config.LK_MIN_DISTANCE,
            mask=self.mask,
        )
        self.n_detected = 0 if self.points is None else len(self.points)
        self.detected_at_ms = time_ms


# -- fungsi bantu -----------------------------------------------------------------

def _aggregate(dys: np.ndarray) -> float:
    """
    Satu angka gerak per ROI (E8).
      trimmed_mean : rata-rata tanpa nilai ekstrem. Piksel background yang diam
                     (dy = 0) hanya mengecilkan amplitudo, tidak menghapus sinyal.
      median       : tahan outlier, tapi bisa jadi 0 kalau >50% isi ROI background.
    """
    if config.AGGREGATION == "median":
        return float(np.median(dys))
    return float(trim_mean(dys, config.TRIM_FRACTION))


def _shoulder_rois(face, frame_shape) -> list[tuple]:
    """Letakkan ROI kiri & kanan di garis bahu, relatif terhadap kotak wajah."""
    fx, fy, fw, fh = face
    frame_h, frame_w = frame_shape
    face_cx, face_cy = fx + fw / 2, fy + fh / 2

    roi_w, roi_h = config.ROI_WIDTH * fw, config.ROI_HEIGHT * fh
    roi_cy = face_cy + config.ROI_DOWN_OFFSET * fh

    rois = []
    for side in (-1, +1):                          # -1 = kiri gambar, +1 = kanan gambar
        roi_cx = face_cx + side * config.ROI_SIDE_OFFSET * fw
        x0 = max(0, int(roi_cx - roi_w / 2))
        y0 = max(0, int(roi_cy - roi_h / 2))
        x1 = min(frame_w, int(roi_cx + roi_w / 2))
        y1 = min(frame_h, int(roi_cy + roi_h / 2))
        if x1 - x0 >= 20 and y1 - y0 >= 20:        # buang ROI yang hampir keluar frame
            rois.append((x0, y0, x1 - x0, y1 - y0))
    return rois


def _center_shift(face_a, face_b) -> float:
    ax, ay = face_a[0] + face_a[2] / 2, face_a[1] + face_a[3] / 2
    bx, by = face_b[0] + face_b[2] / 2, face_b[1] + face_b[3] / 2
    return float(np.hypot(ax - bx, ay - by))
