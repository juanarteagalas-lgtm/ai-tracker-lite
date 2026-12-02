import { Bell, UserCheck, Cctv, Clock3, FileText, Flame, LockKeyhole, PenLine, ShieldCheck, Users } from "lucide-react";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { OpenApp } from "@/components/marketing/AppLinks";
import { TryLive } from "@/components/marketing/TryLive";
import { Mark } from "@/components/shell/Mark";

export const metadata: Metadata = {
  title: "AI Tracker Lite: live people counts from any camera",
  description: "Connect the cameras you already have and get live people counts, queue times, heatmaps and reports. Anonymous by design.",
};

const LENSES = [
  { Icon: Users, name: "People", text: "Entries and exits, people inside now, busy hours, time spent, queues and heatmaps. Anonymous: no faces, no identities.", tag: null },
  { Icon: UserCheck, name: "Staff", text: "Tell staff from customers by uniform. See customers per staff member through the day, and get told when a queue is left waiting.", tag: null },
];

const STEPS = [
  { Icon: Cctv, title: "Connect a camera", text: "A webcam, a phone, or the Wi‑Fi and wired security cameras you already own." },
  { Icon: PenLine, title: "Draw a line or an area", text: "Over a doorway to count who comes in, or over a checkout to time the queue." },
  { Icon: Bell, title: "Get numbers and alerts", text: "Live counts, alerts with a short clip as evidence, and reports you can send on." },
];

const FEATURES = [
  { Icon: Clock3, title: "Queue length and wait times", text: "How many are in line, how long they've waited, and how long someone joining now can expect to wait." },
  { Icon: Flame, title: "Heatmaps", text: "Shade any camera by where people spend their time, to see which spots draw a crowd and which are ignored." },
  { Icon: FileText, title: "Daily and weekly reports", text: "Busiest hours, total visitors and the change from last week, as a PDF or a spreadsheet." },
  { Icon: Bell, title: "Alerts with evidence", text: "Over capacity, someone in a restricted area, a camera offline. Each alert keeps the clip that triggered it." },
];

function Section({ id, eyebrow, title, children, className }: { id?: string; eyebrow: string; title: string; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={className}>
      <p className="text-xs font-semibold tracking-[0.1em] text-accent uppercase">{eyebrow}</p>
      <h2 className="mt-3 max-w-2xl text-3xl font-semibold tracking-[-0.035em] text-balance sm:text-4xl">{title}</h2>
      <div className="mt-6">{children}</div>
    </section>
  );
}

export default function WelcomePage() {
  return (
    <div className="min-h-dvh text-ink">
      <header className="sticky top-0 z-20 border-b border-line bg-[color-mix(in_srgb,var(--bg)_70%,transparent)] backdrop-blur-xl backdrop-saturate-150">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 sm:px-6">
          <Mark size={24} />
          <span className="text-[15px] font-semibold tracking-[-0.015em]">AI Tracker Lite</span>
          <nav className="ml-auto flex items-center gap-1 sm:gap-2" aria-label="Page">
            <a href="#try" className="hidden rounded-md px-2.5 py-1.5 text-sm text-muted hover:text-ink sm:inline">
              Try it
            </a>
            <a href="#privacy" className="hidden rounded-md px-2.5 py-1.5 text-sm text-muted hover:text-ink sm:inline">
              Privacy
            </a>
            <OpenApp site="demo" variant="primary">
              Open the app
            </OpenApp>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 sm:px-6">
        <section className="grid gap-10 py-14 sm:py-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:items-center">
          <div>
            <p className="inline-flex items-center gap-1.5 rounded-full border border-line bg-[color-mix(in_oklab,var(--surface)_70%,transparent)] px-3 py-1 text-xs text-muted shadow-[inset_0_1px_0_var(--hairline)] backdrop-blur">
              <ShieldCheck size={13} className="text-ok" aria-hidden /> Anonymous by design
            </p>
            <h1 className="mt-5 text-[44px] leading-[1.02] font-semibold tracking-[-0.045em] text-balance sm:text-[60px]">
              Turn any camera into <span className="text-brand">live numbers.</span>
            </h1>
            <p className="mt-4 max-w-lg text-lg text-muted text-pretty">Count the people coming in, time the queue, see where people spend time, and get alerts the moment something needs you. Use the cameras you already have.</p>
            <div className="mt-7 flex flex-wrap gap-2">
              <a href="#try" className="inline-flex h-10 items-center gap-2 rounded-md bg-[linear-gradient(180deg,color-mix(in_oklab,var(--accent)_100%,white_12%),var(--accent))] px-5 text-sm font-semibold text-accent-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.3),0_0_0_1px_color-mix(in_oklab,var(--accent)_70%,black),0_8px_24px_-8px_var(--accent)] transition hover:brightness-110">
                Try it with your camera
              </a>
              <OpenApp site="demo">Explore a demo store</OpenApp>
            </div>
            <p className="mt-3 text-xs text-muted">No sign-up. The demo store is simulated and says so on screen.</p>
          </div>
          <div id="try" className="scroll-mt-20">
            <TryLive />
          </div>
        </section>

        <Section eyebrow="Lenses" title="One platform, a lens for each job" className="py-12">
          <div className="grid gap-3 md:grid-cols-2">
            {LENSES.map(({ Icon, name, text, tag }) => (
              <div key={name} className="sheen rounded-xl border border-line bg-surface p-5 shadow-card transition-[transform,box-shadow,border-color] duration-300 hover:-translate-y-1 hover:border-line-strong hover:shadow-lift">
                <div className="flex items-center gap-2">
                  <span className="grid h-9 w-9 place-items-center rounded-lg bg-accent-soft text-accent">
                    <Icon size={18} aria-hidden />
                  </span>
                  <h3 className="font-semibold">{name}</h3>
                  {tag && <span className="ml-auto rounded-full border border-line px-2 py-0.5 text-2xs text-muted">{tag}</span>}
                </div>
                <p className="mt-3 text-sm text-muted">{text}</p>
              </div>
            ))}
          </div>
        </Section>

        <Section eyebrow="How it works" title="Live in about three minutes" className="py-12">
          <ol className="grid gap-3 md:grid-cols-3">
            {STEPS.map(({ Icon, title, text }, i) => (
              <li key={title} className="sheen rounded-xl border border-line bg-surface p-5 shadow-card transition-[transform,box-shadow,border-color] duration-300 hover:-translate-y-1 hover:border-line-strong hover:shadow-lift">
                <div className="flex items-center gap-2 text-muted">
                  <span className="font-mono text-xs tnum">0{i + 1}</span>
                  <Icon size={16} aria-hidden />
                </div>
                <h3 className="mt-3 font-semibold">{title}</h3>
                <p className="mt-1 text-sm text-muted">{text}</p>
              </li>
            ))}
          </ol>
          <p className="mt-4 text-sm text-muted">Works with most cameras that support RTSP or ONVIF, including TP-Link Tapo, Reolink, Hikvision, Dahua, Amcrest, Lorex, Axis and UniFi Protect.</p>
        </Section>

        <Section eyebrow="What you get" title="Answers, not footage to scrub through" className="py-12">
          <div className="grid gap-3 sm:grid-cols-2">
            {FEATURES.map(({ Icon, title, text }) => (
              <div key={title} className="flex gap-4 rounded-xl border border-line bg-surface p-5 shadow-card">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
                  <Icon size={18} aria-hidden />
                </span>
                <div>
                  <h3 className="font-semibold">{title}</h3>
                  <p className="mt-1 text-sm text-muted">{text}</p>
                </div>
              </div>
            ))}
          </div>
        </Section>

        <Section id="privacy" eyebrow="Privacy" title="Counts people without knowing who they are" className="scroll-mt-20 py-12">
          <div className="grid gap-3 md:grid-cols-3">
            {[
              { Icon: ShieldCheck, title: "No face recognition", text: "The People lens never recognizes or identifies anyone. It sees a person, not who they are." },
              { Icon: LockKeyhole, title: "Video stays on-site", text: "Detection runs on your own device. Camera logins stay on your own computer and never reach the browser." },
              { Icon: Clock3, title: "Short retention", text: "Old evidence deletes itself. Privacy mode blurs everyone in every feed and clip." },
            ].map(({ Icon, title, text }) => (
              <div key={title} className="sheen rounded-xl border border-line bg-surface p-5 shadow-card transition-[transform,box-shadow,border-color] duration-300 hover:-translate-y-1 hover:border-line-strong hover:shadow-lift">
                <Icon size={18} className="text-ok" aria-hidden />
                <h3 className="mt-3 font-semibold">{title}</h3>
                <p className="mt-1 text-sm text-muted">{text}</p>
              </div>
            ))}
          </div>
        </Section>

        <section className="my-14 rounded-2xl border border-line bg-surface p-8 text-center shadow-card sm:p-12">
          <h2 className="text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">See it on your own space</h2>
          <p className="mx-auto mt-2 max-w-md text-muted">Point a webcam at a doorway and watch the numbers come in, or look around the demo store first.</p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <OpenApp site="live" variant="primary">
              Connect a camera
            </OpenApp>
            <OpenApp site="demo">Explore the demo store</OpenApp>
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-6 text-xs text-muted sm:px-6">
          <Mark size={18} /> AI Tracker Lite
          <span className="ml-auto">Anonymous people counting and alerts for any camera.</span>
        </div>
      </footer>
    </div>
  );
}
