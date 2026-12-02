import type { Detection } from "./tracker";

export type DetectorStatus = "idle" | "loading" | "ready" | "error";

export type PersonDetector = {
  /** "GPU" or "CPU", whichever the browser could actually start. */
  backend: string;
  modelName: string;
  detect: (source: HTMLCanvasElement, timestampMs: number) => Detection[];
};

export const MODELS = {
  lite0: { label: "EfficientDet Lite0", path: "/vision/models/efficientdet_lite0.tflite" },
};
export type ModelKey = keyof typeof MODELS;

const WASM_PATH = "/vision/wasm";

let status: DetectorStatus = "idle";
let loading: Promise<PersonDetector> | null = null;
let current: PersonDetector | null = null;

export const detectorStatus = () => status;
export const loadedDetector = () => current;

export async function createDetector(modelKey: ModelKey): Promise<PersonDetector> {
  const { FilesetResolver, ObjectDetector } = await import("@mediapipe/tasks-vision");
  const fileset = await FilesetResolver.forVisionTasks(WASM_PATH);
  const model = MODELS[modelKey];
  const start = (delegate: "GPU" | "CPU") =>
    ObjectDetector.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: model.path, delegate },
      runningMode: "VIDEO",
      // Deliberately low: the tracker decides which detections are strong enough to trust.
      scoreThreshold: 0.2,
      maxResults: 30,
      categoryAllowlist: ["person"],
    });

  let backend = "GPU";
  let detector: Awaited<ReturnType<typeof start>>;
  try {
    detector = await start("GPU");
  } catch {
    backend = "CPU";
    detector = await start("CPU");
  }

  let lastTimestamp = 0;
  return {
    backend,
    modelName: model.label,
    detect(source, timestampMs) {
      // MediaPipe rejects timestamps that don't increase, and one detector serves every camera.
      lastTimestamp = Math.max(lastTimestamp + 1, Math.round(timestampMs));
      const { detections } = detector.detectForVideo(source, lastTimestamp);
      const out: Detection[] = [];
      for (const d of detections) {
        const b = d.boundingBox;
        if (!b) continue;
        out.push({
          x: b.originX / source.width,
          y: b.originY / source.height,
          w: b.width / source.width,
          h: b.height / source.height,
          score: d.categories[0]?.score ?? 0,
        });
      }
      return out;
    },
  };
}

/** Starts the detector once and shares it between cameras. A failed start can be retried. */
export function loadDetector(modelKey: ModelKey = "lite0"): Promise<PersonDetector> {
  if (loading) return loading;
  status = "loading";
  loading = createDetector(modelKey).then(
    (d) => {
      current = d;
      status = "ready";
      return d;
    },
    (err) => {
      status = "error";
      loading = null;
      throw err;
    },
  );
  return loading;
}
