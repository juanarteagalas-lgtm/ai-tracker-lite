// Puts the detection engine's files where the browser can load them, so nothing
// is fetched from a third party at runtime and video stays on the device.
// Safe to run repeatedly: it only does work when a file is missing or out of date.
import { copyFileSync, createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const wasmFrom = join(root, "node_modules/@mediapipe/tasks-vision/wasm");
const wasmTo = join(root, "public/vision/wasm");
const modelDir = join(root, "public/vision/models");

const MODELS = [
  {
    file: "efficientdet_lite0.tflite",
    url: "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite",
    bytes: 7254339,
    dir: modelDir,
  },
];

mkdirSync(wasmTo, { recursive: true });
mkdirSync(modelDir, { recursive: true });

for (const name of ["vision_wasm_internal.js", "vision_wasm_internal.wasm"]) {
  const from = join(wasmFrom, name);
  const to = join(wasmTo, name);
  if (!existsSync(from)) {
    console.warn(`[vision] ${name} is missing. Run npm install first.`);
    continue;
  }
  if (!existsSync(to) || statSync(to).size !== statSync(from).size) copyFileSync(from, to);
}

for (const model of MODELS) {
  const to = join(model.dir, model.file);
  if (existsSync(to) && statSync(to).size === model.bytes) continue;
  console.log(`[vision] Downloading ${model.file} (${(model.bytes / 1e6).toFixed(1)} MB)`);
  const partial = `${to}.partial`;
  try {
    const res = await fetch(model.url);
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    await pipeline(Readable.fromWeb(res.body), createWriteStream(partial));
    if (statSync(partial).size !== model.bytes) throw new Error("size mismatch");
    renameSync(partial, to);
  } catch (err) {
    rmSync(partial, { force: true });
    // Not fatal: the app still runs, and camera setup explains that detection is unavailable.
    console.warn(`[vision] Could not download ${model.file}: ${err.message}. Run "npm run setup:vision" when online.`);
  }
}
