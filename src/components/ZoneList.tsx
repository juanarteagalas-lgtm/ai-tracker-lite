"use client";

import { ArrowDownToLine, ArrowUpFromLine, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { fmtNum } from "@/lib/format";
import { useEngine } from "@/engine";
import { Meter, Tag } from "@/components/ui/primitives";
import type { Zone } from "@/sim/types";

export function ZoneRow({ zone, showCamera = true }: { zone: Zone; showCamera?: boolean }) {
  const e = useEngine();
  const cam = e.camera(zone.cameraId);
  const offline = cam?.offline;
  return (
    <Link href={`/cameras/${zone.cameraId}`} className="block rounded-md px-2 py-2 transition-colors hover:bg-hover">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="flex items-center gap-1.5 truncate text-sm font-medium">
            {zone.restricted && <ShieldAlert size={13} className="shrink-0 text-crit" aria-label="Restricted zone" />}
            <span className="truncate">{zone.name}</span>
          </span>
          {showCamera && <span className="block truncate text-xs text-muted">{cam?.def.name}</span>}
        </span>
        {offline ? (
          <Tag>{e.mode === "live" ? "Paused" : "No signal"}</Tag>
        ) : zone.kind === "line" ? (
          <span className="flex shrink-0 items-center gap-2.5 text-sm font-semibold">
            <span className="inline-flex items-center gap-1">
              <ArrowDownToLine size={12} className="text-muted" aria-label="In" />
              <span className="tnum">{fmtNum(zone.in)}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <ArrowUpFromLine size={12} className="text-muted" aria-label="Out" />
              <span className="tnum">{fmtNum(zone.out)}</span>
            </span>
          </span>
        ) : (
          <span className="shrink-0 text-sm tnum">
            <span className="font-semibold">{zone.count}</span>
            {zone.capacity ? <span className="text-muted"> / {zone.capacity}</span> : null}
          </span>
        )}
      </div>
      {zone.kind === "area" && zone.capacity && !offline ? <Meter value={zone.count} max={zone.capacity} className="mt-1.5" /> : null}
    </Link>
  );
}

export function ZoneList({ cameraId }: { cameraId?: string }) {
  const e = useEngine();
  const zones = cameraId ? e.zonesFor(cameraId) : e.zones.filter((z) => !e.camera(z.cameraId)?.def.draft);
  return (
    <div className="p-1.5">
      {zones.map((z) => (
        <ZoneRow key={z.id} zone={z} showCamera={!cameraId} />
      ))}
      {zones.length === 0 && <p className="px-2 py-4 text-sm text-muted">No zones yet. Open a camera and draw a line or area to count what matters.</p>}
    </div>
  );
}
