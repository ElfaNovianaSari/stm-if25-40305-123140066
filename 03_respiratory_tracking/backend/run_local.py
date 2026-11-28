"""
Uji lokal dengan webcam: kamera -> tracker -> sinyal -> laju napas -> tampilan.

Jalankan:  python run_local.py

Tombol:
    A      pakai Metode A (klasik)
    B      pakai Metode B (pose)
    C      kalibrasi ulang ROI (Metode A)
    I / K  geser ROI Metode A ke atas / bawah
    J / L  geser ROI Metode A ke dalam / luar
    1 - 4  pemandu napas di layar: 6 / 12 / 20 / 30 napas per menit (0 = mati)
    Spasi  hitung manual: tekan setiap kali MENARIK napas
    P      simpan screenshot tampilan (folder img/) untuk README
    R      reset sinyal
    S      simpan rekaman angka ke CSV (folder data/)
    F      fullscreen on/off
    Q/Esc  keluar
"""
import csv
import sys
import time
from collections import deque
from datetime import datetime

import cv2
import numpy as np

import config
from method_a import MethodA
from method_b import MethodB
from signal_proc import RateDisplay, SampleBuffer, analyze

WINDOW_NAME = "Respiratory Tracking (lokal)"
CHART_HEIGHT = 150
FONT = cv2.FONT_HERSHEY_SIMPLEX

# Warna dalam format BGR (urutan warna OpenCV).
GREEN = (94, 197, 34)
ORANGE = (11, 158, 245)
WHITE = (255, 255, 255)
BLACK = (0, 0, 0)
GRAY = (160, 160, 160)
DARK_GRAY = (60, 60, 60)
BLUE = (235, 99, 37)
RED = (68, 68, 239)
YELLOW = (0, 215, 255)
WINDOW_TINT = (40, 40, 40)

TRACKING_TEXT = {
    "ok": "Bahu terlacak",
    "no-pose": "Tubuh tidak terdeteksi",
    "shoulder-hidden": "Bahu tidak terlihat",
    "no-face": "Hadap ke kamera agar bahu bisa ditemukan",
    "calibrating": "Mencari posisi bahu... diam sebentar",
    "roi-outside": "Bahu di luar frame, mundur sedikit",
    "lost": "Tracking hilang, mencari ulang otomatis...",
}

RATE_TEXT = {
    "ok": "OK",
    "motion": "Gerakan terdeteksi - angka ditahan",
    "poor-tracking": "Bahu sering hilang - angka ditahan",
    "unstable": "Sinyal tidak stabil - angka ditahan",
}


# =============================================================================
# Program utama
# =============================================================================

def main() -> int:
    camera = open_camera()
    if not camera.isOpened():
        print("Kamera tidak bisa dibuka. Cek CAMERA_INDEX di config.py, "
              "atau tutup aplikasi lain yang sedang memakai kamera.")
        return 1

    print("Memuat model...")
    trackers = {"A": MethodA(), "B": MethodB(config.POSE_MODEL_PATH, config.MIN_VISIBILITY)}
    print(f"Siap. Metode A memakai tracker '{config.TRACKER}', agregasi '{config.AGGREGATION}'.")
    print("Tombol: [A]/[B] metode  [C] kalibrasi  [I/K/J/L] geser ROI  [1-4] pemandu napas  "
          "[Spasi] hitung manual  [P] screenshot  [R] reset  [S] CSV  [F] fullscreen  [Q] keluar")

    # Jendela bisa di-resize (rasio gambar tetap).
    cv2.namedWindow(WINDOW_NAME, cv2.WINDOW_NORMAL | cv2.WINDOW_KEEPRATIO)
    fullscreen = False

    method = "B"
    buffer = SampleBuffer(config.BUFFER_SECONDS)
    rate = RateDisplay()        # laju napas DENGAN preprocessing (angka utama)
    rate_raw = RateDisplay()    # laju napas TANPA preprocessing (pembanding sebelum vs sesudah)
    analysis = None             # hasil analisis terakhir (diperbarui tiap 1 detik)
    recording = []              # satu baris per frame, disimpan ke CSV saat tombol S
    manual = ManualCounter()
    pacer = BreathPacer()
    tapped = False              # Spasi ditekan sejak frame terakhir
    view = None                 # tampilan terakhir (untuk screenshot)
    last_status = None          # status tracking frame sebelumnya
    fps = FpsCounter()
    start_ms = None
    last_frame_ms = None
    last_analysis_ms = 0.0

    def reset_signal():
        nonlocal analysis
        buffer.clear()
        rate.reset()
        rate_raw.reset()
        manual.clear()
        analysis = None

    try:
        while True:
            # 1. Ambil frame + catat waktunya.
            ok, frame = camera.read()
            if not ok:
                print("Gagal membaca frame dari kamera.")
                break
            now_ms = time.perf_counter() * 1000
            start_ms = start_ms or now_ms

            # 2. Kalau sempat ada jeda panjang, sinyal lama tidak bisa disambung.
            if last_frame_ms and now_ms - last_frame_ms > config.MAX_FRAME_GAP_SECONDS * 1000:
                reset_signal()
            last_frame_ms = now_ms

            # 3. Lacak bahu dengan metode yang aktif.
            t0 = time.perf_counter()
            result = trackers[method].process(frame, now_ms)
            fps.tick(process_ms=(time.perf_counter() - t0) * 1000)

            # Metode A mengkalibrasi ulang otomatis -> posisi mulai dari nol, sinyal lama dibuang.
            if result.status == "calibrating" and last_status == "lost":
                reset_signal()
            last_status = result.status

            # 4. Ubah posisi bahu menjadi sinyal mentah.
            #    Sumbu y gambar mengarah ke BAWAH, jadi dibalik (dikali -1)
            #    supaya saat tarik napas (bahu naik) grafiknya juga naik.
            signal = -result.shoulder_y if result.ok else None
            if signal is not None:
                buffer.add(now_ms, signal)

            # 5. Tiap 1 detik: olah sinyal dan hitung laju napas.
            #    Data yang SAMA dihitung dua kali supaya manfaat preprocessing terlihat adil:
            #    - dengan preprocessing : pipeline lengkap (angka utama)
            #    - tanpa preprocessing  : puncak/FFT langsung dari sinyal mentah, tanpa
            #                             detrend, band-pass, motion gate, maupun quality gate
            enough_data = buffer.duration_seconds() >= config.MIN_DATA_SECONDS
            if enough_data and now_ms - last_analysis_ms >= config.ANALYSIS_EVERY_SECONDS * 1000:
                times_ms, values = buffer.last_seconds(config.CHART_SECONDS)
                analysis = analyze(times_ms, values)
                rate.update(analysis)
                raw = analyze(times_ms, values, steps=frozenset())
                rate_raw.add(raw.bpm_peaks if raw.bpm_peaks is not None else raw.bpm_fft)
                last_analysis_ms = now_ms

            manual_bpm = manual.bpm(now_ms)
            recording.append(make_row(now_ms - start_ms, method, result, signal, analysis,
                                      rate, rate_raw, tapped, manual_bpm, pacer.bpm))
            tapped = False

            # 6. Tampilkan.
            if method == "A":
                draw_method_a(frame, result)
            else:
                draw_method_b(frame, result)
            view = show(frame, result, method, buffer, analysis, rate, rate_raw, fps,
                        manual_bpm, pacer, now_ms)

            # 7. Tombol keyboard.
            key = cv2.waitKey(1) & 0xFF
            if key in (ord("q"), 27):
                break
            elif key in (ord("a"), ord("b")):
                new_method = chr(key).upper()
                if new_method != method:
                    method = new_method
                    reset_signal()               # skala sinyal A dan B berbeda, jangan dicampur
                    if method == "A":
                        trackers["A"].recalibrate()
                    print(f"[Metode] Ganti ke Metode {method}.")
            elif key == ord("c"):
                trackers["A"].recalibrate()
                reset_signal()
                print("[Kalibrasi] ROI Metode A dikalibrasi ulang.")
            elif key in (ord("i"), ord("k"), ord("j"), ord("l")):
                move_roi(chr(key))
                trackers["A"].recalibrate()
                reset_signal()
            elif chr(key) in config.PACER_RATES or key == ord("0"):
                pacer.set(config.PACER_RATES.get(chr(key)), now_ms)
                print(f"[Pemandu] {pacer.bpm} napas/menit" if pacer.bpm else "[Pemandu] Mati")
            elif key == ord(" "):
                manual.tap(now_ms)
                tapped = True
            elif key == ord("p"):
                save_screenshot(view, method)
            elif key == ord("r"):
                reset_signal()
                print("[Reset] Sinyal dikosongkan.")
            elif key == ord("s"):
                save_csv(recording)
            elif key == ord("f"):
                fullscreen = not fullscreen
                mode = cv2.WINDOW_FULLSCREEN if fullscreen else cv2.WINDOW_NORMAL
                cv2.setWindowProperty(WINDOW_NAME, cv2.WND_PROP_FULLSCREEN, mode)
    finally:
        camera.release()
        cv2.destroyAllWindows()
        trackers["B"].close()

    return 0


def move_roi(key: str) -> None:
    """
    Geser letak ROI Metode A selangkah 0.1 x ukuran wajah, untuk tuning visual.
    Nilai akhirnya dicetak supaya bisa disalin ke config.py.
    """
    step = 0.1
    if key == "i":
        config.ROI_DOWN_OFFSET -= step      # ke atas
    elif key == "k":
        config.ROI_DOWN_OFFSET += step      # ke bawah
    elif key == "j":
        config.ROI_SIDE_OFFSET -= step      # mendekat ke leher
    elif key == "l":
        config.ROI_SIDE_OFFSET += step      # menjauh ke ujung bahu
    print(f"[ROI] ROI_DOWN_OFFSET = {config.ROI_DOWN_OFFSET:.1f}   "
          f"ROI_SIDE_OFFSET = {config.ROI_SIDE_OFFSET:.1f}")


def open_camera() -> cv2.VideoCapture:
    # Di Windows, backend DirectShow membuka kamera jauh lebih cepat.
    backend = cv2.CAP_DSHOW if sys.platform == "win32" else cv2.CAP_ANY
    camera = cv2.VideoCapture(config.CAMERA_INDEX, backend)
    camera.set(cv2.CAP_PROP_FRAME_WIDTH, config.CAMERA_WIDTH)
    camera.set(cv2.CAP_PROP_FRAME_HEIGHT, config.CAMERA_HEIGHT)
    camera.set(cv2.CAP_PROP_FPS, config.CAMERA_FPS)
    return camera


class FpsCounter:
    """Menghitung FPS dan rata-rata waktu proses per frame, diperbarui tiap 0.5 detik."""

    def __init__(self):
        self.fps = 0.0
        self.process_ms = 0.0
        self._frames = 0
        self._process_total = 0.0
        self._since = time.perf_counter()

    def tick(self, process_ms: float) -> None:
        self._frames += 1
        self._process_total += process_ms

        elapsed = time.perf_counter() - self._since
        if elapsed >= 0.5:
            self.fps = self._frames / elapsed
            self.process_ms = self._process_total / self._frames
            self._frames = 0
            self._process_total = 0.0
            self._since = time.perf_counter()


class ManualCounter:
    """
    Hitungan manual sebagai acuan (ground truth): tekan Spasi setiap kali menarik napas.
    Laju manual = jumlah interval antar ketukan / lama waktunya, dari 30 detik terakhir.
    """

    def __init__(self):
        self.taps_ms = deque()

    def tap(self, time_ms: float) -> None:
        self.taps_ms.append(time_ms)

    def bpm(self, now_ms: float) -> float | None:
        oldest_allowed = now_ms - config.MANUAL_WINDOW_SECONDS * 1000
        while self.taps_ms and self.taps_ms[0] < oldest_allowed:
            self.taps_ms.popleft()
        if len(self.taps_ms) < 3:
            return None
        minutes = (self.taps_ms[-1] - self.taps_ms[0]) / 60000
        return (len(self.taps_ms) - 1) / minutes

    def clear(self) -> None:
        self.taps_ms.clear()


class BreathPacer:
    """
    Pemandu napas di layar: lingkaran membesar saat TARIK, mengecil saat BUANG.
    Menggantikan metronom, dan target lajunya ikut tercatat di CSV.
    """

    def __init__(self):
        self.bpm: int | None = None
        self.start_ms = 0.0

    def set(self, bpm: int | None, now_ms: float) -> None:
        self.bpm = bpm
        self.start_ms = now_ms

    def state(self, now_ms: float) -> tuple[bool, float]:
        """(sedang tarik napas?, ukuran lingkaran 0–1)."""
        cycle_ms = 60000 / self.bpm
        progress = ((now_ms - self.start_ms) % cycle_ms) / cycle_ms     # 0–1 dalam satu napas
        inhale = config.PACER_INHALE_FRACTION

        if progress < inhale:
            phase = progress / inhale                       # 0 -> 1 selama tarik napas
            size = (1 - np.cos(np.pi * phase)) / 2
            return True, size
        phase = (progress - inhale) / (1 - inhale)          # 0 -> 1 selama buang napas
        size = (1 + np.cos(np.pi * phase)) / 2
        return False, size


# =============================================================================
# Rekaman: CSV (hanya angka) dan screenshot untuk README
# =============================================================================

def make_row(t_ms, method, result, signal, analysis, rate, rate_raw,
             tapped, manual_bpm, target_bpm) -> dict:
    row = {
        "t_ms": round(t_ms, 1),
        "method": method,
        "tracking": result.status,
        "shoulder_y": result.shoulder_y,
        "signal": signal,
        "bpm_display": rate.bpm,              # dengan preprocessing
        "bpm_no_preprocessing": rate_raw.bpm, # tanpa preprocessing (pembanding)
        "bpm_peaks": analysis.bpm_peaks if analysis else None,
        "bpm_fft": analysis.bpm_fft if analysis else None,
        "rate_status": analysis.status if analysis else None,
        "tap": int(tapped),              # 1 = Spasi ditekan (tarik napas, hitungan manual)
        "bpm_manual": manual_bpm,
        "target_bpm": target_bpm,        # tempo pemandu napas (kosong = pemandu mati)
    }
    row.update(result.csv_fields())      # kolom tambahan khusus tiap metode
    return row


def save_csv(rows: list[dict]) -> None:
    if not rows:
        print("[CSV] Belum ada data.")
        return

    # Kolom = gabungan semua kolom yang pernah muncul (Metode A dan B berbeda).
    columns = list(dict.fromkeys(key for row in rows for key in row))

    config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    path = config.DATA_DIR / f"rekaman_{datetime.now():%Y%m%d_%H%M%S}.csv"
    with path.open("w", newline="", encoding="utf-8") as file:
        writer = csv.DictWriter(file, fieldnames=columns, restval="")
        writer.writeheader()
        writer.writerows(rows)
    print(f"[CSV] {len(rows)} baris disimpan ke {path}")


def save_screenshot(view, method: str) -> None:
    """Simpan tampilan (video + grafik mentah & terfilter) ke img/ sebagai bukti sebelum vs sesudah."""
    if view is None:
        return
    config.SCREENSHOT_DIR.mkdir(parents=True, exist_ok=True)
    path = config.SCREENSHOT_DIR / f"screenshot_metode{method}_{datetime.now():%Y%m%d_%H%M%S}.png"
    cv2.imwrite(str(path), view)
    print(f"[Screenshot] Disimpan ke {path}")


# =============================================================================
# Tampilan
# =============================================================================

def show(frame, result, method, buffer, analysis, rate, rate_raw, fps,
         manual_bpm, pacer, now_ms):
    """
    Susun tampilan: video + info di atas, grafik mentah dan terfilter di bawah.
    Mengembalikan gambar yang ditampilkan (dipakai untuk screenshot).
    """
    # Dicerminkan supaya terasa seperti melihat cermin. Teks ditulis SETELAH
    # dicerminkan agar tidak terbalik.
    view = cv2.flip(frame, 1)

    method_name = "A (klasik)" if method == "A" else "B (pose)"
    draw_text(view, [
        f"Metode {method_name}  |  {TRACKING_TEXT[result.status]}",
        status_line(buffer, analysis),
        f"FPS {fps.fps:4.1f}  |  proses {fps.process_ms:4.1f} ms/frame",
    ])
    draw_bpm(view, rate, rate_raw, analysis, manual_bpm)
    if pacer.bpm:
        draw_pacer(view, pacer, now_ms)

    width = view.shape[1]
    times_ms, values = buffer.last_seconds(config.CHART_SECONDS)
    raw_chart = make_chart(
        width,
        times=(times_ms - times_ms[-1]) / 1000 if len(times_ms) else times_ms,
        values=values,
        title="1) Sinyal mentah s(t) = -posisi bahu",
        color=GRAY,
    )
    if analysis is not None:
        filtered_chart = make_chart(
            width, analysis.times, analysis.filtered,
            title="2) Terfilter: detrend + band-pass 0.1-0.7 Hz + z-score (merah = puncak)",
            color=BLUE, peak_times=analysis.peak_times, window=analysis.window,
        )
    else:
        filtered_chart = make_chart(width, np.empty(0), np.empty(0),
                                    title="2) Sinyal terfilter (muncul setelah data cukup)", color=BLUE)

    combined = np.vstack([view, raw_chart, filtered_chart])
    cv2.imshow(WINDOW_NAME, combined)
    return combined


def status_line(buffer: SampleBuffer, analysis) -> str:
    collected = buffer.duration_seconds()
    if collected < config.MIN_DATA_SECONDS:
        return f"Mengumpulkan data ({int(collected)}/{config.MIN_DATA_SECONDS} dtk)"
    if analysis is None:
        return "Menghitung..."
    return RATE_TEXT[analysis.status]


def draw_bpm(image, rate: RateDisplay, rate_raw: RateDisplay, analysis, manual_bpm) -> None:
    """
    Pojok kanan atas: angka laju napas besar (dengan preprocessing), lalu pembanding
    tanpa preprocessing (abu-abu) dan hitungan manual (kuning) jika ada.
    """
    width = image.shape[1]
    number = "--" if rate.bpm is None else f"{rate.bpm:.0f}"
    held = analysis is not None and analysis.bpm is None
    color = ORANGE if held else WHITE           # oranye = angka lama yang sedang ditahan

    (text_w, _), _ = cv2.getTextSize(number, FONT, 2.0, 4)
    x = width - text_w - 20
    cv2.putText(image, number, (x, 70), FONT, 2.0, BLACK, 8, cv2.LINE_AA)
    cv2.putText(image, number, (x, 70), FONT, 2.0, color, 4, cv2.LINE_AA)
    cv2.putText(image, "napas/menit", (width - 135, 95), FONT, 0.5, BLACK, 3, cv2.LINE_AA)
    cv2.putText(image, "napas/menit", (width - 135, 95), FONT, 0.5, WHITE, 1, cv2.LINE_AA)

    if analysis is not None and analysis.source:
        source = f"sumber: {analysis.source}"
        cv2.putText(image, source, (width - 135, 115), FONT, 0.45, BLACK, 3, cv2.LINE_AA)
        cv2.putText(image, source, (width - 135, 115), FONT, 0.45, GRAY, 1, cv2.LINE_AA)

    raw_text = "tanpa prepro: " + ("--" if rate_raw.bpm is None else f"{rate_raw.bpm:.1f}")
    cv2.putText(image, raw_text, (width - 170, 140), FONT, 0.5, BLACK, 3, cv2.LINE_AA)
    cv2.putText(image, raw_text, (width - 170, 140), FONT, 0.5, GRAY, 1, cv2.LINE_AA)

    if manual_bpm is not None:
        text = f"manual: {manual_bpm:.1f}"
        cv2.putText(image, text, (width - 170, 163), FONT, 0.55, BLACK, 3, cv2.LINE_AA)
        cv2.putText(image, text, (width - 170, 163), FONT, 0.55, YELLOW, 1, cv2.LINE_AA)


def draw_pacer(image, pacer: BreathPacer, now_ms: float) -> None:
    """Lingkaran pemandu napas di pojok kanan bawah."""
    height, width = image.shape[:2]
    center = (width - 75, height - 85)
    inhaling, size = pacer.state(now_ms)
    radius = int(18 + 42 * size)                        # 18–60 piksel

    cv2.circle(image, center, 60, GRAY, 1, cv2.LINE_AA)  # batas ukuran maksimum
    cv2.circle(image, center, radius, GREEN if inhaling else BLUE, -1, cv2.LINE_AA)

    label = "TARIK" if inhaling else "BUANG"
    (text_w, _), _ = cv2.getTextSize(label, FONT, 0.6, 2)
    cv2.putText(image, label, (center[0] - text_w // 2, center[1] + 6), FONT, 0.6, WHITE, 2, cv2.LINE_AA)

    caption = f"pemandu {pacer.bpm}/menit"
    cv2.putText(image, caption, (width - 150, height - 12), FONT, 0.45, BLACK, 3, cv2.LINE_AA)
    cv2.putText(image, caption, (width - 150, height - 12), FONT, 0.45, WHITE, 1, cv2.LINE_AA)


def draw_method_a(frame, result) -> None:
    """Kotak wajah (abu-abu), ROI bahu (hijau = terlacak), dan titik-titik LK."""
    if result.face is not None:
        x, y, w, h = result.face
        cv2.rectangle(frame, (x, y), (x + w, y + h), GRAY, 1)

    roi_color = GREEN if result.ok else ORANGE
    for x, y, w, h in result.rois:
        cv2.rectangle(frame, (x, y), (x + w, y + h), roi_color, 2)

    for points in result.points:
        for px, py in points:
            cv2.circle(frame, (int(px), int(py)), 2, WHITE, -1)


def draw_method_b(frame, result) -> None:
    """
    Titik bahu (hijau = dipakai, oranye = visibility rendah), garis antar bahu,
    dan garis putus-putus = posisi bahu yang dipakai sebagai sinyal.
    """
    if result.left is None:
        return

    height, width = frame.shape[:2]
    left_px = (int(result.left.x * width), int(result.left.y * height))
    right_px = (int(result.right.x * width), int(result.right.y * height))
    both_used = result.left_used and result.right_used

    cv2.line(frame, left_px, right_px, GREEN if both_used else ORANGE, 2, cv2.LINE_AA)
    cv2.circle(frame, left_px, 7, GREEN if result.left_used else ORANGE, -1, cv2.LINE_AA)
    cv2.circle(frame, right_px, 7, GREEN if result.right_used else ORANGE, -1, cv2.LINE_AA)

    if result.ok:
        y = int(result.shoulder_y * height)
        for x in range(0, width, 12):                      # garis putus-putus
            cv2.line(frame, (x, y), (min(x + 6, width), y), WHITE, 1)


def draw_text(image, lines: list[str]) -> None:
    """Tulis beberapa baris teks di pojok kiri atas (dengan outline agar terbaca)."""
    y = 24
    for text in lines:
        cv2.putText(image, text, (10, y), FONT, 0.55, BLACK, 3, cv2.LINE_AA)
        cv2.putText(image, text, (10, y), FONT, 0.55, WHITE, 1, cv2.LINE_AA)
        y += 22


def make_chart(width, times, values, title, color, peak_times=None, window=None):
    """
    Gambar grafik sinyal. `times` dalam detik relatif (0 = sekarang, negatif = lampau).
    Sumbu x = CHART_SECONDS detik terakhir, sumbu y diskalakan otomatis.
    `window` (awal, akhir) diarsir = bagian yang dipakai untuk menghitung laju napas.
    """
    seconds = config.CHART_SECONDS
    chart = np.full((CHART_HEIGHT, width, 3), 24, np.uint8)

    def to_x(t):
        return (width - 1) * (1 + np.asarray(t) / seconds)

    if window is not None:
        x0, x1 = int(to_x(window[0])), int(to_x(window[1]))
        cv2.rectangle(chart, (x0, 0), (x1, CHART_HEIGHT), WINDOW_TINT, -1)

    for second in range(0, seconds + 1, 5):                # garis bantu tiap 5 detik
        x = int(second / seconds * (width - 1))
        cv2.line(chart, (x, 0), (x, CHART_HEIGHT), DARK_GRAY, 1)
    cv2.putText(chart, title, (8, 18), FONT, 0.42, GRAY, 1, cv2.LINE_AA)

    if len(times) < 2:
        cv2.putText(chart, "Menunggu data...", (8, CHART_HEIGHT // 2), FONT, 0.55, GRAY, 1, cv2.LINE_AA)
        return chart

    low, high = values.min(), values.max()
    margin = (high - low) * 0.1 or 1e-6                    # hindari bagi nol saat sinyal datar
    low, high = low - margin, high + margin
    top, bottom = 26, CHART_HEIGHT - 4                     # sisakan ruang untuk judul

    def to_y(v):
        return bottom - (np.asarray(v) - low) / (high - low) * (bottom - top)

    points = np.column_stack([to_x(times), to_y(values)]).astype(np.int32)
    cv2.polylines(chart, [points], False, color, 2, cv2.LINE_AA)

    if peak_times is not None and len(peak_times):
        peak_values = np.interp(peak_times, times, values)
        for x, y in zip(to_x(peak_times), to_y(peak_values)):
            cv2.circle(chart, (int(x), int(y)), 5, RED, -1, cv2.LINE_AA)

    return chart


if __name__ == "__main__":
    sys.exit(main())
