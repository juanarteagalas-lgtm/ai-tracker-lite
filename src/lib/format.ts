export const fmtNum = (v: number) => Math.round(v).toLocaleString("en-US");

export const fmtClock = (ms: number) =>
  new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

export const fmtTime = (ms: number) =>
  new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

export const fmtDate = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });

export const fmtWeekday = (d: Date) => d.toLocaleDateString("en-US", { weekday: "long" });

export function fmtSlot(slot: number) {
  const h = Math.floor(slot / 4);
  const m = (slot % 4) * 15;
  const suffix = h >= 12 ? "PM" : "AM";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, "0")} ${suffix}`;
}

export function fmtHour(h: number) {
  const suffix = h >= 12 ? "PM" : "AM";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour} ${suffix}`;
}

export function agoText(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 5) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m ago`;
  const d = Math.floor(h / 24);
  return d === 1 ? "1 day ago" : `${d} days ago`;
}

/** Time in view: seconds for short visits, minutes otherwise. Nothing measured yet reads as a dash. */
export function fmtDwell(minutes: number) {
  if (!minutes) return "–";
  if (minutes < 1) return `${Math.round(minutes * 60)} s`;
  return `${Math.round(minutes)} min`;
}

/** A wait: seconds under two minutes, then minutes. Nothing measured yet reads as a dash. */
export function fmtWait(seconds: number | null) {
  if (seconds === null || !Number.isFinite(seconds)) return "–";
  if (seconds < 1) return "0 s";
  if (seconds < 120) return `${Math.round(seconds)} s`;
  return `${Math.round(seconds / 60)} min`;
}

export function pctDelta(cur: number, prev: number) {
  if (!prev) return 0;
  return ((cur - prev) / prev) * 100;
}

export function cn(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

