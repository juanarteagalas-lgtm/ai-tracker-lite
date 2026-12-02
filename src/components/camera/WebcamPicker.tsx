"use client";

import { useEffect, useState, type ReactNode } from "react";
import { inputClass } from "@/components/ui/primitives";
import { cn } from "@/lib/format";
import type { LiveCamera } from "@/vision/liveCamera";

/**
 * Picks which webcam to use when there's more than one: a USB camera, a capture card, or an
 * iPhone acting as a webcam. Hidden when there's only one camera to choose from.
 */
export function WebcamPicker({ cam, className, inline, fallback = null }: { cam: LiveCamera; className?: string; inline?: boolean; fallback?: ReactNode }) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);

  useEffect(() => {
    const md = navigator.mediaDevices;
    if (!md?.enumerateDevices) return;
    let alive = true;
    const load = () =>
      md
        .enumerateDevices()
        .then((list) => alive && setDevices(list.filter((d) => d.kind === "videoinput" && d.deviceId)))
        .catch(() => {});
    void load();
    md.addEventListener("devicechange", load);
    return () => {
      alive = false;
      md.removeEventListener("devicechange", load);
    };
    // Names are only shared once camera access is allowed, so look again when the camera starts.
  }, [cam.state]);

  if (devices.length < 2) return <>{fallback}</>;
  // Some cameras don't report an id for the stream, so fall back to matching the name.
  const current = devices.find((d) => d.deviceId === cam.def.deviceId)?.deviceId ?? devices.find((d) => d.label && d.label === cam.deviceLabel)?.deviceId ?? "";
  return (
    <select
      aria-label="Which camera"
      value={current}
      disabled={cam.state === "starting"}
      onChange={(ev) => void cam.startWebcam(ev.target.value, true)}
      className={cn(inline ? "h-6 max-w-full cursor-pointer truncate rounded-sm bg-transparent text-sm text-muted hover:text-ink focus:outline-none focus-visible:ring-1 focus-visible:ring-accent" : cn(inputClass, "cursor-pointer truncate"), className)}
    >
      {!current && <option value="">Choose a camera</option>}
      {devices.map((d, i) => (
        <option key={d.deviceId} value={d.deviceId}>
          {d.label || `Camera ${i + 1}`}
        </option>
      ))}
    </select>
  );
}
