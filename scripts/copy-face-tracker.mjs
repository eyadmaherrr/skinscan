/**
 * Copies what the live face scan's guide (lib/client/face-tracker.ts) needs
 * in the browser to public/vendor/, so it is served from this site and no
 * third party sees the camera page:
 *  - ONNX Runtime Web (WebAssembly build, from the onnxruntime-web package)
 *    -> public/vendor/ort/
 *  - the MediaPipe face detector and Face Mesh models (Apache-2.0, the same
 *    files the server uses, from models/) and their licence
 *    -> public/vendor/face/
 * Runs before `npm run dev` and `npm run build`; the copies are not
 * committed (.gitignore: public/vendor/).
 */
import { copyFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
// The package exports the WebAssembly file itself; the other two sit next to it in dist/.
const ortDist = path.dirname(require.resolve('onnxruntime-web/ort-wasm-simd-threaded.wasm'));
const root = process.cwd();

const files = [
  ...['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'].map((f) => [path.join(ortDist, f), path.join(root, 'public', 'vendor', 'ort', f)]),
  ...['face_detector.onnx', 'face_landmarks.onnx', 'LICENSE-MediaPipe-Apache-2.0.txt'].map((f) => [path.join(root, 'models', f), path.join(root, 'public', 'vendor', 'face', f)]),
];

for (const [source, target] of files) {
  await mkdir(path.dirname(target), { recursive: true });
  await copyFile(source, target);
}
console.log(`face scan guide: ${files.length} files -> public/vendor/ort, public/vendor/face`);
