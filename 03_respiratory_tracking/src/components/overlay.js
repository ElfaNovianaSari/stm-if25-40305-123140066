// Gambar hasil tracking di atas video. Canvas overlay berukuran sama dengan frame kerja.

const GREEN = '#22c55e';
const ORANGE = '#f59e0b';
const GRAY = 'rgba(200, 200, 200, 0.8)';

export function clearOverlay(canvas) {
  canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
}

/** Metode A: kotak wajah, ROI bahu (hijau = terlacak), titik LK. Koordinat dalam piksel frame kerja. */
export function drawMethodA(canvas, result) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  if (result.face) {
    ctx.strokeStyle = GRAY;
    ctx.lineWidth = 1;
    ctx.strokeRect(...result.face);
  }
  ctx.strokeStyle = result.status === 'ok' ? GREEN : ORANGE;
  ctx.lineWidth = 2.5;
  for (const rect of result.rois) ctx.strokeRect(...rect);

  ctx.fillStyle = '#ffffff';
  for (const points of result.points) {
    for (const [x, y] of points) {
      ctx.beginPath();
      ctx.arc(x, y, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Metode B: titik bahu 11/12, garis bahu, dan garis posisi yang dipakai sebagai sinyal. */
export function drawMethodB(canvas, result) {
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  ctx.clearRect(0, 0, w, h);
  if (!result.left) return;

  const { left, right, leftUsed, rightUsed } = result;
  ctx.lineWidth = 3;
  ctx.strokeStyle = leftUsed && rightUsed ? GREEN : ORANGE;
  ctx.beginPath();
  ctx.moveTo(left.x * w, left.y * h);
  ctx.lineTo(right.x * w, right.y * h);
  ctx.stroke();

  for (const [p, used] of [[left, leftUsed], [right, rightUsed]]) {
    ctx.fillStyle = used ? GREEN : ORANGE;
    ctx.beginPath();
    ctx.arc(p.x * w, p.y * h, 7, 0, Math.PI * 2);
    ctx.fill();
  }

  if (result.status === 'ok') {
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.moveTo(0, result.shoulderY * h);
    ctx.lineTo(w, result.shoulderY * h);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}
