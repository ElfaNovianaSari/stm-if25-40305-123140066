import { useEffect, useRef } from 'react';

/**
 * Grafik sinyal `seconds` detik terakhir, digambar ulang tiap 100 ms langsung ke canvas
 * (tanpa re-render React per frame).
 *
 * getData() -> { times: detik relatif (0 = sekarang), values, peakTimes?, window? } atau null
 */
export function SignalChart({ getData, seconds, title, color = 'var(--line)' }) {
  const canvasRef = useRef(null);
  const getDataRef = useRef(getData);
  getDataRef.current = getData;

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');

    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const css = getComputedStyle(canvas);
      const gridColor = css.getPropertyValue('--grid').trim();
      const mutedColor = css.getPropertyValue('--muted').trim();
      const tintColor = css.getPropertyValue('--tint').trim();
      const lineColor = color.startsWith('var(') ? css.getPropertyValue(color.slice(4, -1)).trim() : color;
      const toX = (t) => w * (1 + t / seconds);

      const data = getDataRef.current();

      if (data?.window) {
        ctx.fillStyle = tintColor;
        ctx.fillRect(toX(data.window[0]), 0, toX(data.window[1]) - toX(data.window[0]), h);
      }
      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 1;
      for (let s = 0; s <= seconds; s += 5) {
        ctx.beginPath();
        ctx.moveTo((s / seconds) * w, 0);
        ctx.lineTo((s / seconds) * w, h);
        ctx.stroke();
      }

      if (!data || data.times.length < 2) {
        ctx.fillStyle = mutedColor;
        ctx.font = '13px system-ui, sans-serif';
        ctx.fillText('Menunggu data…', 10, h / 2);
        return;
      }

      let lo = Infinity;
      let hi = -Infinity;
      for (const v of data.values) {
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      const margin = (hi - lo) * 0.1 || 1e-6;
      lo -= margin;
      hi += margin;
      const toY = (v) => h - 4 - ((v - lo) / (hi - lo)) * (h - 8);

      ctx.strokeStyle = lineColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      data.times.forEach((t, i) => (i ? ctx.lineTo(toX(t), toY(data.values[i])) : ctx.moveTo(toX(t), toY(data.values[i]))));
      ctx.stroke();

      if (data.peakTimes?.length) {
        ctx.fillStyle = '#ef4444';
        for (const pt of data.peakTimes) {
          // nilai di titik puncak: cari sampel terdekat
          let k = 0;
          while (k < data.times.length - 1 && data.times[k] < pt) k++;
          ctx.beginPath();
          ctx.arc(toX(pt), toY(data.values[k]), 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    const id = setInterval(draw, 100);
    draw();
    return () => clearInterval(id);
  }, [seconds, color]);

  return (
    <figure className="chart">
      <figcaption>{title}</figcaption>
      <canvas ref={canvasRef} className="chart-canvas" />
      <div className="chart-axis">
        <span>−{seconds} dtk</span>
        <span>sekarang</span>
      </div>
    </figure>
  );
}
