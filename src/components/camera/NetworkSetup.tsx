"use client";

import { AlertTriangle, Check, CheckCircle2, Copy, Loader2, ShieldCheck, Terminal } from "lucide-react";
import { useEffect, useState } from "react";
import { Field, inputClass, Segmented } from "@/components/ui/primitives";
import { cn } from "@/lib/format";
import { BRANDS, bridgeStatus, type BridgeStatus, type NetworkForm } from "@/vision/bridge";

/** Checks for the camera bridge every few seconds, so starting it shows up here right away. */
export function useBridgeStatus(active: boolean) {
  const [status, setStatus] = useState<BridgeStatus | null>(null);
  useEffect(() => {
    if (!active) return;
    let alive = true;
    const ctrl = new AbortController();
    const check = async () => {
      const s = await bridgeStatus(ctrl.signal);
      if (alive) setStatus(s);
    };
    void check();
    const id = setInterval(check, 2500);
    return () => {
      alive = false;
      ctrl.abort();
      clearInterval(id);
    };
  }, [active]);
  return status;
}

function Command({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-2 flex items-center gap-2 rounded-md border border-line bg-bg py-1 pr-1 pl-3">
      <code className="min-w-0 flex-1 truncate font-mono text-xs text-ink">{text}</code>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(text).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          });
        }}
        className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-[4px] px-2 text-xs text-muted hover:bg-hover hover:text-ink"
        aria-label={`Copy ${text}`}
      >
        {copied ? <Check size={13} className="text-ok" aria-hidden /> : <Copy size={13} aria-hidden />}
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

function BridgeCheck({ status }: { status: BridgeStatus | null }) {
  if (!status) {
    return (
      <p className="inline-flex items-center gap-2 text-sm text-muted" role="status">
        <Loader2 size={14} className="animate-spin" aria-hidden /> Looking for the camera bridge on this computer…
      </p>
    );
  }
  if (status.ok && status.ffmpeg) {
    return (
      <p className="inline-flex items-center gap-2 text-sm" role="status">
        <CheckCircle2 size={15} className="text-ok" aria-hidden /> Camera bridge is running on this computer
        <span className="text-xs text-muted">FFmpeg {status.ffmpeg}</span>
      </p>
    );
  }
  return (
    <div className="rounded-lg border border-line bg-surface p-4" role="status">
      <p className="flex items-center gap-2 text-sm font-medium">
        <Terminal size={15} className="text-accent" aria-hidden />
        {status.ok ? "The bridge is running, but FFmpeg isn't installed" : "Start the camera bridge"}
      </p>
      {status.ok ? (
        <>
          <p className="mt-1 text-sm text-muted">FFmpeg is what reads the camera's video. Install it in Terminal. The bridge finds it without a restart.</p>
          <Command text="brew install ffmpeg" />
        </>
      ) : (
        <>
          <p className="mt-1 text-sm text-muted">Browsers can't open a network camera's stream themselves, so a small program on this computer does it. Open Terminal in the project&apos;s web folder and run:</p>
          <Command text="npm run bridge" />
          <p className="mt-2 text-xs text-muted">
            It needs FFmpeg. If you don&apos;t have it yet, run <code className="font-mono">brew install ffmpeg</code> first. Leave the Terminal window open, and this page will notice it&apos;s running.
          </p>
        </>
      )}
    </div>
  );
}

/** Asks for what people actually know about their camera (brand, IP, login) and builds the address. */
export function NetworkSetup({ form, onChange, status, error, connecting }: { form: NetworkForm; onChange: (f: NetworkForm) => void; status: BridgeStatus | null; error: { message: string; detail?: string } | null; connecting: boolean }) {
  const brand = BRANDS.find((b) => b.id === form.brand) ?? BRANDS[0];
  const ready = !!(status?.ok && status.ffmpeg);
  const set = (patch: Partial<NetworkForm>) => onChange({ ...form, ...patch });
  return (
    <div className="rise-in mt-5 space-y-4">
      <BridgeCheck status={status} />

      <fieldset disabled={!ready || connecting} className={cn("space-y-3 transition-opacity", !ready && "opacity-50")}>
        <legend className="sr-only">Camera details</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Brand">
            <select className={cn(inputClass, "cursor-pointer")} value={form.brand} onChange={(ev) => set({ brand: ev.target.value })}>
              {BRANDS.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
          </Field>
          {brand.id === "other" ? (
            <div className="sm:col-span-2">
              <Field label="Stream address" hint="For example rtsp://user:password@192.168.1.20:554/stream1">
                <input className={cn(inputClass, "font-mono text-xs")} value={form.url} onChange={(ev) => set({ url: ev.target.value })} placeholder="rtsp://" autoComplete="off" spellCheck={false} />
              </Field>
            </div>
          ) : (
            <>
              <Field label="Camera IP address" hint="It's in the camera's app, or your router's list of devices.">
                <input className={inputClass} value={form.address} onChange={(ev) => set({ address: ev.target.value })} placeholder="192.168.1.20" inputMode="decimal" autoComplete="off" spellCheck={false} />
              </Field>
              <Field label="Username">
                <input className={inputClass} value={form.username} onChange={(ev) => set({ username: ev.target.value })} autoComplete="off" spellCheck={false} />
              </Field>
              <Field label="Password">
                <input className={inputClass} type="password" value={form.password} onChange={(ev) => set({ password: ev.target.value })} autoComplete="new-password" />
              </Field>
              <div className="sm:col-span-2">
                <span className="mb-1 block text-xs font-medium text-ink">Picture</span>
                <Segmented
                  label="Picture"
                  value={form.stream}
                  onChange={(stream) => set({ stream })}
                  options={[
                    { value: "main", label: "Full quality" },
                    { value: "sub", label: "Lighter stream" },
                  ]}
                />
                <span className="mt-1 block text-xs text-muted">The lighter stream is easier on an older computer, and still enough to count people.</span>
              </div>
            </>
          )}
        </div>
        <p className="text-xs text-muted">{brand.help}</p>
      </fieldset>

      {connecting && (
        <p className="inline-flex items-center gap-2 text-sm text-muted" role="status">
          <Loader2 size={14} className="animate-spin" aria-hidden /> Checking the camera. This can take up to 15 seconds.
        </p>
      )}
      {error && !connecting && (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-line bg-crit-soft p-3 text-sm">
          <AlertTriangle size={15} className="mt-0.5 shrink-0 text-crit" aria-hidden />
          <span className="min-w-0">
            {error.message}
            {error.detail && <span className="mt-1 block truncate font-mono text-2xs text-muted">{error.detail}</span>}
          </span>
        </div>
      )}

      <p className="inline-flex items-start gap-1.5 text-xs text-muted">
        <ShieldCheck size={13} className="mt-0.5 shrink-0 text-ok" aria-hidden /> The login is kept only by the camera bridge on this computer. It isn&apos;t saved in the browser or sent anywhere else.
      </p>
      <details className="rounded-md border border-line px-3 py-2 text-sm">
        <summary className="cursor-pointer text-xs font-medium">Which cameras work?</summary>
        <p className="mt-2 text-xs text-muted">Most security cameras that support RTSP or ONVIF, wired or Wi‑Fi, as long as they&apos;re on the same network as this computer. Ring, Nest, Blink, Arlo and most Wyze cameras only send video to their own apps, so they can&apos;t be connected. A USB webcam doesn&apos;t need any of this: choose &ldquo;A webcam&rdquo; instead.</p>
      </details>
    </div>
  );
}
