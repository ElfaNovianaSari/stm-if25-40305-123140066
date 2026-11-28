"""
Metode B – pelacakan bahu dengan model pose (MediaPipe Pose Landmarker).

Cara kerja: di SETIAP frame, model menebak ulang posisi 33 titik tubuh.
Kita hanya memakai:
    - landmark 11 = bahu kiri
    - landmark 12 = bahu kanan
    - landmark 0  = hidung (disimpan untuk eksperimen titik referensi, E3)

Metode ini tidak butuh preprocessing citra (CLAHE, blur, dll.) karena model
sudah dilatih untuk berbagai kondisi cahaya dan pakaian.
"""
from dataclasses import dataclass

import cv2
import mediapipe as mp
from mediapipe.tasks.python import BaseOptions
from mediapipe.tasks.python.vision import PoseLandmarker, PoseLandmarkerOptions, RunningMode

NOSE = 0
LEFT_SHOULDER = 11
RIGHT_SHOULDER = 12


@dataclass
class Point:
    """Satu landmark. x dan y ternormalisasi 0–1 (0 = kiri/atas gambar)."""
    x: float
    y: float
    visibility: float


@dataclass
class PoseResult:
    status: str                         # "ok", "no-pose", atau "shoulder-hidden"
    left: Point | None = None
    right: Point | None = None
    nose: Point | None = None
    left_used: bool = False             # apakah bahu kiri dipakai untuk sinyal
    right_used: bool = False
    shoulder_y: float | None = None     # posisi bahu yang dipakai sebagai sinyal

    @property
    def ok(self) -> bool:
        return self.status == "ok"

    @property
    def shoulder_width(self) -> float | None:
        if self.left is None or self.right is None:
            return None
        return abs(self.left.x - self.right.x)

    def csv_fields(self) -> dict:
        return {
            "nose_y": self.nose.y if self.nose else None,
            "shoulder_width": self.shoulder_width,
            "vis_left": self.left.visibility if self.left else None,
            "vis_right": self.right.visibility if self.right else None,
        }


class MethodB:
    def __init__(self, model_path, min_visibility: float):
        if not model_path.exists():
            raise FileNotFoundError(f"Model pose tidak ditemukan: {model_path}")

        options = PoseLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=str(model_path)),
            running_mode=RunningMode.VIDEO,   # memanfaatkan kesinambungan antar frame
            num_poses=1,
        )
        self.landmarker = PoseLandmarker.create_from_options(options)
        self.min_visibility = min_visibility
        self.last_timestamp_ms = -1

    def process(self, frame_bgr, time_ms: float) -> PoseResult:
        """Cari bahu di satu frame dan hitung posisi bahu untuk sinyal."""
        landmarks = self._detect(frame_bgr, time_ms)
        if landmarks is None:
            return PoseResult(status="no-pose")

        left = self._point(landmarks[LEFT_SHOULDER])
        right = self._point(landmarks[RIGHT_SHOULDER])
        nose = self._point(landmarks[NOSE])

        left_used = left.visibility >= self.min_visibility
        right_used = right.visibility >= self.min_visibility

        result = PoseResult(
            status="ok",
            left=left, right=right, nose=nose,
            left_used=left_used, right_used=right_used,
        )

        if left_used and right_used:
            # Rata-rata kedua bahu: jitter acak tiap titik saling meredam.
            result.shoulder_y = (left.y + right.y) / 2
        elif left_used:
            result.shoulder_y = left.y      # bahu kanan tertutup, pakai kiri saja
        elif right_used:
            result.shoulder_y = right.y     # bahu kiri tertutup, pakai kanan saja
        else:
            result.status = "shoulder-hidden"

        return result

    def close(self) -> None:
        self.landmarker.close()

    # -- bagian internal -----------------------------------------------------

    def _detect(self, frame_bgr, time_ms: float):
        """Jalankan model pose. Mengembalikan 33 landmark, atau None jika tak ada orang."""
        # Mode VIDEO mewajibkan timestamp (integer, ms) yang selalu naik.
        timestamp_ms = max(int(time_ms), self.last_timestamp_ms + 1)
        self.last_timestamp_ms = timestamp_ms

        # OpenCV membaca gambar sebagai BGR, MediaPipe butuh RGB.
        frame_rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)
        image = mp.Image(image_format=mp.ImageFormat.SRGB, data=frame_rgb)

        detection = self.landmarker.detect_for_video(image, timestamp_ms)
        if not detection.pose_landmarks:
            return None
        return detection.pose_landmarks[0]

    @staticmethod
    def _point(landmark) -> Point:
        visibility = landmark.visibility if landmark.visibility is not None else 1.0
        return Point(landmark.x, landmark.y, visibility)
