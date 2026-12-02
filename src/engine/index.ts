import { useSyncExternalStore } from "react";
import { DemoEngine } from "./demo";
import { LiveEngine } from "./live";

export type Workspace = "demo" | "live";
export type AnyEngine = DemoEngine | LiveEngine;

const WORKSPACE_KEY = "aitracker.workspace";

export const demoEngine = new DemoEngine();
export const liveEngine = new LiveEngine();

let workspace: Workspace = "demo";
let loaded = false;
const listeners = new Set<() => void>();

const engineFor = (w: Workspace): AnyEngine => (w === "demo" ? demoEngine : liveEngine);

/** The engine behind whichever site is showing. Cameras in the other site keep running. */
export function getEngine(): AnyEngine {
  return engineFor(workspace);
}

export function getWorkspace() {
  return workspace;
}

/** Starts the site that was last open. Safe to call repeatedly. */
export function startEngine() {
  if (!loaded) {
    loaded = true;
    try {
      if (localStorage.getItem(WORKSPACE_KEY) === "live") workspace = "live";
    } catch {}
  }
  // Real cameras keep counting while the demo is showing, so the live site always runs.
  liveEngine.start();
  if (workspace === "demo") demoEngine.start();
  demoEngine.paused = workspace !== "demo";
}

export function setWorkspace(next: Workspace) {
  if (workspace === next) return;
  workspace = next;
  try {
    localStorage.setItem(WORKSPACE_KEY, next);
  } catch {}
  startEngine();
  listeners.forEach((fn) => fn());
}

const subscribeWorkspace = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

const zero = () => 0;
const demoName = () => "demo" as Workspace;

/** Re-renders the caller when the site is switched or publishes (about twice a second). */
export function useEngine(): AnyEngine {
  const current = useSyncExternalStore(subscribeWorkspace, getWorkspace, demoName);
  const e = engineFor(current);
  useSyncExternalStore(e.subscribe, e.getVersion, zero);
  return e;
}

if (process.env.NODE_ENV === "development" && typeof window !== "undefined") {
  (window as unknown as { __aitracker: unknown }).__aitracker = {
    demoEngine,
    liveEngine,
    setWorkspace,
    evaluate: (o: import("@/vision/evaluate").EvalOptions) => import("@/vision/evaluate").then((m) => m.evaluate(o)),
  };
}
