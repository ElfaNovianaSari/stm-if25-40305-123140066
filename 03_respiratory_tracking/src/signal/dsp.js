// Fungsi numerik pengganti numpy/scipy yang dipakai signal_proc.py.
// Setiap fungsi meniru perilaku versi Python-nya supaya hasil web = hasil uji lokal.

export const mean = (x) => x.reduce((s, v) => s + v, 0) / x.length;

/** Standar deviasi populasi (numpy std, ddof=0). */
export function std(x) {
  const m = mean(x);
  return Math.sqrt(x.reduce((s, v) => s + (v - m) ** 2, 0) / x.length);
}

/** numpy.median */
export function median(x) {
  const s = Float64Array.from(x).sort();
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** scipy.stats.trim_mean: buang `fraction` nilai terkecil dan terbesar, lalu rata-rata. */
export function trimMean(x, fraction) {
  const s = Float64Array.from(x).sort();
  const cut = Math.floor(fraction * s.length);
  return mean(s.subarray(cut, s.length - cut));
}

/** numpy.interp (nilai di luar rentang dijepit ke ujung). xp harus naik. */
export function interp(x, xp, fp) {
  const out = new Float64Array(x.length);
  let j = 0;
  for (let i = 0; i < x.length; i++) {
    const xi = x[i];
    if (xi <= xp[0]) { out[i] = fp[0]; continue; }
    if (xi >= xp[xp.length - 1]) { out[i] = fp[fp.length - 1]; continue; }
    while (xp[j + 1] < xi) j++;
    const t = (xi - xp[j]) / (xp[j + 1] - xp[j]);
    out[i] = fp[j] + t * (fp[j + 1] - fp[j]);
  }
  return out;
}

/** scipy.signal.detrend(type="linear"): kurangi garis lurus hasil least squares. */
export function detrendLinear(x) {
  const n = x.length;
  const tMean = (n - 1) / 2;
  const yMean = mean(x);
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (i - tMean) * (x[i] - yMean);
    den += (i - tMean) ** 2;
  }
  const slope = den ? num / den : 0;
  return Float64Array.from(x, (v, i) => v - (yMean + slope * (i - tMean)));
}

/** numpy.gradient (edge_order=1). */
export function gradient(x) {
  const n = x.length;
  const out = new Float64Array(n);
  if (n < 2) return out;
  out[0] = x[1] - x[0];
  out[n - 1] = x[n - 1] - x[n - 2];
  for (let i = 1; i < n - 1; i++) out[i] = (x[i + 1] - x[i - 1]) / 2;
  return out;
}

/** numpy.convolve(x, ones(k) * weight, mode="same"). */
export function convolveOnesSame(x, k, weight = 1) {
  const n = x.length;
  const out = new Float64Array(n);
  const start = Math.floor((k - 1) / 2);
  for (let i = 0; i < n; i++) {
    const center = i + start;               // indeks pada hasil konvolusi penuh
    let sum = 0;
    for (let j = Math.max(0, center - k + 1); j <= Math.min(n - 1, center); j++) sum += x[j];
    out[i] = sum * weight;
  }
  return out;
}

/** numpy.hanning */
export function hanning(n) {
  if (n === 1) return Float64Array.of(1);
  return Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
}

// --- Filter Butterworth zero-phase (scipy.signal.sosfiltfilt) ------------------

function sosfilt(sos, x, zi) {
  const y = Float64Array.from(x);
  for (let s = 0; s < sos.length; s++) {
    const [b0, b1, b2, , a1, a2] = sos[s];
    let [z0, z1] = zi[s];
    for (let i = 0; i < y.length; i++) {
      const xi = y[i];
      const yi = b0 * xi + z0;              // direct form II transposed
      z0 = b1 * xi - a1 * yi + z1;
      z1 = b2 * xi - a2 * yi;
      y[i] = yi;
    }
  }
  return y;
}

function oddExtend(x, n) {
  const len = x.length;
  const out = new Float64Array(len + 2 * n);
  for (let i = 0; i < n; i++) {
    out[i] = 2 * x[0] - x[n - i];
    out[n + len + i] = 2 * x[len - 1] - x[len - 2 - i];
  }
  out.set(x, n);
  return out;
}

/** Filter maju lalu mundur (tanpa pergeseran fase), sama seperti scipy.signal.sosfiltfilt. */
export function sosfiltfilt(sos, zi, padlen, x) {
  const ext = oddExtend(x, padlen);
  const scaled = (v) => zi.map(([a, b]) => [a * v, b * v]);
  const forward = sosfilt(sos, ext, scaled(ext[0]));
  forward.reverse();
  const backward = sosfilt(sos, forward, scaled(forward[0]));
  backward.reverse();
  return backward.subarray(padlen, padlen + x.length);
}

// --- Deteksi puncak (scipy.signal.find_peaks dengan distance + prominence) -----

function localMaxima(x) {
  // Puncak = lebih tinggi dari tetangga; puncak datar diambil titik tengahnya.
  const peaks = [];
  let i = 1;
  const last = x.length - 1;
  while (i < last) {
    if (x[i - 1] < x[i]) {
      let ahead = i + 1;
      while (ahead < last && x[ahead] === x[i]) ahead++;
      if (x[ahead] < x[i]) {
        peaks.push(Math.floor((i + ahead - 1) / 2));
        i = ahead;
      }
    }
    i++;
  }
  return peaks;
}

function selectByDistance(peaks, x, distance) {
  // Puncak tertinggi didahulukan; puncak lain yang terlalu dekat dibuang.
  const keep = peaks.map(() => true);
  const order = peaks.map((_, i) => i).sort((a, b) => x[peaks[a]] - x[peaks[b]]);
  for (let j = order.length - 1; j >= 0; j--) {
    const i = order[j];
    if (!keep[i]) continue;
    for (let k = i - 1; k >= 0 && peaks[i] - peaks[k] < distance; k--) keep[k] = false;
    for (let k = i + 1; k < peaks.length && peaks[k] - peaks[i] < distance; k++) keep[k] = false;
  }
  return peaks.filter((_, i) => keep[i]);
}

function prominence(x, peak) {
  let leftMin = x[peak];
  for (let i = peak; i >= 0 && x[i] <= x[peak]; i--) leftMin = Math.min(leftMin, x[i]);
  let rightMin = x[peak];
  for (let i = peak; i < x.length && x[i] <= x[peak]; i++) rightMin = Math.min(rightMin, x[i]);
  return x[peak] - Math.max(leftMin, rightMin);
}

export function findPeaks(x, distance, minProminence) {
  const peaks = selectByDistance(localMaxima(x), x, distance);
  return peaks.filter((p) => prominence(x, p) >= minProminence);
}

// --- FFT -------------------------------------------------------------------------

/** Daya spektrum |rfft(x, n)|^2 (zero-padding sampai n, n harus pangkat 2). */
export function rfftPower(x, n) {
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  re.set(x.subarray ? x.subarray(0, n) : x.slice(0, n));

  // Bit-reversal lalu butterfly radix-2.
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const angle = (-2 * Math.PI) / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < size / 2; k++) {
        const wr = Math.cos(angle * k);
        const wi = Math.sin(angle * k);
        const a = start + k;
        const b = a + size / 2;
        const tr = re[b] * wr - im[b] * wi;
        const ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
      }
    }
  }
  return Float64Array.from({ length: n / 2 + 1 }, (_, k) => re[k] ** 2 + im[k] ** 2);
}
