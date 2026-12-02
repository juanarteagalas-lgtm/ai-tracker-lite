/**
 * Keeps the screen on while a camera is counting. A phone that dims and locks stops running the
 * page, and with it the counting. The lock is dropped when the page is hidden, so it's taken
 * again whenever the page comes back, or on the next tap if the browser wanted one first.
 */
let wanted = false;
let held: WakeLockSentinel | null = null;
let asking = false;
let listening = false;

async function acquire() {
  if (!wanted || held || asking || typeof navigator === "undefined" || !("wakeLock" in navigator) || document.visibilityState !== "visible") return;
  asking = true;
  try {
    const lock = await navigator.wakeLock.request("screen");
    if (!wanted) {
      void lock.release();
      return;
    }
    held = lock;
    lock.addEventListener("release", () => {
      if (held === lock) held = null;
    });
  } catch {
    // Not allowed right now (for example low battery mode). The next tap or return tries again.
  } finally {
    asking = false;
  }
}

export function keepScreenOn(on: boolean) {
  if (on === wanted) return;
  wanted = on;
  if (typeof document === "undefined") return;
  if (!listening) {
    listening = true;
    document.addEventListener("visibilitychange", () => void acquire());
    document.addEventListener("pointerdown", () => void acquire(), { passive: true });
  }
  if (on) void acquire();
  else {
    void held?.release();
    held = null;
  }
}
