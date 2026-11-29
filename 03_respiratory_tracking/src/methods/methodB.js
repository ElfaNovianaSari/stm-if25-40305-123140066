// Metode B – pelacakan bahu dengan model pose (MediaPipe Pose Landmarker, versi JS).
// Terjemahan langsung dari backend/method_b.py: landmark 11 (bahu kiri), 12 (bahu kanan),
// 0 (hidung). Tidak ada tracking dan tidak ada preprocessing citra.
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import * as P from '../params.js';

const NOSE = 0;
const LEFT_SHOULDER = 11;
const RIGHT_SHOULDER = 12;

async function createLandmarker(vision, modelPath, delegate) {
  return PoseLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: modelPath, delegate },
    runningMode: 'VIDEO',
    numPoses: 1,
  });
}

export async function createMethodB(wasmPath, modelPath) {
  const vision = await FilesetResolver.forVisionTasks(wasmPath);
  let landmarker;
  let delegate = 'GPU';
  try {
    landmarker = await createLandmarker(vision, modelPath, 'GPU');
  } catch (err) {
    console.warn('GPU tidak tersedia, pakai CPU:', err);
    delegate = 'CPU';
    landmarker = await createLandmarker(vision, modelPath, 'CPU');
  }
  return new MethodB(landmarker, delegate);
}

class MethodB {
  constructor(landmarker, delegate) {
    this.landmarker = landmarker;
    this.delegate = delegate;
    this.lastTimestampMs = -1;   // mode VIDEO mewajibkan timestamp yang selalu naik
  }

  process(video, timeMs) {
    const timestampMs = Math.max(Math.round(timeMs), this.lastTimestampMs + 1);
    this.lastTimestampMs = timestampMs;

    const landmarks = this.landmarker.detectForVideo(video, timestampMs).landmarks?.[0];
    if (!landmarks) return { status: 'no-pose', shoulderY: null };

    const point = (i) => ({ x: landmarks[i].x, y: landmarks[i].y, visibility: landmarks[i].visibility ?? 1 });
    const left = point(LEFT_SHOULDER);
    const right = point(RIGHT_SHOULDER);
    const nose = point(NOSE);
    const leftUsed = left.visibility >= P.MIN_VISIBILITY;
    const rightUsed = right.visibility >= P.MIN_VISIBILITY;

    const result = { status: 'ok', left, right, nose, leftUsed, rightUsed, shoulderY: null };
    if (leftUsed && rightUsed) result.shoulderY = (left.y + right.y) / 2;   // jitter saling meredam
    else if (leftUsed) result.shoulderY = left.y;                          // bahu kanan tertutup
    else if (rightUsed) result.shoulderY = right.y;                        // bahu kiri tertutup
    else result.status = 'shoulder-hidden';
    return result;
  }

  close() {
    this.landmarker.close();
  }
}
