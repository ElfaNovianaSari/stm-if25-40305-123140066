// Menyalin file WASM MediaPipe dari node_modules ke public/ supaya app
// tidak bergantung pada CDN luar saat dinilai.
import { cpSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const dst = join(root, 'public', 'mediapipe', 'wasm');

if (!existsSync(src)) {
  console.error(`[copy-mediapipe-wasm] Tidak ditemukan: ${src}. Jalankan "npm install" dulu.`);
  process.exit(1);
}
cpSync(src, dst, { recursive: true });
console.log(`[copy-mediapipe-wasm] ${src} -> ${dst}`);
