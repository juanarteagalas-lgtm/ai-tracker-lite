"use client";

import { ArrowLeftRight, MousePointer2, Pentagon, Slash, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Button, Field, inputClass, Toggle } from "@/components/ui/primitives";
import { cn, fmtNum } from "@/lib/format";
import { useEngine } from "@/engine";
import { zoneColor } from "@/sim/render";
import { CameraFeed } from "./CameraFeed";
import type { Pt, Zone } from "@/sim/types";

const VB_W = 1600;
const VB_H = 900;
type Tool = "select" | "line" | "area";
type Drag = { kind: "vertex"; zoneId: string; index: number } | { kind: "zone"; zoneId: string; last: Pt; start: Pt[] };

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function ZoneEditor({ cameraId, onZoneAdded }: { cameraId: string; onZoneAdded?: (id: string) => void }) {
  const e = useEngine();
  const svgRef = useRef<SVGSVGElement>(null);
  const [tool, setTool] = useState<Tool>("select");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Pt[]>([]);
  const [cursor, setCursor] = useState<Pt | null>(null);
  const drag = useRef<Drag | null>(null);
  const zones = e.zonesFor(cameraId);
  const selected = zones.find((z) => z.id === selectedId) ?? null;

  const toNorm = (ev: { clientX: number; clientY: number }): Pt => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: clamp01((ev.clientX - r.left) / r.width), y: clamp01((ev.clientY - r.top) / r.height) };
  };

  const commit = useCallback(
    (kind: "line" | "area", points: Pt[]) => {
      const n = zones.filter((z) => z.kind === kind).length + 1;
      const id = e.addZone({ cameraId, kind, points, name: kind === "line" ? `Line ${n}` : `Zone ${n}` });
      setDraft([]);
      setCursor(null);
      setTool("select");
      setSelectedId(id);
      onZoneAdded?.(id);
    },
    [cameraId, e, zones, onZoneAdded],
  );

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "SELECT" || target.tagName === "TEXTAREA") return;
      if (ev.metaKey || ev.ctrlKey) return;
      const k = ev.key.toLowerCase();
      if (k === "v") setTool("select");
      if (k === "l") setTool("line");
      if (k === "a") setTool("area");
      if (ev.key === "Escape") {
        setDraft([]);
        setCursor(null);
        setSelectedId(null);
        setTool("select");
      }
      if (ev.key === "Enter" && tool === "area" && draft.length >= 3) commit("area", draft);
      if ((ev.key === "Delete" || ev.key === "Backspace") && selected && (e.mode === "live" || !selected.primary)) {
        e.removeZone(selected.id);
        setSelectedId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tool, draft, selected, commit, e]);

  const onPointerDown = (ev: ReactPointerEvent<SVGSVGElement>) => {
    const p = toNorm(ev);
    if (tool === "line") {
      if (draft.length === 0) {
        setDraft([p]);
        setCursor(p);
      } else {
        commit("line", [draft[0], p]);
      }
      return;
    }
    if (tool === "area") {
      if (draft.length >= 3 && Math.hypot(p.x - draft[0].x, p.y - draft[0].y) < 0.022) {
        commit("area", draft);
      } else {
        setDraft([...draft, p]);
        setCursor(p);
      }
      return;
    }
    const target = ev.target as Element;
    const vertex = target.getAttribute("data-vertex");
    const zoneId = target.getAttribute("data-zone");
    if (zoneId) {
      setSelectedId(zoneId);
      svgRef.current?.setPointerCapture(ev.pointerId);
      const zone = zones.find((z) => z.id === zoneId)!;
      drag.current = vertex !== null ? { kind: "vertex", zoneId, index: Number(vertex) } : { kind: "zone", zoneId, last: p, start: zone.points };
    } else {
      setSelectedId(null);
    }
  };

  const onPointerMove = (ev: ReactPointerEvent<SVGSVGElement>) => {
    const p = toNorm(ev);
    if (draft.length) setCursor(p);
    const d = drag.current;
    if (!d) return;
    const zone = zones.find((z) => z.id === d.zoneId);
    if (!zone) return;
    if (d.kind === "vertex") {
      e.updateZone(zone.id, { points: zone.points.map((pt, i) => (i === d.index ? p : pt)) });
    } else {
      const dx = p.x - d.last.x;
      const dy = p.y - d.last.y;
      e.updateZone(zone.id, { points: d.start.map((pt) => ({ x: clamp01(pt.x + dx), y: clamp01(pt.y + dy) })) });
    }
  };

  const onPointerUp = (ev: ReactPointerEvent<SVGSVGElement>) => {
    drag.current = null;
    if (svgRef.current?.hasPointerCapture(ev.pointerId)) svgRef.current.releasePointerCapture(ev.pointerId);
  };

  const hint =
    tool === "line"
      ? draft.length === 0
        ? "Click where the line starts."
        : "Click where the line ends."
      : tool === "area"
        ? draft.length < 3
          ? "Click to place each corner of the area."
          : "Click the first corner, or press Enter, to finish."
        : zones.length === 0
          ? "Pick the Line or Area tool, then draw on the live frame."
          : "Drag a zone to move it, or drag a corner to reshape it.";

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_260px]">
      <div className="min-w-0">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <div role="toolbar" aria-label="Zone tools" className="inline-flex items-center gap-0.5 rounded-md border border-line bg-raised p-0.5">
            {(
              [
                ["select", "Select", MousePointer2, "V"],
                ["line", "Line", Slash, "L"],
                ["area", "Area", Pentagon, "A"],
              ] as const
            ).map(([id, label, Icon, key]) => (
              <button
                key={id}
                type="button"
                aria-pressed={tool === id}
                onClick={() => {
                  setTool(id);
                  setDraft([]);
                  setCursor(null);
                }}
                className={cn("inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[4px] px-2 text-xs font-medium", tool === id ? "bg-accent text-accent-ink" : "text-muted hover:text-ink")}
              >
                <Icon size={13} aria-hidden /> {label}
                <kbd className={cn("hidden font-mono text-2xs sm:inline", tool === id ? "opacity-70" : "opacity-60")}>{key}</kbd>
              </button>
            ))}
          </div>
          <p className="text-xs text-muted" aria-live="polite">
            {hint}
          </p>
        </div>
        <div className="relative overflow-hidden rounded-md ring-1 ring-line">
          <CameraFeed cameraId={cameraId} zones={false} labels={false} />
          <svg
            ref={svgRef}
            viewBox={`0 0 ${VB_W} ${VB_H}`}
            className={cn("absolute inset-0 h-full w-full touch-none select-none", tool === "select" ? "cursor-default" : "cursor-crosshair")}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerLeave={() => !drag.current && setCursor(null)}
            role="application"
            aria-label="Zone drawing canvas. Press L for a line or A for an area."
          >
            {zones.map((z) => (
              <ZoneShape key={z.id} zone={z} selected={z.id === selectedId} interactive={tool === "select"} />
            ))}
            {draft.length > 0 && (
              <g pointerEvents="none">
                <polyline points={[...draft, ...(cursor ? [cursor] : [])].map((p) => `${p.x * VB_W},${p.y * VB_H}`).join(" ")} fill={tool === "area" ? "rgb(34 211 238 / 0.12)" : "none"} stroke="#22d3ee" strokeWidth={3} />
                {draft.map((p, i) => (
                  <circle key={i} cx={p.x * VB_W} cy={p.y * VB_H} r={i === 0 && tool === "area" && draft.length >= 3 ? 13 : 8} fill="#22d3ee" stroke="#04181c" strokeWidth={2} />
                ))}
              </g>
            )}
          </svg>
        </div>
      </div>
      <aside className="min-w-0 rounded-md border border-line bg-raised p-3">
        {selected ? (
          <Inspector key={selected.id} zone={selected} onDelete={() => { e.removeZone(selected.id); setSelectedId(null); }} /> // prettier-ignore
        ) : (
          <div>
            <p className="text-sm font-medium">Zones on this camera</p>
            <ul className="mt-2 space-y-1">
              {zones.map((z) => (
                <li key={z.id}>
                  <button type="button" onClick={() => setSelectedId(z.id)} className="flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 text-left text-sm hover:bg-hover">
                    <span className="truncate">{z.name}</span>
                    <span className="shrink-0 text-xs text-muted tnum">{z.kind === "line" ? `${fmtNum(z.in + z.out)} crossed` : `${z.count} now`}</span>
                  </button>
                </li>
              ))}
              {zones.length === 0 && <li className="px-2 py-3 text-sm text-muted">No zones yet. Draw one to start counting.</li>}
            </ul>
          </div>
        )}
      </aside>
    </div>
  );
}

function ZoneShape({ zone, selected, interactive }: { zone: Zone; selected: boolean; interactive: boolean }) {
  const color = zoneColor(zone);
  const pts = zone.points.map((p) => `${p.x * VB_W},${p.y * VB_H}`).join(" ");
  const label = zone.kind === "line" ? `${zone.name}  IN ${fmtNum(zone.in)}  OUT ${fmtNum(zone.out)}` : `${zone.name}  ${zone.count}${zone.capacity ? `/${zone.capacity}` : ""}`;
  const top = zone.points.reduce((a, b) => (b.y < a.y ? b : a), zone.points[0]);
  const lx = Math.min(top.x * VB_W, VB_W - label.length * 14 - 30);
  const ly = Math.max(40, top.y * VB_H - 16);
  const pe = interactive ? "auto" : "none";
  let arrow: string | null = null;
  if (zone.kind === "line") {
    const [a, b] = zone.points;
    const ax = a.x * VB_W;
    const ay = a.y * VB_H;
    const bx = b.x * VB_W;
    const by = b.y * VB_H;
    const sign = zone.flip ? -1 : 1;
    const len = Math.hypot(bx - ax, by - ay) || 1;
    const nx = (-(by - ay) / len) * sign;
    const ny = ((bx - ax) / len) * sign;
    const mx = (ax + bx) / 2;
    const my = (ay + by) / 2;
    const tx = mx + nx * 34;
    const ty = my + ny * 34;
    arrow = `M${mx} ${my}L${tx} ${ty}M${tx - nx * 11 - ny * 11} ${ty - ny * 11 + nx * 11}L${tx} ${ty}L${tx - nx * 11 + ny * 11} ${ty - ny * 11 - nx * 11}`;
  }
  return (
    <g>
      {zone.kind === "area" ? (
        <polygon data-zone={zone.id} points={pts} fill={color} fillOpacity={selected ? 0.16 : 0.08} stroke={color} strokeWidth={selected ? 4 : 2.5} pointerEvents={pe} className={interactive ? "cursor-move" : undefined} />
      ) : (
        <>
          <polyline data-zone={zone.id} points={pts} fill="none" stroke="transparent" strokeWidth={36} pointerEvents={pe} className={interactive ? "cursor-move" : undefined} />
          <polyline points={pts} fill="none" stroke={color} strokeWidth={selected ? 5 : 3.5} pointerEvents="none" />
          {arrow && <path d={arrow} fill="none" stroke={color} strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" pointerEvents="none" />}
        </>
      )}
      <g pointerEvents="none">
        <rect x={lx} y={ly - 26} width={label.length * 13.4 + 20} height={36} rx={5} fill="rgb(8 10 12 / 0.82)" />
        <text x={lx + 10} y={ly - 2} fontSize={23} fontFamily="var(--font-geist-mono), monospace" fill="#e8eaed">
          {label}
        </text>
      </g>
      {selected &&
        zone.points.map((p, i) => (
          <g key={i}>
            <circle cx={p.x * VB_W} cy={p.y * VB_H} r={9} fill="#fff" stroke={color} strokeWidth={3} pointerEvents="none" />
            <circle data-zone={zone.id} data-vertex={i} cx={p.x * VB_W} cy={p.y * VB_H} r={28} fill="transparent" pointerEvents={pe} className="cursor-grab" />
          </g>
        ))}
    </g>
  );
}

function Inspector({ zone, onDelete }: { zone: Zone; onDelete: () => void }) {
  const e = useEngine();
  return (
    <div className="space-y-3">
      <Field label="Name">
        <input className={inputClass} value={zone.name} onChange={(ev) => e.updateZone(zone.id, { name: ev.target.value })} />
      </Field>
      {zone.kind === "line" ? (
        <>
          <dl className="grid grid-cols-2 gap-2">
            <div className="rounded-md bg-surface p-2">
              <dt className="text-xs text-muted">In</dt>
              <dd className="text-lg font-semibold tnum">{fmtNum(zone.in)}</dd>
            </div>
            <div className="rounded-md bg-surface p-2">
              <dt className="text-xs text-muted">Out</dt>
              <dd className="text-lg font-semibold tnum">{fmtNum(zone.out)}</dd>
            </div>
          </dl>
          <Button className="w-full" onClick={() => e.updateZone(zone.id, { flip: !zone.flip })}>
            <ArrowLeftRight size={14} aria-hidden /> Flip in and out
          </Button>
          {e.mode === "demo" && zone.primary && <p className="text-xs text-muted">This line drives the site's entries and occupancy, so it can be moved but not deleted.</p>}
          {e.mode === "live" && (
            <label className="flex items-center justify-between gap-2 text-sm">
              <span>
                Entrance line
                <span className="block text-xs text-muted">Crossings count as entries and exits for the site</span>
              </span>
              <Toggle checked={!!zone.primary} onChange={(v) => e.setEntranceLine(zone.id, v)} label="Use as the site's entrance line" />
            </label>
          )}
        </>
      ) : (
        <>
          <div className="rounded-md bg-surface p-2">
            <p className="text-xs text-muted">People in zone now</p>
            <p className="text-lg font-semibold tnum">{zone.count}</p>
          </div>
          <Field label="Capacity" hint="Leave empty for no limit.">
            <input
              className={inputClass}
              type="number"
              min={1}
              inputMode="numeric"
              value={zone.capacity ?? ""}
              onChange={(ev) => e.updateZone(zone.id, { capacity: ev.target.value ? Math.max(1, Number(ev.target.value)) : undefined })}
            />
          </Field>
          <label className="flex items-center justify-between gap-2 text-sm">
            <span>
              Restricted
              <span className="block text-xs text-muted">Highlight anyone who enters</span>
            </span>
            <Toggle checked={!!zone.restricted} onChange={(v) => e.updateZone(zone.id, { restricted: v })} label="Restricted zone" />
          </label>
          <label className="flex items-center justify-between gap-2 text-sm">
            <span>
              Queue
              <span className="block text-xs text-muted">Measure queue length and wait times</span>
            </span>
            <Toggle checked={!!zone.queue} onChange={(v) => e.updateZone(zone.id, { queue: v })} label="Queue zone" />
          </label>
        </>
      )}
      {(e.mode === "live" || !zone.primary) && (
        <Button variant="danger" className="w-full" onClick={onDelete}>
          <Trash2 size={14} aria-hidden /> Delete zone
        </Button>
      )}
    </div>
  );
}
