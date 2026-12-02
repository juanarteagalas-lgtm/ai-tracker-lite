"use client";

import { Plus, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { CameraFeed } from "@/components/camera/CameraFeed";
import { ButtonLink, inputClass, PageHeader, Segmented, Tag } from "@/components/ui/primitives";
import { cn } from "@/lib/format";
import { useEngine } from "@/engine";
import { LiveCamera } from "@/vision/liveCamera";

const scoreWord = (s: number) => (s >= 90 ? "Excellent" : s >= 80 ? "Good" : "Fair");

function StatusPill({ offline, paused }: { offline: boolean; paused: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium", !offline ? "text-ok" : paused ? "text-muted" : "text-crit")}>
      <span className={cn(offline ? "h-1.5 w-1.5 rounded-full bg-current" : "live-dot")} aria-hidden />
      {!offline ? "Live" : paused ? "Paused" : "Offline"}
    </span>
  );
}

export default function CamerasPage() {
  const e = useEngine();
  const [filter, setFilter] = useState<"all" | "online" | "offline">("all");
  const [q, setQ] = useState("");
  const cams = e.visibleCameras.filter((c) => {
    if (filter === "online" && c.offline) return false;
    if (filter === "offline" && !c.offline) return false;
    const needle = q.trim().toLowerCase();
    return !needle || `${c.def.name} ${c.def.code} ${c.def.location}`.toLowerCase().includes(needle);
  });
  return (
    <div>
      <PageHeader
        eyebrow="Manage"
        title="Cameras"
        description={`${e.onlineCount} of ${e.visibleCameras.length} online at ${e.site.name}`}
        actions={
          <ButtonLink href="/onboarding" variant="primary">
            <Plus size={14} aria-hidden /> Add camera
          </ButtonLink>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Segmented
          label="Filter cameras"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All" },
            { value: "online", label: "Online" },
            { value: "offline", label: "Offline" },
          ]}
        />
        <div className="relative w-full sm:w-64">
          <Search size={13} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" aria-hidden />
          <input value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="Search cameras" aria-label="Search cameras" className={cn(inputClass, "pl-8 h-8")} />
        </div>
      </div>
      {cams.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line-strong bg-[color-mix(in_oklab,var(--surface)_50%,transparent)] p-14 text-center">
          <p className="text-sm font-medium">{e.visibleCameras.length === 0 ? "No cameras yet" : "No cameras match"}</p>
          <p className="mt-1 text-sm text-muted">{e.visibleCameras.length === 0 ? "Connect your webcam or load a video to start counting." : "Try a different filter, or add a new camera."}</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {cams.map((c) => (
            <Link key={c.def.id} href={`/cameras/${c.def.id}`} className="group sheen block overflow-hidden rounded-lg border border-line bg-surface shadow-card transition-[border-color,transform,box-shadow] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:-translate-y-1 hover:border-[color-mix(in_oklab,var(--accent)_35%,var(--line-strong))] hover:shadow-lift">
              <div className="relative overflow-hidden">
                <div className="transition-transform duration-500 ease-out group-hover:scale-[1.03]">
                  <CameraFeed cameraId={c.def.id} compact labels={false} />
                </div>
                <span className="pointer-events-none absolute top-2.5 left-2.5 rounded-md bg-black/55 px-1.5 py-0.5 font-mono text-[10.5px] text-[#d6dae1] ring-1 ring-white/10 backdrop-blur-md">{c.def.code}</span>
              </div>
              <div className="border-t border-line p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-sm font-semibold">{c.def.name}</span>
                  <StatusPill offline={c.offline} paused={c instanceof LiveCamera && c.state === "idle"} />
                </div>
                <p className="mt-0.5 truncate text-xs text-muted">
                  <span className="font-mono">{c.def.code}</span> · {c.def.location}
                </p>
                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <span className="flex gap-1">
                    {c.def.lenses.map((l) => (
                      <Tag key={l} tone="accent">
                        <span className="capitalize">{l}</span>
                      </Tag>
                    ))}
                  </span>
                  {c.def.score > 0 && (
                    <span className="text-xs text-muted">
                      Quality <span className="font-medium text-ink tnum">{c.def.score}</span> {scoreWord(c.def.score)}
                    </span>
                  )}
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
