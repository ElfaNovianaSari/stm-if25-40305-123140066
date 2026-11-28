"""
Pengolahan sinyal napas – bagian yang SAMA untuk Metode A dan B.
(Dokumen rancangan bagian 7–8.)

Alur tiap 1 detik, pada 30 detik data terakhir:

    sinyal mentah (sampling tidak rata)
      1. resample ke 10 Hz      -> jarak antar sampel rata (syarat filter & FFT)
      2. motion gate            -> lonjakan gerak ditandai lalu ditambal
      3. detrend                -> buang tren lurus (badan merosot, drift tracker)
      4. band-pass 0.1–0.7 Hz   -> sisakan rentang napas 6–42 kali/menit
      5. z-score                -> skala seragam untuk semua orang, jarak, dan metode
      6. jendela 20 detik       -> find_peaks + FFT -> aturan gabungan -> BPM
"""
from collections import deque
from dataclasses import dataclass

import numpy as np
from scipy.signal import butter, detrend, find_peaks, sosfiltfilt

import config


# =============================================================================
# Buffer sinyal mentah
# =============================================================================

class SampleBuffer:
    """
    Buffer bergulir berisi pasangan (waktu, nilai) beberapa detik terakhir.
    Sampel yang lebih lama otomatis dibuang. Jarak waktu antar sampel tidak
    harus rata (FPS kamera bisa naik-turun); itu diurus di tahap resample.
    """

    def __init__(self, max_seconds: float):
        self.max_ms = max_seconds * 1000
        self.times_ms = deque()
        self.values = deque()

    def add(self, time_ms: float, value: float) -> None:
        """Tambah satu sampel, lalu buang sampel yang sudah terlalu lama."""
        self.times_ms.append(time_ms)
        self.values.append(value)

        oldest_allowed = time_ms - self.max_ms
        while self.times_ms[0] < oldest_allowed:
            self.times_ms.popleft()
            self.values.popleft()

    def clear(self) -> None:
        self.times_ms.clear()
        self.values.clear()

    def duration_seconds(self) -> float:
        """Rentang waktu data yang tersedia sekarang."""
        if len(self.times_ms) < 2:
            return 0.0
        return (self.times_ms[-1] - self.times_ms[0]) / 1000

    def last_seconds(self, seconds: float) -> tuple[np.ndarray, np.ndarray]:
        """Ambil sampel `seconds` detik terakhir sebagai array (waktu_ms, nilai)."""
        times = np.array(self.times_ms, dtype=float)
        values = np.array(self.values, dtype=float)
        if times.size == 0:
            return times, values

        recent = times >= times[-1] - seconds * 1000
        return times[recent], values[recent]


# =============================================================================
# Analisis satu jendela
# =============================================================================

@dataclass
class Analysis:
    """Hasil satu kali analisis. Semua waktu dalam detik relatif: 0 = sampel terakhir."""
    status: str               # ok | motion | poor-tracking | unstable
    times: np.ndarray         # sumbu waktu grid 10 Hz (negatif = lampau)
    filtered: np.ndarray      # sinyal setelah detrend + band-pass + z-score
    window: tuple             # (awal, akhir) jendela analisis
    peak_times: np.ndarray    # waktu puncak napas yang terdeteksi
    bpm_peaks: float | None   # dari interval antar puncak
    bpm_fft: float | None     # dari puncak spektrum
    fft_quality: float
    motion_fraction: float
    coverage: float
    bpm: float | None         # estimasi terpilih untuk jendela ini (None = ditahan)
    source: str | None        # "puncak" atau "FFT"


# Koefisien filter dihitung sekali saja (fs tetap 10 Hz).
# Bentuk SOS + sosfiltfilt = filtfilt yang lebih stabil secara numerik.
_BANDPASS = butter(
    config.BANDPASS_ORDER,
    [config.BANDPASS_LOW_HZ, config.BANDPASS_HIGH_HZ],
    btype="bandpass",
    fs=config.RESAMPLE_HZ,
    output="sos",
)


# Langkah preprocessing yang bisa dimatikan satu per satu (untuk eksperimen ablation).
ALL_STEPS = frozenset({"motion", "detrend", "bandpass"})


def analyze(times_ms: np.ndarray, values: np.ndarray, steps=ALL_STEPS) -> Analysis:
    """
    Jalankan seluruh pipeline pada sinyal mentah (biasanya 30 detik terakhir).
    `steps` dipakai eksperimen untuk mematikan langkah tertentu; aplikasi selalu memakai semuanya.
    """
    fs = config.RESAMPLE_HZ

    # 1. Resample ke grid seragam 10 Hz.
    times, signal = resample(times_ms, values, fs)

    # 2. Motion gate.
    moving = np.zeros(signal.size, dtype=bool)
    if "motion" in steps:
        moving = detect_motion(signal, fs)
        signal = patch_over(signal, moving)

    # 3. Detrend: mengurangi lonjakan di tepi jendela saat filter maju-mundur,
    #    sekaligus membuang drift (terutama hasil integrasi Metode A).
    if "detrend" in steps:
        signal = detrend(signal, type="linear")

    # 4. Band-pass zero-phase (maju lalu mundur -> tidak menggeser puncak).
    if "bandpass" in steps:
        signal = sosfiltfilt(_BANDPASS, signal)

    # 5. Jendela analisis: 20 detik terakhir tanpa 1 detik paling ujung.
    window_end = -config.EDGE_SECONDS
    window_start = max(times[0], window_end - config.WINDOW_SECONDS)
    in_window = (times >= window_start) & (times <= window_end)

    # z-score memakai statistik jendela -> ambang puncak berlaku untuk semua skala.
    segment = signal[in_window]
    signal = (signal - segment.mean()) / (segment.std() or 1.0)
    segment = signal[in_window]

    # 6. Dua estimator.
    bpm_peaks, peak_idx = rate_from_peaks(segment, fs)
    bpm_fft, quality = rate_from_fft(segment, fs)

    motion_fraction = float(moving[in_window].mean())
    coverage = tracking_coverage(times_ms, window_start, window_end)
    status, bpm, source = combine(bpm_peaks, bpm_fft, quality, motion_fraction, coverage)

    return Analysis(
        status=status,
        times=times,
        filtered=signal,
        window=(window_start, window_end),
        peak_times=times[in_window][peak_idx],
        bpm_peaks=bpm_peaks,
        bpm_fft=bpm_fft,
        fft_quality=quality,
        motion_fraction=motion_fraction,
        coverage=coverage,
        bpm=bpm,
        source=source,
    )


# =============================================================================
# Langkah-langkah pipeline
# =============================================================================

def resample(times_ms: np.ndarray, values: np.ndarray, fs: float):
    """
    Interpolasi linear ke grid seragam. Grid berakhir tepat di sampel terakhir (t = 0).
    Perlu karena frame datang tidak teratur, sedangkan filter dan FFT
    mengasumsikan jarak antar sampel selalu sama.
    """
    times = (times_ms - times_ms[-1]) / 1000            # detik, sampel terakhir = 0
    n_samples = int(-times[0] * fs) + 1
    grid = (np.arange(n_samples) - (n_samples - 1)) / fs
    return grid, np.interp(grid, times, values)


def detect_motion(signal: np.ndarray, fs: float) -> np.ndarray:
    """
    Tandai sampel yang berubah terlalu cepat untuk ukuran napas (gerak badan/kepala).

    - Sinyal dihaluskan dulu (rata-rata 0.5 dtk) supaya getaran kecil dari noise
      tracking tidak ikut dianggap gerakan; gerak badan yang asli tetap besar.
    - SD dihitung secara robust (dari median, bukan rata-rata) supaya lonjakan
      gerak itu sendiri tidak ikut membesarkan ambangnya.
    """
    smooth_len = max(1, int(config.MOTION_SMOOTH_SECONDS * fs))
    smoothed = np.convolve(signal, np.ones(smooth_len) / smooth_len, mode="same")
    speed = np.gradient(smoothed) * fs
    deviation = np.abs(speed - np.median(speed))
    robust_sd = 1.4826 * np.median(deviation)
    if robust_sd == 0:
        return np.zeros(signal.size, dtype=bool)

    spikes = deviation > config.MOTION_THRESHOLD * robust_sd

    # Perlebar tanda ke sekitar lonjakan (gerakan tidak hanya 1 sampel).
    pad = int(config.MOTION_PAD_SECONDS * fs)
    widened = np.convolve(spikes.astype(float), np.ones(2 * pad + 1), mode="same")
    return widened > 0


def patch_over(signal: np.ndarray, moving: np.ndarray) -> np.ndarray:
    """Ganti bagian yang bergerak dengan garis lurus penghubung, supaya filter tidak 'berdering'."""
    still = ~moving
    if moving.any() and still.sum() >= 2:
        index = np.arange(signal.size)
        signal = signal.copy()
        signal[moving] = np.interp(index[moving], index[still], signal[still])
    return signal


def rate_from_peaks(segment: np.ndarray, fs: float):
    """
    Estimator utama: 60 / median jarak antar puncak.
    Median tahan terhadap satu puncak palsu atau satu puncak yang terlewat.
    """
    peaks, _ = find_peaks(
        segment,
        distance=int(config.PEAK_MIN_DISTANCE_SECONDS * fs),
        prominence=config.PEAK_PROMINENCE,
    )
    if len(peaks) < config.MIN_PEAKS:
        return None, peaks

    interval_seconds = np.median(np.diff(peaks)) / fs
    return 60.0 / interval_seconds, peaks


def rate_from_fft(segment: np.ndarray, fs: float):
    """
    Estimator pembanding: frekuensi dengan daya terbesar di rentang napas.
    Resolusi aslinya kasar (jendela 20 dtk -> 0.05 Hz = 3 napas/menit),
    tapi tahan noise dan tetap jalan saat napas lambat (puncak sedikit).

    Kualitas = porsi daya di sekitar puncak dibanding seluruh rentang napas.
    Sinyal napas yang bersih -> dayanya terkumpul di satu frekuensi -> kualitas tinggi.
    """
    tapered = segment * np.hanning(segment.size)      # kurangi kebocoran spektrum
    power = np.abs(np.fft.rfft(tapered, n=config.FFT_SIZE)) ** 2
    freqs = np.fft.rfftfreq(config.FFT_SIZE, d=1 / fs)

    in_band = (freqs >= config.BANDPASS_LOW_HZ) & (freqs <= config.BANDPASS_HIGH_HZ)
    band_freqs, band_power = freqs[in_band], power[in_band]
    peak_freq = band_freqs[np.argmax(band_power)]

    resolution = fs / segment.size                     # lebar satu "bin" asli
    near_peak = np.abs(band_freqs - peak_freq) <= resolution
    quality = float(band_power[near_peak].sum() / band_power.sum())
    return 60.0 * peak_freq, quality


def tracking_coverage(times_ms: np.ndarray, window_start: float, window_end: float) -> float:
    """Porsi jendela yang benar-benar berisi sampel tracking (bahu sempat hilang -> bolong)."""
    times = (times_ms - times_ms[-1]) / 1000
    inside = times[(times >= window_start) & (times <= window_end)]
    if inside.size < 2:
        return 0.0
    gaps = np.diff(inside)
    covered = gaps[gaps <= 0.5].sum()                  # jeda > 0.5 dtk dianggap bolong
    return float(covered / (window_end - window_start))


def combine(bpm_peaks, bpm_fft, quality, motion_fraction, coverage):
    """
    Aturan gabungan (dokumen rancangan bagian 8).
    Mengembalikan (status, bpm, sumber). bpm = None berarti angka ditahan.
    """
    if coverage < config.MIN_COVERAGE:
        return "poor-tracking", None, None
    if motion_fraction > config.MOTION_MAX_FRACTION:
        return "motion", None, None
    if quality < config.FFT_MIN_QUALITY:
        return "unstable", None, None
    if bpm_peaks is None:                       # napas lambat: puncak terlalu sedikit
        return "ok", bpm_fft, "FFT"
    if abs(bpm_peaks - bpm_fft) <= config.MAX_DISAGREEMENT_BPM:
        return "ok", bpm_peaks, "puncak"
    return "unstable", None, None


# =============================================================================
# Angka yang ditampilkan
# =============================================================================

class RateDisplay:
    """
    Menghaluskan angka tampilan: median dari 5 estimasi valid terakhir.
    Saat estimasi ditahan, angka terakhir tetap ditampilkan (tidak berkedip).
    """

    def __init__(self):
        self.recent = deque(maxlen=config.SMOOTHING_COUNT)
        self.bpm: float | None = None

    def update(self, analysis: Analysis) -> None:
        self.add(analysis.bpm)

    def add(self, bpm: float | None) -> None:
        if bpm is not None:
            self.recent.append(bpm)
            self.bpm = float(np.median(self.recent))

    def reset(self) -> None:
        self.recent.clear()
        self.bpm = None
