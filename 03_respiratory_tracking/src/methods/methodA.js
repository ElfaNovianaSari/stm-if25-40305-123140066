// Metode A – pelacakan bahu klasik (tanpa model deep learning), dengan OpenCV.js.
// Terjemahan langsung dari backend/method_a.py:
//
//   Kalibrasi (sekali / tombol): gray -> Haar -> kotak wajah stabil -> 2 ROI bahu dikunci
//   Tiap frame, per ROI: crop -> CLAHE -> blur -> optical flow -> gerak vertikal -> agregasi
//   lalu: rata-rata kiri & kanan -> dijumlahkan (integrasi) -> posisi bahu
//
// Catatan OpenCV.js: setiap cv.Mat harus dihapus manual (.delete()), kalau tidak memori bocor.
import * as P from '../params.js';
import { mean, median, trimMean } from '../signal/dsp.js';

export class MethodA {
  constructor(cv, faceDetector) {
    this.cv = cv;
    this.faceDetector = faceDetector;
    this.clahe = new cv.CLAHE(P.CLAHE_CLIP_LIMIT, new cv.Size(P.CLAHE_TILE_GRID, P.CLAHE_TILE_GRID));
    this.gray = new cv.Mat();
    this.rois = [];
    // Letak ROI relatif terhadap wajah; bisa digeser dari tombol di aplikasi.
    this.roiDown = P.ROI_DOWN_OFFSET;
    this.roiSide = P.ROI_SIDE_OFFSET;
    this.recalibrate();
  }

  /** Geser ROI (kelipatan ukuran wajah), lalu kalibrasi ulang. */
  moveRoi(down, side) {
    this.roiDown = Math.round((this.roiDown + down) * 10) / 10;
    this.roiSide = Math.round((this.roiSide + side) * 10) / 10;
    this.recalibrate();
  }

  /** Lupakan ROI lama; kalibrasi ulang dimulai di frame berikutnya. */
  recalibrate() {
    this.rois.forEach((roi) => roi.delete());
    this.rois = [];
    this.face = null;
    this.recentFaces = [];
    this.positionPx = 0;
    this.lostFrames = 0;     // berapa frame berturut-turut tracking gagal
  }

  /** frameRgba: cv.Mat RGBA (dari canvas). */
  process(frameRgba, timeMs) {
    const { cv } = this;
    cv.cvtColor(frameRgba, this.gray, cv.COLOR_RGBA2GRAY);

    if (!this.rois.length) return this.calibrate(timeMs);

    const motions = this.rois.map((roi) => roi.verticalMotion(this.preprocess(roi), timeMs));
    const valid = motions.filter((m) => m !== null);
    const result = {
      status: 'ok',
      face: this.face,
      rois: this.rois.map((roi) => roi.rect),
      points: this.rois.map((roi) => roi.pointsInFrame()),
      shoulderY: null,
    };
    if (!valid.length) {
      // Tracking gagal terus (misalnya orang bergerak besar) -> cari bahu lagi otomatis.
      this.lostFrames += 1;
      if (this.lostFrames >= P.LOST_FRAMES_RECALIBRATE) {
        this.recalibrate();
        return { status: 'calibrating', face: null, rois: [], points: [], shoulderY: null };
      }
      result.status = 'lost';
      return result;
    }
    this.lostFrames = 0;

    // Gabung kiri + kanan, lalu integrasi (optical flow = kecepatan, kita butuh posisi).
    this.positionPx += mean(valid);
    result.shoulderY = this.positionPx / this.gray.rows;   // satuan sama dengan Metode B
    return result;
  }

  calibrate(timeMs) {
    const { cv } = this;
    const faces = new cv.RectVector();
    this.faceDetector.detectMultiScale(
      this.gray, faces, P.HAAR_SCALE_FACTOR, P.HAAR_MIN_NEIGHBORS, 0,
      new cv.Size(P.HAAR_MIN_FACE_PX, P.HAAR_MIN_FACE_PX), new cv.Size(0, 0),
    );
    let face = null;
    for (let i = 0; i < faces.size(); i++) {
      const f = faces.get(i);
      if (!face || f.width * f.height > face[2] * face[3]) face = [f.x, f.y, f.width, f.height];
    }
    faces.delete();

    if (!face) {
      this.recentFaces = [];
      return { status: 'no-face', face: null, rois: [], points: [], shoulderY: null };
    }

    // Wajah harus diam: kalau bergeser terlalu jauh, hitungan diulang.
    const previous = this.recentFaces[this.recentFaces.length - 1];
    if (previous && centerShift(face, previous) > P.CALIBRATION_MAX_SHIFT_PX) this.recentFaces = [];
    this.recentFaces.push(face);

    if (this.recentFaces.length < P.CALIBRATION_FRAMES) {
      return { status: 'calibrating', face, rois: [], points: [], shoulderY: null };
    }

    // Wajah stabil -> kunci kotak wajah (rata-rata) dan bangun ROI bahu.
    this.face = [0, 1, 2, 3].map((k) => Math.trunc(mean(this.recentFaces.map((f) => f[k]))));
    const rects = shoulderRois(this.face, this.gray.cols, this.gray.rows, this.roiDown, this.roiSide);
    if (!rects.length) {
      this.recentFaces = [];
      return { status: 'roi-outside', face: this.face, rois: [], points: [], shoulderY: null };
    }

    this.rois = rects.map((rect) => new ShoulderRoi(cv, rect, this.gray.cols, this.gray.rows));
    this.rois.forEach((roi) => roi.start(this.preprocess(roi), timeMs));
    return { status: 'calibrating', face: this.face, rois: rects, points: [], shoulderY: null };
  }

  /** Crop ROI (+ margin) -> CLAHE -> Gaussian blur. Mat hasil dimiliki ROI. */
  preprocess(roi) {
    const { cv } = this;
    const view = this.gray.roi(new cv.Rect(roi.x0, roi.y0, roi.x1 - roi.x0, roi.y1 - roi.y0));
    const crop = view.clone();
    view.delete();
    if (P.USE_CLAHE) this.clahe.apply(crop, crop);
    if (P.USE_BLUR) cv.GaussianBlur(crop, crop, new cv.Size(P.BLUR_KERNEL, P.BLUR_KERNEL), 0);
    return crop;
  }

  delete() {
    this.recalibrate();
    this.clahe.delete();
    this.gray.delete();
  }
}

class ShoulderRoi {
  constructor(cv, rect, frameW, frameH) {
    const [x, y, w, h] = rect;
    const m = P.ROI_MARGIN_PX;
    this.cv = cv;
    this.rect = rect;
    this.x0 = Math.max(0, x - m);
    this.y0 = Math.max(0, y - m);
    this.x1 = Math.min(frameW, x + w + m);
    this.y1 = Math.min(frameH, y + h + m);

    // Mask: hanya area ROI (tanpa margin) yang dipakai untuk mengukur gerak.
    const cropW = this.x1 - this.x0;
    const cropH = this.y1 - this.y0;
    this.mask = cv.Mat.zeros(cropH, cropW, cv.CV_8UC1);
    this.maskData = new Uint8Array(cropW * cropH);
    for (let r = y - this.y0; r < y + h - this.y0; r++) {
      for (let c = x - this.x0; c < x + w - this.x0; c++) {
        this.mask.ucharPtr(r, c)[0] = 255;
        this.maskData[r * cropW + c] = 1;
      }
    }

    this.prev = null;          // crop frame sebelumnya (sudah di-preprocess)
    this.points = null;        // titik LK, cv.Mat N x 1 (CV_32FC2), koordinat crop
    this.nDetected = 0;
    this.detectedAtMs = 0;
  }

  start(crop, timeMs) {
    this.prev = crop;
    if (P.TRACKER === 'lk') this.detectPoints(crop, timeMs);
  }

  /** Gerak vertikal dari frame sebelumnya ke frame ini (piksel, + = turun). */
  verticalMotion(crop, timeMs) {
    const dys = P.TRACKER === 'lk' ? this.lucasKanade(crop, timeMs) : this.farneback(crop);
    this.prev.delete();
    this.prev = crop;
    if (!dys || dys.length < P.LK_MIN_POINTS) return null;
    return P.AGGREGATION === 'median' ? median(dys) : trimMean(dys, P.TRIM_FRACTION);
  }

  pointsInFrame() {
    if (!this.points) return [];
    const d = this.points.data32F;
    const out = [];
    for (let i = 0; i < d.length; i += 2) out.push([d[i] + this.x0, d[i + 1] + this.y0]);
    return out;
  }

  lucasKanade(crop, timeMs) {
    const { cv } = this;
    if (this.needsNewPoints(timeMs)) this.detectPoints(this.prev, timeMs);
    if (!this.points || this.points.rows === 0) return null;

    const next = new cv.Mat();
    const status = new cv.Mat();
    const err = new cv.Mat();
    const criteria = new cv.TermCriteria(cv.TERM_CRITERIA_EPS | cv.TERM_CRITERIA_COUNT, 30, 0.01);
    cv.calcOpticalFlowPyrLK(this.prev, crop, this.points, next, status, err,
      new cv.Size(P.LK_WINDOW, P.LK_WINDOW), P.LK_PYRAMID_LEVELS, criteria);

    const before = this.points.data32F;
    const after = next.data32F;
    const dys = [];
    const kept = [];
    for (let i = 0; i < status.rows; i++) {
      if (status.data[i] === 1) {
        dys.push(after[2 * i + 1] - before[2 * i + 1]);
        kept.push(after[2 * i], after[2 * i + 1]);
      }
    }
    this.points.delete();
    this.points = kept.length ? cv.matFromArray(kept.length / 2, 1, cv.CV_32FC2, kept) : null;
    next.delete(); status.delete(); err.delete();
    return dys;
  }

  farneback(crop) {
    const { cv } = this;
    const flow = new cv.Mat();
    cv.calcOpticalFlowFarneback(this.prev, crop, flow, 0.5, 3, P.FARNEBACK_WINDOW, 3, 5, 1.2, 0);
    const d = flow.data32F;
    const dys = [];
    for (let i = 0; i < this.maskData.length; i++) if (this.maskData[i]) dys.push(d[2 * i + 1]);
    flow.delete();
    return dys;
  }

  needsNewPoints(timeMs) {
    if (!this.points) return true;
    const tooFew = this.points.rows < this.nDetected * P.LK_REDETECT_FRACTION;
    const tooOld = timeMs - this.detectedAtMs > P.LK_REDETECT_SECONDS * 1000;
    return tooFew || tooOld;
  }

  detectPoints(crop, timeMs) {
    const { cv } = this;
    if (this.points) this.points.delete();
    const corners = new cv.Mat();
    cv.goodFeaturesToTrack(crop, corners, P.LK_MAX_POINTS, P.LK_QUALITY, P.LK_MIN_DISTANCE, this.mask);
    this.points = corners.rows ? corners : null;
    if (!corners.rows) corners.delete();
    this.nDetected = this.points ? this.points.rows : 0;
    this.detectedAtMs = timeMs;
  }

  delete() {
    this.prev?.delete();
    this.points?.delete();
    this.mask.delete();
  }
}

function shoulderRois(face, frameW, frameH, downOffset, sideOffset) {
  const [fx, fy, fw, fh] = face;
  const faceCx = fx + fw / 2;
  const faceCy = fy + fh / 2;
  const roiW = P.ROI_WIDTH * fw;
  const roiH = P.ROI_HEIGHT * fh;
  const roiCy = faceCy + downOffset * fh;

  const rois = [];
  for (const side of [-1, 1]) {
    const roiCx = faceCx + side * sideOffset * fw;
    const x0 = Math.max(0, Math.trunc(roiCx - roiW / 2));
    const y0 = Math.max(0, Math.trunc(roiCy - roiH / 2));
    const x1 = Math.min(frameW, Math.trunc(roiCx + roiW / 2));
    const y1 = Math.min(frameH, Math.trunc(roiCy + roiH / 2));
    if (x1 - x0 >= 20 && y1 - y0 >= 20) rois.push([x0, y0, x1 - x0, y1 - y0]);
  }
  return rois;
}

function centerShift(a, b) {
  return Math.hypot(a[0] + a[2] / 2 - (b[0] + b[2] / 2), a[1] + a[3] / 2 - (b[1] + b[3] / 2));
}
