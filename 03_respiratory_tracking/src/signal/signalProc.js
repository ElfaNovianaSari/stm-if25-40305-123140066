// Pengolahan sinyal napas – SAMA untuk Metode A dan B.
// Terjemahan langsung dari backend/signal_proc.py (lihat file itu untuk penjelasan lengkap).
//
//   sinyal mentah -> resample 10 Hz -> motion gate -> detrend -> band-pass 0.1–0.7 Hz
//   -> z-score -> jendela 20 dtk -> find_peaks + FFT -> aturan gabungan -> median 5
import * as P from '../params.js';
import {
  convolveOnesSame, detrendLinear, findPeaks, gradient, hanning, interp,
  mean, median, rfftPower, sosfiltfilt, std,
} from './dsp.js';

// =============================================================================
// Buffer sinyal mentah
// =============================================================================

export class SampleBuffer {
  constructor(maxSeconds) {
    this.maxMs = maxSeconds * 1000;
    this.times = [];
    this.values = [];
  }

  add(timeMs, value) {
    this.times.push(timeMs);
    this.values.push(value);
    const oldestAllowed = timeMs - this.maxMs;
    let drop = 0;
    while (drop < this.times.length && this.times[drop] < oldestAllowed) drop++;
    if (drop) {
      this.times.splice(0, drop);
      this.values.splice(0, drop);
    }
  }

  clear() {
    this.times = [];
    this.values = [];
  }

  durationSeconds() {
    const n = this.times.length;
    return n < 2 ? 0 : (this.times[n - 1] - this.times[0]) / 1000;
  }

  lastSeconds(seconds) {
    const n = this.times.length;
    if (!n) return { times: [], values: [] };
    const cutoff = this.times[n - 1] - seconds * 1000;
    let i = 0;
    while (i < n && this.times[i] < cutoff) i++;
    return { times: this.times.slice(i), values: this.values.slice(i) };
  }
}

// =============================================================================
// Analisis satu jendela
// =============================================================================

export const ALL_STEPS = new Set(['motion', 'detrend', 'bandpass']);

/**
 * Jalankan seluruh pipeline. Semua waktu hasil dalam detik relatif (0 = sampel terakhir).
 * `steps` bisa dikosongkan untuk pembanding "tanpa preprocessing".
 */
export function analyze(timesMs, values, steps = ALL_STEPS) {
  const fs = P.RESAMPLE_HZ;

  // 1. Resample ke grid seragam 10 Hz.
  const { times, signal: resampled } = resample(timesMs, values, fs);
  let signal = resampled;

  // 2. Motion gate.
  let moving = new Uint8Array(signal.length);
  if (steps.has('motion')) {
    moving = detectMotion(signal, fs);
    signal = patchOver(signal, moving);
  }

  // 3. Detrend.
  if (steps.has('detrend')) signal = detrendLinear(signal);

  // 4. Band-pass zero-phase.
  if (steps.has('bandpass')) signal = sosfiltfilt(P.BANDPASS_SOS, P.BANDPASS_ZI, P.BANDPASS_PADLEN, signal);

  // 5. Jendela analisis + z-score.
  const windowEnd = -P.EDGE_SECONDS;
  const windowStart = Math.max(times[0], windowEnd - P.WINDOW_SECONDS);
  const inWindow = Array.from(times, (t) => t >= windowStart && t <= windowEnd);
  const windowIdx = inWindow.flatMap((inside, i) => (inside ? [i] : []));

  let segment = windowIdx.map((i) => signal[i]);
  const segMean = mean(segment);
  const segStd = std(segment) || 1;
  const z = Float64Array.from(signal, (v) => (v - segMean) / segStd);
  segment = Float64Array.from(windowIdx, (i) => z[i]);

  // 6. Dua estimator.
  const { bpm: bpmPeaks, peaks } = rateFromPeaks(segment, fs);
  const { bpm: bpmFft, quality } = rateFromFft(segment, fs);

  const motionFraction = mean(windowIdx.map((i) => moving[i]));
  const coverage = trackingCoverage(timesMs, windowStart, windowEnd);
  const { status, bpm, source } = combine(bpmPeaks, bpmFft, quality, motionFraction, coverage);

  return {
    status,
    times,
    filtered: z,
    window: [windowStart, windowEnd],
    peakTimes: peaks.map((p) => times[windowIdx[p]]),
    bpmPeaks,
    bpmFft,
    fftQuality: quality,
    motionFraction,
    coverage,
    bpm,
    source,
  };
}

// =============================================================================
// Langkah-langkah pipeline
// =============================================================================

export function resample(timesMs, values, fs) {
  const last = timesMs[timesMs.length - 1];
  const rel = timesMs.map((t) => (t - last) / 1000);
  const n = Math.floor(-rel[0] * fs) + 1;
  const grid = Float64Array.from({ length: n }, (_, i) => (i - (n - 1)) / fs);
  return { times: grid, signal: interp(grid, rel, values) };
}

export function detectMotion(signal, fs) {
  const smoothLen = Math.max(1, Math.floor(P.MOTION_SMOOTH_SECONDS * fs));
  const smoothed = convolveOnesSame(signal, smoothLen, 1 / smoothLen);
  const speed = gradient(smoothed).map((v) => v * fs);
  const center = median(speed);
  const deviation = speed.map((v) => Math.abs(v - center));
  const robustSd = 1.4826 * median(deviation);
  const moving = new Uint8Array(signal.length);
  if (robustSd === 0) return moving;

  const spikes = deviation.map((d) => (d > P.MOTION_THRESHOLD * robustSd ? 1 : 0));
  const pad = Math.floor(P.MOTION_PAD_SECONDS * fs);
  const widened = convolveOnesSame(spikes, 2 * pad + 1);
  widened.forEach((v, i) => { moving[i] = v > 0 ? 1 : 0; });
  return moving;
}

export function patchOver(signal, moving) {
  const stillIdx = [];
  const movingIdx = [];
  moving.forEach((m, i) => (m ? movingIdx : stillIdx).push(i));
  if (!movingIdx.length || stillIdx.length < 2) return signal;
  const patched = Float64Array.from(signal);
  const filled = interp(movingIdx, stillIdx, stillIdx.map((i) => signal[i]));
  movingIdx.forEach((idx, k) => { patched[idx] = filled[k]; });
  return patched;
}

export function rateFromPeaks(segment, fs) {
  const peaks = findPeaks(segment, Math.floor(P.PEAK_MIN_DISTANCE_SECONDS * fs), P.PEAK_PROMINENCE);
  if (peaks.length < P.MIN_PEAKS) return { bpm: null, peaks };
  const intervals = peaks.slice(1).map((p, i) => p - peaks[i]);
  return { bpm: 60 / (median(intervals) / fs), peaks };
}

export function rateFromFft(segment, fs) {
  const window = hanning(segment.length);
  const tapered = Float64Array.from(segment, (v, i) => v * window[i]);
  const power = rfftPower(tapered, P.FFT_SIZE);

  let peakFreq = 0;
  let peakPower = -1;
  const band = [];
  power.forEach((p, k) => {
    const f = (k * fs) / P.FFT_SIZE;
    if (f >= P.BANDPASS_LOW_HZ && f <= P.BANDPASS_HIGH_HZ) {
      band.push([f, p]);
      if (p > peakPower) { peakPower = p; peakFreq = f; }
    }
  });

  const resolution = fs / segment.length;
  let near = 0;
  let total = 0;
  for (const [f, p] of band) {
    total += p;
    if (Math.abs(f - peakFreq) <= resolution) near += p;
  }
  return { bpm: 60 * peakFreq, quality: near / total };
}

export function trackingCoverage(timesMs, windowStart, windowEnd) {
  const last = timesMs[timesMs.length - 1];
  const inside = timesMs.map((t) => (t - last) / 1000).filter((t) => t >= windowStart && t <= windowEnd);
  if (inside.length < 2) return 0;
  let covered = 0;
  for (let i = 1; i < inside.length; i++) {
    const gap = inside[i] - inside[i - 1];
    if (gap <= 0.5) covered += gap;
  }
  return covered / (windowEnd - windowStart);
}

export function combine(bpmPeaks, bpmFft, quality, motionFraction, coverage) {
  if (coverage < P.MIN_COVERAGE) return { status: 'poor-tracking', bpm: null, source: null };
  if (motionFraction > P.MOTION_MAX_FRACTION) return { status: 'motion', bpm: null, source: null };
  if (quality < P.FFT_MIN_QUALITY) return { status: 'unstable', bpm: null, source: null };
  if (bpmPeaks === null) return { status: 'ok', bpm: bpmFft, source: 'FFT' };
  if (Math.abs(bpmPeaks - bpmFft) <= P.MAX_DISAGREEMENT_BPM) return { status: 'ok', bpm: bpmPeaks, source: 'puncak' };
  return { status: 'unstable', bpm: null, source: null };
}

// =============================================================================
// Angka yang ditampilkan (median 5 estimasi valid terakhir)
// =============================================================================

export class RateDisplay {
  constructor() {
    this.recent = [];
    this.bpm = null;
  }

  update(analysis) {
    this.add(analysis.bpm);
  }

  add(bpm) {
    if (bpm === null || bpm === undefined) return;
    this.recent.push(bpm);
    if (this.recent.length > P.SMOOTHING_COUNT) this.recent.shift();
    this.bpm = median(this.recent);
  }

  reset() {
    this.recent = [];
    this.bpm = null;
  }
}
