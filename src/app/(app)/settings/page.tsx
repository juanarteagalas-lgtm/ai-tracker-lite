"use client";

import { RotateCcw, ShieldCheck, Trash2, Palette, Lock, Building2, FlaskConical } from "lucide-react";
import { useState } from "react";
import { Button, Field, inputClass, PageHeader, Panel, Segmented, Toggle } from "@/components/ui/primitives";
import { useTheme } from "@/components/shell/Shell";
import { useEngine } from "@/engine";

function Row({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3.5 first:border-0">
      <div className="min-w-0 flex-1 basis-60">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-muted">{hint}</p>
      </div>
      {children}
    </div>
  );
}

export default function SettingsPage() {
  const e = useEngine();
  const [theme, setTheme] = useTheme();
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader eyebrow="Manage" title="Settings" description={`Preferences for ${e.site.name}`} />
      <Panel icon={<Palette />} title="Appearance">
        <Row title="Theme" hint="Video feeds stay dark in both themes so footage reads the same.">
          <Segmented
            label="Theme"
            value={theme}
            onChange={setTheme}
            options={[
              { value: "dark", label: "Dark" },
              { value: "light", label: "Light" },
            ]}
          />
        </Row>
      </Panel>
      <Panel icon={<Lock />} title="Privacy">
        <div className="flex items-start gap-2 border-b border-line bg-ok-soft px-4 py-3 text-sm">
          <ShieldCheck size={15} className="mt-0.5 shrink-0 text-ok" aria-hidden />
          <p>
            People are counted anonymously. There is no face recognition, and no one is identified.
            {e.mode === "live" && " Video is analyzed in this browser and never leaves this device."}
          </p>
        </div>
        <Row title="Privacy mode" hint={e.mode === "live" ? "Pixelate everyone detected, in feeds and in new clips." : "Show people as plain silhouettes in every feed and clip."}>
          <Toggle checked={e.settings.privacy} onChange={(v) => e.updateSettings({ privacy: v })} label="Privacy mode" />
        </Row>
        {e.mode === "demo" ? (
          <Row title="Keep clips and events for" hint="Older evidence is deleted automatically.">
            <select aria-label="Retention period" value={e.settings.retentionDays} onChange={(ev) => e.updateSettings({ retentionDays: Number(ev.target.value) })} className={`${inputClass} w-28 cursor-pointer`}>
              {[7, 14, 30, 90].map((d) => (
                <option key={d} value={d}>
                  {d} days
                </option>
              ))}
            </select>
          </Row>
        ) : (
          <Row title="Clear my data" hint="Deletes all counts and alerts saved in this browser. Your cameras and zones stay. This can't be undone.">
            {confirming ? (
              <span className="flex gap-2">
                <Button variant="ghost" onClick={() => setConfirming(false)}>
                  Keep it
                </Button>
                <Button
                  variant="danger"
                  onClick={() => {
                    e.clearData();
                    setConfirming(false);
                  }}
                >
                  <Trash2 size={14} aria-hidden /> Delete data
                </Button>
              </span>
            ) : (
              <Button onClick={() => setConfirming(true)}>Clear data</Button>
            )}
          </Row>
        )}
      </Panel>
      <Panel icon={<Building2 />} title="Site" bodyClass="grid gap-4 p-4 sm:grid-cols-2">
        {e.mode === "live" && (
          <Field label="Name">
            <input className={inputClass} value={e.site.name} onChange={(ev) => e.renameSite(ev.target.value)} />
          </Field>
        )}
        <div className="max-w-56">
          <Field label="Capacity" hint={e.mode === "live" ? "Used once you have an entrance line." : "Used for the occupancy meter and capacity alert."}>
            <input className={inputClass} type="number" min={1} value={e.settings.capacity} onChange={(ev) => e.updateSettings({ capacity: Math.max(1, Number(ev.target.value) || 1) })} />
          </Field>
        </div>
      </Panel>
      {e.mode === "demo" && (
        <Panel icon={<FlaskConical />} title="Demo">
          <Row title="Reset demo" hint="Restores the default cameras, zones, rules and settings.">
            <Button onClick={() => e.resetDemo()}>
              <RotateCcw size={14} aria-hidden /> Reset
            </Button>
          </Row>
        </Panel>
      )}
    </div>
  );
}
