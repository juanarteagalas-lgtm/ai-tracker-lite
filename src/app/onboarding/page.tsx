"use client";

import { AlertTriangle, ArrowLeft, ArrowRight, Camera, Check, CheckCircle2, Clock3, FileVideo, Film, Loader2, Network, ShieldCheck, Smartphone, Slash, Square, Wand2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CameraFeed } from "@/components/camera/CameraFeed";
import { FrameThumb } from "@/components/camera/FrameView";
import { NetworkSetup, useBridgeStatus } from "@/components/camera/NetworkSetup";
import { WebcamPicker } from "@/components/camera/WebcamPicker";
import { ZoneEditor } from "@/components/camera/ZoneEditor";
import { EngineGate, Mark } from "@/components/shell/Shell";
import { Button, Field, inputClass, LiveNumber, Tag } from "@/components/ui/primitives";
import { demoEngine, getWorkspace, liveEngine, setWorkspace, useEngine, type Workspace } from "@/engine";
import { useIsTouchDevice } from "@/lib/device";
import { cn, fmtNum } from "@/lib/format";
import { floorPt, SCENES } from "@/sim/scenes";
import type { Pt, QualityItem, SceneId } from "@/sim/types";
import { buildStreamUrl, emptyNetworkForm, hostOf, saveBridgeCamera, testStream, type NetworkForm } from "@/vision/bridge";
import { LiveCamera } from "@/vision/liveCamera";

type Source = "webcam" | "file" | "network" | "demo";
const STEPS = ["Connect", "Test", "Zone", "Live"];
const DEMO_SCENES: { id: SceneId; label: string; name: string; location: string }[] = [
  { id: "floor", label: "Store aisles", name: "Aisle Camera", location: "Sales floor" },
  { id: "cafe", label: "Café tables", name: "Café Camera", location: "Café" },
  { id: "stockroom", label: "Back room", name: "Back Room Camera", location: "Back of house" },
  { id: "checkout", label: "Checkout lanes", name: "Checkout Camera", location: "Checkout" },
];

function suggestedDemoZone(id: SceneId): Pt[] {
  const g = SCENES[id].g;
  const r: Partial<Record<SceneId, [number, number, number, number]>> = {
    floor: [-1.5, 1.5, 4.5, 14],
    cafe: [-4.7, 4.7, 5.1, 10.3],
    stockroom: [-3.5, 3.5, 5, 12],
    checkout: [-1.5, 1.92, 3.25, 8.85],
  };
  const [x0, x1, z0, z1] = r[id] ?? [-2, 2, 4, 10];
  return [floorPt(g, x0, z1), floorPt(g, x1, z1), floorPt(g, x1, z0), floorPt(g, x0, z0)];
}

function OptionCard({ selected, disabled, onClick, Icon, title, children, badge }: { selected: boolean; disabled?: boolean; onClick: () => void; Icon: typeof Camera; title: string; children: ReactNode; badge?: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      disabled={disabled}
      onClick={onClick}
      className={cn("flex w-full cursor-pointer items-start gap-3 rounded-lg border p-4 text-left shadow-card transition-[border-color,background-color,box-shadow] duration-150 disabled:cursor-not-allowed", selected ? "border-accent bg-accent-soft shadow-[0_0_0_3px_var(--accent-soft)]" : "border-line bg-surface hover:border-line-strong", disabled && "opacity-55 hover:border-line")}
    >
      <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-lg ring-1", selected ? "bg-accent text-accent-ink ring-accent" : "bg-raised text-muted ring-line")}>
        <Icon size={16} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2 text-sm font-semibold">
          {title} {badge && <Tag>{badge}</Tag>}
        </span>
        <span className="mt-0.5 block text-xs text-muted">{children}</span>
      </span>
    </button>
  );
}

function ChecksList({ checks }: { checks: QualityItem[] }) {
  return (
    <ul className="space-y-1.5">
      {checks.map((c) => (
        <li key={c.label} className="flex items-center justify-between gap-3 text-sm">
          <span className="inline-flex items-center gap-2">
            {c.level === "good" ? <CheckCircle2 size={14} className="text-ok" aria-label="Good" /> : <AlertTriangle size={14} className={c.level === "fair" ? "text-warn" : "text-crit"} aria-label={c.level === "fair" ? "Could be better" : "Poor"} />}
            {c.label}
          </span>
          <span className="truncate text-xs text-muted">{c.value}</span>
        </li>
      ))}
    </ul>
  );
}

/** The real thing: the actual picture, with actual detections, as soon as the model has loaded. */
function RealTest({ cam }: { cam: LiveCamera }) {
  useEngine();
  const { status, loaded } = cam.detector;
  const checks = cam.qualityChecks();
  return (
    <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_260px]">
      <div className="overflow-hidden rounded-md ring-1 ring-line">
        <CameraFeed cameraId={cam.def.id} zones={false} osd />
      </div>
      <div className="space-y-3">
        <div className="rounded-md border border-line p-3">
          <p className="flex items-center gap-1.5 text-xs text-muted">
            <span className={cn("live-dot", status === "ready" && !cam.offline ? "text-accent" : "text-muted")} aria-hidden /> People in view
          </p>
          <LiveNumber value={`${cam.peopleInView()}`} className="mt-1 block text-[56px] leading-[60px] font-semibold tracking-[-0.03em]" />
          <p className="text-xs text-muted">
            {cam.offline ? "Waiting for the picture" : status === "ready" ? (cam.def.source === "file" ? "Counting the people in your video." : "Step in and out of view to test it.") : status === "error" ? "Detection couldn't start in this browser." : "Loading the detection model…"}
          </p>
        </div>
        {cam.def.source === "webcam" && <WebcamPicker cam={cam} />}
        <div className="rounded-md border border-line p-3">
          <p className="mb-2 text-sm font-medium">Measured from your source</p>
          {checks.length ? <ChecksList checks={checks} /> : <p className="text-xs text-muted">Waiting for the first frame…</p>}
          {loaded && <p className="mt-2 border-t border-line pt-2 text-xs text-muted">{`${loaded.modelName} on ${loaded.backend}`}</p>}
        </div>
      </div>
      <p className="inline-flex items-start gap-1.5 text-xs text-muted md:col-span-2">
        <ShieldCheck size={13} className="mt-0.5 shrink-0 text-ok" aria-hidden /> {cam.def.source === "network" ? "The video goes from your camera to this computer only. People are detected in your browser, and nothing is uploaded." : "This all happens in your browser. Your video is never uploaded."}
      </p>
    </div>
  );
}

function DemoTest({ cameraId, onReady }: { cameraId: string; onReady: (ok: boolean) => void }) {
  const stages = ["Loading footage", "Decoding the first frame"];
  const [done, setDone] = useState(0);
  useEffect(() => {
    onReady(false);
    const ids = stages.map((_, i) => setTimeout(() => setDone(i + 1), 600 * (i + 1)));
    const end = setTimeout(() => onReady(true), 600 * stages.length);
    return () => {
      ids.forEach(clearTimeout);
      clearTimeout(end);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const complete = done >= stages.length;
  const cam = demoEngine.camera(cameraId);
  return (
    <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_260px]">
      <div className="relative overflow-hidden rounded-md ring-1 ring-line">
        {complete ? (
          <CameraFeed cameraId={cameraId} zones={false} boxes={false} osd />
        ) : (
          <div className="flex aspect-video items-center justify-center bg-black">
            <Loader2 size={22} className="animate-spin text-[#8b93a1]" aria-label="Connecting" />
          </div>
        )}
      </div>
      <div className="rounded-md border border-line p-3">
        <ul className="mb-3 space-y-1.5">
          {stages.map((s, i) => (
            <li key={s} className={cn("flex items-center gap-2 text-sm", i >= done && "text-muted")}>
              {i < done ? <Check size={14} className="text-ok" aria-hidden /> : <Loader2 size={14} className={cn("text-muted", i === done && "animate-spin")} aria-hidden />}
              {s}
            </li>
          ))}
        </ul>
        {complete && cam && (
          <div className="rise-in border-t border-line pt-3">
            <p className="mb-2 text-sm font-medium">
              Quality score <span className="tnum text-accent">{cam.def.score}</span>
            </p>
            <ChecksList checks={cam.def.quality} />
          </div>
        )}
      </div>
    </div>
  );
}

function LiveStep({ cameraId, seconds }: { cameraId: string; seconds: number }) {
  const e = useEngine();
  const z = e.zonesFor(cameraId)[0];
  const value = z ? (z.kind === "line" ? z.in + z.out : z.count) : e.peopleOn(cameraId);
  const label = z ? z.name : "People in view";
  const hint = z?.kind === "line" ? "people crossed so far" : z ? "people in this zone right now" : "people the camera can see right now";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return (
    <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_240px]">
      <div className="overflow-hidden rounded-md ring-1 ring-line">
        <CameraFeed cameraId={cameraId} osd />
      </div>
      <div className="flex flex-col gap-3">
        <div className="rounded-md border border-line p-3">
          <p className="flex items-center gap-1.5 text-xs text-muted">
            <span className="live-dot text-accent" aria-hidden /> {label}
          </p>
          <LiveNumber value={fmtNum(value)} className="mt-1 block text-[56px] leading-[60px] font-semibold tracking-[-0.03em]" />
          <p className="text-xs text-muted">{hint}</p>
        </div>
        <div className="flex items-center gap-2 rounded-md bg-ok-soft p-3 text-sm">
          <Clock3 size={15} className="shrink-0 text-ok" aria-hidden />
          <span>
            Live in{" "}
            <span className="font-semibold tnum">
              {m > 0 ? `${m}m ` : ""}
              {s}s
            </span>
          </span>
        </div>
        {e.mode === "live" && <KeepOpenNote />}
      </div>
    </div>
  );
}

function KeepOpenNote() {
  const phone = useIsTouchDevice();
  return <p className="text-xs text-muted">{phone ? "Keep this page open and the phone plugged in. The screen stays on while it counts, and counting stops if you switch apps or lock the phone." : "Keep this tab open while counting. It slows down in the background, and stops if the tab closes."}</p>;
}

function Flow() {
  const e = useEngine();
  const phone = useIsTouchDevice();
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [source, setSource] = useState<Source>("webcam");
  const [file, setFile] = useState<File | null>(null);
  const [sceneId, setSceneId] = useState<SceneId>("floor");
  const [name, setName] = useState("");
  const [demoReady, setDemoReady] = useState(false);
  const [cameraId, setCameraId] = useState<string | null>(null);
  const [finalSeconds, setFinalSeconds] = useState(0);
  const [netForm, setNetForm] = useState<NetworkForm>(emptyNetworkForm);
  const [netError, setNetError] = useState<{ message: string; detail?: string } | null>(null);
  const [connecting, setConnecting] = useState(false);
  const bridge = useBridgeStatus(step === 0 && source === "network");
  const startedAt = useRef(Date.now());
  const fileRef = useRef<HTMLInputElement>(null);
  const draftRef = useRef<{ site: Workspace; id: string } | null>(null);
  const cameFrom = useRef<Workspace>(getWorkspace());

  const discardDraft = () => {
    const draft = draftRef.current;
    if (!draft) return;
    draftRef.current = null;
    const engine = draft.site === "demo" ? demoEngine : liveEngine;
    if (engine.camera(draft.id)?.def.draft) engine.removeCamera(draft.id);
  };

  useEffect(() => {
    return () => {
      if (draftRef.current) {
        discardDraft();
        setWorkspace(cameFrom.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scene = DEMO_SCENES.find((s) => s.id === sceneId)!;
  const isReal = source !== "demo";
  const placeholder = source === "demo" ? scene.name : source === "webcam" ? (phone ? "My Phone" : "My Webcam") : source === "network" ? "Network Camera" : (file?.name.replace(/\.[^.]+$/, "") ?? "My Video");
  const streamUrl = source === "network" ? buildStreamUrl(netForm) : null;
  const zoneCount = cameraId ? e.zonesFor(cameraId).length : 0;
  const liveCam = cameraId && isReal ? liveEngine.camera(cameraId) : undefined;

  /** Checks the camera answers before anything is saved, so mistakes show up right here. */
  const connectNetwork = async (cameraName: string) => {
    if (!streamUrl || connecting) return;
    setConnecting(true);
    setNetError(null);
    const test = await testStream(streamUrl);
    if (!test.ok) {
      setNetError({ message: test.error, detail: test.detail });
      setConnecting(false);
      return;
    }
    try {
      const saved = await saveBridgeCamera(cameraName, streamUrl);
      setWorkspace("live");
      const cam = liveEngine.addCamera({ name: cameraName, source: "network", bridgeId: saved.id, host: hostOf(streamUrl) });
      draftRef.current = { site: "live", id: cam.def.id };
      setCameraId(cam.def.id);
      cam.startNetwork();
      setStep(1);
    } catch (err) {
      setNetError({ message: err instanceof Error ? err.message : "The camera couldn't be saved in the bridge." });
    }
    setConnecting(false);
  };

  const goToTest = () => {
    const cameraName = name.trim() || placeholder;
    if (source === "network") {
      void connectNetwork(cameraName);
      return;
    }
    if (source === "demo") {
      setWorkspace("demo");
      const id = demoEngine.addCamera({ name: cameraName, location: scene.location, sceneId, draft: true });
      draftRef.current = { site: "demo", id };
      setCameraId(id);
      setDemoReady(false);
    } else {
      setWorkspace("live");
      const cam = liveEngine.addCamera({ name: cameraName, source: source === "file" ? "file" : "webcam" });
      draftRef.current = { site: "live", id: cam.def.id };
      setCameraId(cam.def.id);
      if (source === "webcam") void cam.startWebcam();
      else if (file) void cam.startFile(file);
    }
    setStep(1);
  };

  const backToConnect = () => {
    discardDraft();
    setCameraId(null);
    setWorkspace(cameFrom.current);
    setStep(0);
  };

  const finish = () => {
    if (!cameraId) return;
    if (source === "demo") demoEngine.updateCamera(cameraId, { draft: false });
    else liveEngine.finishCamera(cameraId);
    draftRef.current = null;
    setFinalSeconds(Math.round((Date.now() - startedAt.current) / 1000));
    setStep(3);
  };

  const canContinue =
    step === 0
      ? source === "network"
        ? !!(bridge?.ok && bridge.ffmpeg && streamUrl) && !connecting
        : source !== "file" || !!file
      : step === 1
        ? source === "demo"
          ? demoReady
          : !!liveCam && !liveCam.offline && liveCam.detector.status === "ready"
        : step === 2
          ? isReal || zoneCount > 0
          : true;

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-[color-mix(in_srgb,var(--bg)_80%,transparent)] px-4 backdrop-blur-md lg:px-6">
        <Link href="/" className="flex items-center gap-2" aria-label="AI Tracker Lite home">
          <Mark />
          <span className="hidden text-base font-semibold sm:inline">AI Tracker Lite</span>
        </Link>
        <ol className="mx-auto flex items-center gap-1 sm:gap-2" aria-label="Setup progress">
          {STEPS.map((s, i) => (
            <li key={s} className="flex items-center gap-1 sm:gap-2" aria-current={i === step ? "step" : undefined}>
              <span className={cn("grid h-6 w-6 place-items-center rounded-full text-2xs font-semibold", i < step ? "bg-accent text-accent-ink" : i === step ? "bg-accent-soft text-accent ring-1 ring-accent" : "bg-raised text-muted")}>{i < step ? <Check size={11} aria-hidden /> : i + 1}</span>
              <span className={cn("hidden text-xs md:inline", i === step ? "font-medium text-ink" : "text-muted")}>{s}</span>
              {i < STEPS.length - 1 && <span className="h-px w-3 bg-line-strong sm:w-6" aria-hidden />}
            </li>
          ))}
        </ol>
        <Link href="/" aria-label="Cancel setup" className="grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink">
          <X size={16} aria-hidden />
        </Link>
      </header>

      <main className="mx-auto max-w-[920px] p-4 lg:py-12">
        {step === 0 && (
          <section>
            <h1 className="text-3xl font-semibold tracking-[-0.025em]">Connect a camera</h1>
            <p className="mt-2 text-base text-muted">You&apos;ll have live numbers in under 3 minutes.</p>
            <div role="radiogroup" aria-label="Camera source" className="mt-6 grid gap-3 sm:grid-cols-2">
              {phone ? (
                <OptionCard selected={source === "webcam"} onClick={() => setSource("webcam")} Icon={Smartphone} title="This phone's camera">
                  Uses the back camera. Prop the phone up where it can see the room.
                </OptionCard>
              ) : (
                <OptionCard selected={source === "webcam"} onClick={() => setSource("webcam")} Icon={Camera} title="A webcam">
                  Built in, or plugged in over USB. Count people live, right in your browser.
                </OptionCard>
              )}
              <OptionCard selected={source === "network"} disabled={phone} onClick={() => setSource("network")} Icon={Network} title="Network camera" badge={phone ? "On a computer" : undefined}>
                {phone ? "Set these up on the computer running the camera bridge." : "A Wi‑Fi or wired security camera on your network (RTSP or ONVIF)."}
              </OptionCard>
              <OptionCard selected={source === "file"} onClick={() => setSource("file")} Icon={FileVideo} title="A video you've recorded">
                Run real counting on footage from any camera or phone.
              </OptionCard>
              <OptionCard selected={source === "demo"} onClick={() => setSource("demo")} Icon={Film} title="Demo footage">
                See the full setup on the simulated demo site.
              </OptionCard>
              {!phone && (
                <OptionCard selected={false} disabled onClick={() => {}} Icon={Smartphone} title="Phone as a camera" badge="Coming soon">
                  Scan a code to send your phone&apos;s camera to this computer.
                </OptionCard>
              )}
            </div>

            {source === "file" && (
              <div className="rise-in mt-5">
                <p className="mb-2 text-xs font-medium">Choose your video</p>
                <div className="flex flex-wrap items-center gap-3">
                  <Button onClick={() => fileRef.current?.click()}>
                    <FileVideo size={14} aria-hidden /> {file ? "Choose another" : "Choose a video"}
                  </Button>
                  <span className="min-w-0 truncate text-sm text-muted">{file ? file.name : "MP4 or WebM works best. It stays on this device."}</span>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="video/*"
                    className="hidden"
                    aria-label="Choose a video file"
                    onChange={(ev) => {
                      const chosen = ev.target.files?.[0];
                      if (chosen) setFile(chosen);
                    }}
                  />
                </div>
              </div>
            )}

            {source === "network" && <NetworkSetup form={netForm} onChange={(f) => { setNetForm(f); setNetError(null); }} status={bridge} error={netError} connecting={connecting} />}

            {source === "demo" && (
              <div className="rise-in mt-5">
                <p className="mb-2 text-xs font-medium">Pick the footage</p>
                <div role="radiogroup" aria-label="Demo footage" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {DEMO_SCENES.map((s) => (
                    <button key={s.id} type="button" role="radio" aria-checked={sceneId === s.id} onClick={() => setSceneId(s.id)} className={cn("cursor-pointer overflow-hidden rounded-md text-left ring-1 transition-shadow", sceneId === s.id ? "ring-2 ring-accent" : "ring-line hover:ring-line-strong")}>
                      <span className="block aspect-video bg-black">
                        <FrameThumb frame={{ t: 0, sceneId: s.id, agents: [] }} />
                      </span>
                      <span className="block truncate bg-surface px-2 py-1.5 text-xs font-medium">{s.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-5 max-w-sm">
              <Field label="Camera name" hint="You can change this later.">
                <input className={inputClass} placeholder={placeholder} value={name} onChange={(ev) => setName(ev.target.value)} />
              </Field>
            </div>
          </section>
        )}

        {step === 1 && cameraId && (
          <section>
            <h1 className="text-3xl font-semibold tracking-[-0.025em]">Test the picture</h1>
            <p className="mt-1 mb-5 text-sm text-muted">{isReal ? "This is the real detector, running on your picture right now." : "We check the stream and score how well this camera can count people."}</p>
            {liveCam ? <RealTest cam={liveCam} /> : <DemoTest key={cameraId} cameraId={cameraId} onReady={setDemoReady} />}
          </section>
        )}

        {step === 2 && cameraId && (
          <section>
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div className="min-w-0 flex-1 basis-80">
                <h1 className="text-3xl font-semibold tracking-[-0.025em]">Draw what to count</h1>
                <p className="mt-1 text-sm text-muted">
                  {isReal
                    ? "Draw a line to count people crossing it, or an area to count who's inside. You can skip this and just count everyone in view."
                    : "Draw a line across a doorway to count in and out, or an area to count who's inside it."}
                </p>
              </div>
              {isReal ? (
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => e.addZone({ cameraId, kind: "line", name: "Entrance line", points: [{ x: 0.5, y: 0.06 }, { x: 0.5, y: 0.94 }] })}>
                    <Slash size={14} aria-hidden /> Line down the middle
                  </Button>
                  <Button onClick={() => e.addZone({ cameraId, kind: "area", name: "Whole view", points: [{ x: 0.02, y: 0.03 }, { x: 0.98, y: 0.03 }, { x: 0.98, y: 0.97 }, { x: 0.02, y: 0.97 }] })}>
                    <Square size={13} aria-hidden /> Whole view
                  </Button>
                </div>
              ) : (
                <Button onClick={() => e.addZone({ cameraId, kind: "area", name: "Main area", points: suggestedDemoZone(sceneId) })} disabled={zoneCount > 0}>
                  <Wand2 size={14} aria-hidden /> Use a suggested zone
                </Button>
              )}
            </div>
            <ZoneEditor cameraId={cameraId} />
          </section>
        )}

        {step === 3 && cameraId && (
          <section>
            <h1 className="text-3xl font-semibold tracking-[-0.025em]">You&apos;re live</h1>
            <p className="mt-1 mb-5 text-sm text-muted">{e.camera(cameraId)?.def.name} is counting now, and has been added to your Command Center.</p>
            <LiveStep cameraId={cameraId} seconds={finalSeconds} />
          </section>
        )}

        <div className="mt-6 flex items-center justify-between gap-2 border-t border-line pt-4">
          {step === 0 || step === 3 ? (
            <span />
          ) : (
            <Button variant="ghost" onClick={() => (step === 1 ? backToConnect() : setStep(step - 1))}>
              <ArrowLeft size={14} aria-hidden /> Back
            </Button>
          )}
          {step === 3 ? (
            <div className="flex gap-2">
              <Button onClick={() => router.push(`/cameras/${cameraId}`)}>Open camera</Button>
              <Button variant="primary" onClick={() => router.push("/")}>
                Go to Command Center <ArrowRight size={14} aria-hidden />
              </Button>
            </div>
          ) : (
            <Button variant="primary" disabled={!canContinue} onClick={() => (step === 0 ? goToTest() : step === 2 ? finish() : setStep(step + 1))}>
              {connecting ? <Loader2 size={14} className="animate-spin" aria-hidden /> : null}
              {step === 2 ? "Go live" : connecting ? "Connecting…" : "Continue"} {!connecting && <ArrowRight size={14} aria-hidden />}
            </Button>
          )}
        </div>
      </main>
    </div>
  );
}

export default function OnboardingPage() {
  return (
    <EngineGate fallback={<div className="min-h-dvh" />}>
      <Flow />
    </EngineGate>
  );
}
