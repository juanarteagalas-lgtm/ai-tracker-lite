"use client";

import { ArrowLeftRight, Bell, UserCheck, Cctv, CornerDownLeft, EyeOff, FileText, LayoutDashboard, Moon, Plus, Search, Settings, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { cn } from "@/lib/format";
import { demoEngine, getEngine, setWorkspace } from "@/engine";

type Item = { id: string; label: string; hint: string; Icon: ComponentType<{ size?: number; className?: string; "aria-hidden"?: boolean }>; run: () => void };

export function CommandPalette({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const items = useMemo<Item[]>(() => {
    const go = (href: string) => () => router.push(href);
    const engine = getEngine();
    const pages: Item[] = [
      { id: "p-home", label: "Command Center", hint: "Page", Icon: LayoutDashboard, run: go("/") },
      { id: "p-reports", label: "Reports", hint: "Page", Icon: FileText, run: go("/reports") },
      { id: "p-people", label: "People", hint: "Lens", Icon: Users, run: go("/people") },
      { id: "p-staff", label: "Staff", hint: "Lens", Icon: UserCheck, run: go("/staff") },
      { id: "p-cams", label: "Cameras", hint: "Page", Icon: Cctv, run: go("/cameras") },
      { id: "p-alerts", label: "Alerts", hint: "Page", Icon: Bell, run: go("/alerts") },
      { id: "p-settings", label: "Settings", hint: "Page", Icon: Settings, run: go("/settings") },
    ];
    const actions: Item[] = [
      { id: "a-add", label: "Add a camera", hint: "Action", Icon: Plus, run: go("/onboarding") },
      { id: "a-privacy", label: engine.settings.privacy ? "Turn privacy mode off" : "Turn privacy mode on", hint: "Action", Icon: EyeOff, run: () => engine.updateSettings({ privacy: !engine.settings.privacy }) },
      {
        id: "a-theme",
        label: "Switch light or dark theme",
        hint: "Action",
        Icon: Moon,
        run: () => {
          const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
          document.documentElement.dataset.theme = next;
          try {
            localStorage.setItem("aitracker.theme", next);
          } catch {}
        },
      },
      { id: "a-site", label: engine.mode === "demo" ? "Switch to my real data" : "Switch to the demo site", hint: "Action", Icon: ArrowLeftRight, run: () => setWorkspace(engine.mode === "demo" ? "live" : "demo") },
      ...(engine.mode === "demo" ? [{ id: "a-crowd", label: "Send a crowd through the door", hint: "Demo", Icon: Users, run: () => demoEngine.sendCrowd() }] : []),
    ];
    const cams: Item[] = engine.visibleCameras.map((c) => ({ id: c.def.id, label: c.def.name, hint: c.def.code, Icon: Cctv, run: go(`/cameras/${c.def.id}`) }));
    return [...pages, ...actions, ...cams];
  }, [router]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle ? items.filter((i) => `${i.label} ${i.hint}`.toLowerCase().includes(needle)) : items;
  }, [q, items]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);
  useEffect(() => setSel(0), [q]);

  const choose = (item?: Item) => {
    if (!item) return;
    item.run();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/60 p-4 pt-[14vh] backdrop-blur-sm" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search and commands"
        className="rise-in w-full max-w-[580px] overflow-hidden rounded-xl border border-line-strong bg-[color-mix(in_oklab,var(--raised)_94%,transparent)] shadow-pop backdrop-blur-xl"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setSel((s) => Math.min(filtered.length - 1, s + 1));
          }
          if (e.key === "ArrowUp") {
            e.preventDefault();
            setSel((s) => Math.max(0, s - 1));
          }
          if (e.key === "Enter") choose(filtered[sel]);
        }}
      >
        <div className="flex items-center gap-2.5 border-b border-line px-4">
          <Search size={15} className="text-muted" aria-hidden />
          <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search pages, cameras and actions" aria-label="Search pages, cameras and actions" className="h-14 w-full bg-transparent text-[15px] text-ink placeholder:text-muted focus:outline-none" />
        </div>
        <ul className="max-h-[360px] overflow-y-auto p-2">
          {filtered.map((item, i) => (
            <li key={item.id}>
              <button type="button" onMouseEnter={() => setSel(i)} onClick={() => choose(item)} className={cn("flex h-10 w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 text-left text-sm transition-colors", i === sel && "bg-[linear-gradient(90deg,var(--accent-soft),var(--hover))]")}>
                <span className={cn("grid h-6 w-6 place-items-center rounded-md border border-line bg-surface", i === sel ? "text-accent" : "text-muted")}>
                  <item.Icon size={13} aria-hidden />
                </span>
                <span className="flex-1 truncate">{item.label}</span>
                <span className="text-xs text-muted">{item.hint}</span>
                {i === sel && <CornerDownLeft size={13} className="text-muted" aria-hidden />}
              </button>
            </li>
          ))}
          {filtered.length === 0 && <li className="px-2 py-6 text-center text-sm text-muted">Nothing matches “{q}”</li>}
        </ul>
      </div>
    </div>
  );
}
