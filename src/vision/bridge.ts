/**
 * Talks to the camera bridge (`bridge/bridge.mjs`), a small program on this computer that reads
 * network cameras with FFmpeg. Camera addresses and passwords go to the bridge once, when a
 * camera is added, and are kept only there. The app just remembers the bridge's camera id.
 */

export const BRIDGE_URL = process.env.NEXT_PUBLIC_BRIDGE_URL ?? "http://127.0.0.1:3302";

export type BridgeCamera = { id: string; name: string; host: string; state: string; error: string | null; viewers: number };
export type BridgeStatus = { ok: true; ffmpeg: string | null; cameras: BridgeCamera[] } | { ok: false };
export type TestResult = { ok: true; codec?: string; width?: number; height?: number } | { ok: false; error: string; detail?: string };
/** The camera's own picture, as FFmpeg reads it, before the bridge scales it down to at most 1280 wide and 15 fps. */
export type StreamStatus = { state: "idle" | "connecting" | "live" | "reconnecting"; error: string | null; codec?: string; width?: number; height?: number; fps?: number };
export type StreamMessage = { kind: "frame"; jpeg: Blob } | { kind: "status"; status: StreamStatus };

export class BridgeError extends Error {
  readonly status: number;
  constructor(message: string, status = 0) {
    super(message);
    this.status = status;
  }
}

const UNREACHABLE = "Can't reach the camera bridge on this computer. Start it with npm run bridge, and the camera will reconnect on its own.";

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BRIDGE_URL}${path}`, { ...init, cache: "no-store", headers: init?.body ? { "Content-Type": "application/json" } : undefined });
  } catch {
    throw new BridgeError(UNREACHABLE);
  }
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok && !("ok" in body)) throw new BridgeError(body.error ?? `The camera bridge answered with an error (${res.status}).`, res.status);
  return body;
}

export async function bridgeStatus(signal?: AbortSignal): Promise<BridgeStatus> {
  try {
    const s = await call<{ app?: string; ffmpeg: string | null; cameras: BridgeCamera[] }>("/api/status", { signal });
    return s.app === "aitracker-bridge" ? { ok: true, ffmpeg: s.ffmpeg, cameras: s.cameras } : { ok: false };
  } catch {
    return { ok: false };
  }
}

/** Grabs one frame from the address, to check it works before anything is saved. */
export async function testStream(url: string): Promise<TestResult> {
  try {
    return await call<TestResult>("/api/test", { method: "POST", body: JSON.stringify({ url }) });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : UNREACHABLE };
  }
}

export function saveBridgeCamera(name: string, url: string) {
  return call<BridgeCamera>("/api/cameras", { method: "POST", body: JSON.stringify({ name, url }) });
}

/** Setup finished: the bridge saves the camera, so it's still there after a restart. */
export function keepBridgeCamera(id: string) {
  return call<BridgeCamera>(`/api/cameras/${id}/keep`, { method: "POST", body: "{}" });
}

export async function forgetBridgeCamera(id: string) {
  try {
    await call(`/api/cameras/${id}`, { method: "DELETE" });
  } catch {}
}

/**
 * Yields JPEG frames and status updates as the bridge sends them. Each packet is 1 byte of type
 * (1 = JPEG, 2 = status), a 4 byte big-endian length, then the payload.
 */
export async function* readStream(id: string, signal: AbortSignal): AsyncGenerator<StreamMessage> {
  let res: Response;
  try {
    res = await fetch(`${BRIDGE_URL}/api/cameras/${id}/stream`, { signal, cache: "no-store" });
  } catch (err) {
    if (signal.aborted) return;
    throw new BridgeError(UNREACHABLE);
  }
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new BridgeError(body.error ?? "The camera bridge couldn't open this camera.", res.status);
  }
  const reader = res.body.getReader();
  let buf = new Uint8Array(0);
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      if (buf.length) {
        const next = new Uint8Array(buf.length + value.length);
        next.set(buf);
        next.set(value, buf.length);
        buf = next;
      } else buf = value;
      let at = 0;
      while (buf.length - at >= 5) {
        const view = new DataView(buf.buffer, buf.byteOffset + at, 5);
        const type = view.getUint8(0);
        const len = view.getUint32(1);
        if (buf.length - at - 5 < len) break;
        const payload = buf.subarray(at + 5, at + 5 + len);
        at += 5 + len;
        if (type === 1) yield { kind: "frame", jpeg: new Blob([payload.slice()], { type: "image/jpeg" }) };
        else if (type === 2) yield { kind: "status", status: JSON.parse(decoder.decode(payload)) as StreamStatus };
      }
      buf = at ? buf.slice(at) : buf;
    }
  } catch (err) {
    if (signal.aborted) return;
    throw err instanceof BridgeError ? err : new BridgeError(UNREACHABLE);
  } finally {
    reader.cancel().catch(() => {});
  }
}

// ---------------------------------------------------------------------------------------------
// Building a stream address from what people actually know: the brand, IP and login.

export type Brand = { id: string; label: string; help: string; main?: string; sub?: string };

export const BRANDS: Brand[] = [
  { id: "tapo", label: "TP-Link Tapo", main: "/stream1", sub: "/stream2", help: "Use the camera account set up in the Tapo app (camera settings, then Advanced settings, then Camera account). It's not your TP-Link ID." },
  { id: "reolink", label: "Reolink", main: "/h264Preview_01_main", sub: "/h264Preview_01_sub", help: "Use the camera's own login, and make sure RTSP is turned on in the Reolink app's network settings." },
  { id: "hikvision", label: "Hikvision", main: "/Streaming/Channels/101", sub: "/Streaming/Channels/102", help: "Use the camera's admin login." },
  { id: "dahua", label: "Dahua, Amcrest or Lorex", main: "/cam/realmonitor?channel=1&subtype=0", sub: "/cam/realmonitor?channel=1&subtype=1", help: "Use the camera's admin login." },
  { id: "axis", label: "Axis", main: "/axis-media/media.amp", sub: "/axis-media/media.amp?resolution=640x360", help: "Use a camera user with viewer rights." },
  { id: "other", label: "Another brand (paste the address)", help: "Find the RTSP address in the camera's manual or app. It usually starts with rtsp:// and may include a login." },
];

export type NetworkForm = { brand: string; address: string; username: string; password: string; stream: "main" | "sub"; url: string };

export const emptyNetworkForm: NetworkForm = { brand: "tapo", address: "", username: "", password: "", stream: "main", url: "" };

/** Accepts "192.168.1.20" or "192.168.1.20:8554", and returns host and port, or null. */
export function parseAddress(address: string): { host: string; port: number } | null {
  const m = address.trim().match(/^(?:[a-z]+:\/\/)?([a-z0-9.-]+|\[[0-9a-f:]+\])(?::(\d{1,5}))?\/?$/i);
  if (!m) return null;
  const port = m[2] ? Number(m[2]) : 554;
  return port > 0 && port < 65536 ? { host: m[1], port } : null;
}

export function buildStreamUrl(f: NetworkForm): string | null {
  if (f.brand === "other") {
    const url = f.url.trim();
    return /^(rtsps?|https?):\/\/\S+$/i.test(url) ? url : null;
  }
  const brand = BRANDS.find((b) => b.id === f.brand);
  const addr = parseAddress(f.address);
  if (!brand?.main || !addr) return null;
  const login = f.username ? `${encodeURIComponent(f.username)}${f.password ? `:${encodeURIComponent(f.password)}` : ""}@` : "";
  return `rtsp://${login}${addr.host}:${addr.port}${f.stream === "sub" ? brand.sub : brand.main}`;
}

export function hostOf(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}
