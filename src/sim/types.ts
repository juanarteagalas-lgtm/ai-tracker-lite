import type { Box } from "@/vision/tracker";
import type { Uniform } from "@/staff/uniform";

export type Pt = { x: number; y: number };

export type SceneId = "entrance" | "floor" | "checkout" | "cafe" | "stockroom" | "dock";

export type LensId = "people";

export type QualityItem = { label: string; value: string; level: "good" | "fair" | "poor" };

export type CameraInfo = {
  id: string;
  code: string;
  name: string;
  location: string;
  lenses: LensId[];
  resolution: string;
  nominalFps: number;
  score: number;
  quality: QualityItem[];
  userAdded?: boolean;
  draft?: boolean;
};

export type CameraDef = CameraInfo & { sceneId: SceneId };

export type Zone = {
  id: string;
  cameraId: string;
  name: string;
  kind: "line" | "area";
  points: Pt[];
  capacity?: number;
  queue?: boolean;
  restricted?: boolean;
  primary?: boolean;
  flip?: boolean;
  count: number;
  in: number;
  out: number;
  series: number[];
  flashAt: number;
};

/** One detected person in a captured frame. Plain data so clips stay cheap to store. */
export type FrameAgent = {
  id: number;
  x: number;
  z: number;
  h: number;
  look: number;
  phase: number;
  sit: boolean;
  alpha: number;
  conf: number;
};

export type SimFrame = { t: number; sceneId: SceneId; agents: FrameAgent[] };

export type LiveBox = { id: number; box: Box; score: number };
/** A moment from a real camera, as a small JPEG plus who was detected in it. */
export type LiveFrame = { t: number; image: string; boxes: LiveBox[] };

export type Frame = SimFrame | LiveFrame;
export const isLiveFrame = (f: Frame): f is LiveFrame => "image" in f;

export type Severity = "warning" | "critical";
export type AlertStatus = "open" | "acknowledged" | "resolved";

export type AlertLogEntry = { at: number; text: string };

export type Alert = {
  id: string;
  ruleId: string;
  severity: Severity;
  title: string;
  why: string;
  cameraId: string;
  at: number;
  status: AlertStatus;
  metricLabel: string;
  metricValue: string;
  metricLimit: string;
  confidence: number | null;
  frames: Frame[];
  marker: number;
  captureLeft: number;
  log: AlertLogEntry[];
};

export type RuleKind = "queue" | "occupancy" | "zone_capacity" | "restricted" | "offline" | "staff_ratio" | "unattended";

export type Rule = {
  id: string;
  kind: RuleKind;
  subject: string;
  condition: string;
  unit: string;
  threshold: number | null;
  forSec: number;
  severity: Severity;
  enabled: boolean;
  zoneId?: string;
};

export type FeedEvent = {
  id: string;
  at: number;
  cameraId: string;
  kind: "entry" | "exit" | "line" | "alert" | "system";
  text: string;
  conf: number | null;
  frame: Frame | null;
};

export type Settings = {
  privacy: boolean;
  /** What staff wear, so they're told apart from customers. Null until it's set. */
  staffUniform: Uniform | null;
  retentionDays: number;
  capacity: number;
};
