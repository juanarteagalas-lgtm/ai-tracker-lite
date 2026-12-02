"use client";

import { AlertTriangle, CheckCircle2, CircleAlert, Clock3 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/format";
import type { AlertStatus, Severity } from "@/sim/types";

export function Panel({ title, subtitle, actions, icon, children, className, bodyClass }: { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; icon?: ReactNode; children: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={cn("sheen min-w-0 rounded-lg border border-line bg-surface shadow-card", className)}>
      {(title || actions) && (
        <header className="flex min-h-[52px] items-center justify-between gap-3 border-b border-line px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            {icon && <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-line bg-raised text-muted [&_svg]:h-3.5 [&_svg]:w-3.5">{icon}</span>}
            <div className="min-w-0">
              <h2 className="truncate text-[13.5px] font-semibold tracking-[-0.01em] text-ink">{title}</h2>
              {subtitle && <p className="truncate text-xs text-muted">{subtitle}</p>}
            </div>
          </div>
          {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
        </header>
      )}
      <div className={bodyClass}>{children}</div>
    </section>
  );
}

const BUTTON_BASE = "inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 text-[13px] font-medium whitespace-nowrap transition-[background-color,color,filter,box-shadow,border-color] duration-150 active:translate-y-px disabled:pointer-events-none disabled:opacity-50 [&_svg]:shrink-0";
const BUTTON_VARIANT = {
  primary: "bg-[linear-gradient(180deg,color-mix(in_oklab,var(--accent)_100%,white_12%),var(--accent))] font-semibold text-accent-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.3),0_0_0_1px_color-mix(in_oklab,var(--accent)_70%,black),0_2px_8px_-2px_color-mix(in_oklab,var(--accent)_50%,transparent)] hover:brightness-110",
  secondary: "border border-line-strong bg-[linear-gradient(180deg,var(--raised),var(--surface))] text-ink shadow-[inset_0_1px_0_var(--hairline),0_1px_2px_rgb(0_0_0/0.2)] hover:border-[color-mix(in_oklab,var(--line-strong)_60%,var(--muted))] hover:bg-hover",
  ghost: "text-muted hover:bg-hover hover:text-ink",
  danger: "border border-line-strong bg-surface text-crit shadow-card hover:border-[color-mix(in_oklab,var(--crit)_40%,transparent)] hover:bg-crit-soft",
};

type Variant = keyof typeof BUTTON_VARIANT;

export function Button({ variant = "secondary", className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button type="button" className={cn(BUTTON_BASE, BUTTON_VARIANT[variant], className)} {...rest} />;
}

export function ButtonLink({ variant = "secondary", className, ...rest }: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link className={cn(BUTTON_BASE, BUTTON_VARIANT[variant], className)} {...rest} />;
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex h-8 items-center gap-0.5 rounded-md border border-line bg-[color-mix(in_oklab,var(--raised)_70%,var(--bg))] p-[3px] shadow-[inset_0_1px_2px_rgb(0_0_0/0.15)]">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn("h-full cursor-pointer rounded-[5px] px-2.5 text-xs font-medium whitespace-nowrap transition-[color,background-color,box-shadow] duration-150", value === o.value ? "bg-[linear-gradient(180deg,var(--hover),var(--raised))] text-ink shadow-[inset_0_1px_0_var(--hairline),0_0_0_1px_var(--line-strong),0_1px_3px_rgb(0_0_0/0.25)]" : "text-muted hover:text-ink")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn("relative h-5 w-9 shrink-0 cursor-pointer rounded-full transition-[background-color,box-shadow] duration-200 disabled:opacity-50", checked ? "bg-accent shadow-[0_0_12px_-2px_color-mix(in_oklab,var(--accent)_60%,transparent)]" : "bg-line-strong shadow-[inset_0_1px_2px_rgb(0_0_0/0.25)]")}
    >
      <span className={cn("absolute top-[2px] left-[2px] h-4 w-4 rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.35)] transition-transform duration-200 ease-[cubic-bezier(0.3,1.4,0.5,1)]", checked && "translate-x-4")} />
    </button>
  );
}

export function Meter({ value, max, warnAt = 0.75, critAt = 1, className }: { value: number; max: number; warnAt?: number; critAt?: number; className?: string }) {
  const pct = Math.min(1, value / Math.max(1, max));
  const tone = pct >= critAt ? "var(--crit)" : pct >= warnAt ? "var(--warn)" : "var(--accent)";
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full", className)} style={{ background: `color-mix(in oklab, ${tone} 16%, var(--raised))` }} role="meter" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={max}>
      <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${pct * 100}%`, background: `linear-gradient(90deg, color-mix(in oklab, ${tone} 55%, transparent), ${tone})`, boxShadow: `0 0 10px -1px color-mix(in oklab, ${tone} 60%, transparent)` }} />
    </div>
  );
}

const SEVERITY = {
  warning: { label: "Warning", Icon: AlertTriangle, cls: "bg-warn-soft text-warn" },
  critical: { label: "Critical", Icon: CircleAlert, cls: "bg-crit-soft text-crit" },
};

export function SeverityBadge({ severity }: { severity: Severity }) {
  const { label, Icon, cls } = SEVERITY[severity];
  return (
    <span className={cn("inline-flex h-5 items-center gap-1 rounded-full px-2 text-2xs font-medium ring-1 ring-inset ring-current/20", cls)}>
      <Icon size={12} aria-hidden /> {label}
    </span>
  );
}

const STATUS = {
  open: { label: "Open", Icon: CircleAlert, cls: "text-crit" },
  acknowledged: { label: "Acknowledged", Icon: Clock3, cls: "text-warn" },
  resolved: { label: "Resolved", Icon: CheckCircle2, cls: "text-ok" },
};

export function StatusText({ status }: { status: AlertStatus }) {
  const { label, Icon, cls } = STATUS[status];
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs font-medium", cls)}>
      <Icon size={13} aria-hidden /> {label}
    </span>
  );
}

export function Tag({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "accent" }) {
  return <span className={cn("inline-flex h-5 items-center rounded-full px-2 text-2xs font-medium whitespace-nowrap ring-1 ring-inset", tone === "accent" ? "bg-accent-soft text-accent ring-[color-mix(in_oklab,var(--accent)_25%,transparent)]" : "bg-raised text-muted ring-line")}>{children}</span>;
}

/** Digits re-animate only when they change, so a live count ticks rather than flashes. */
export function LiveNumber({ value, className }: { value: string; className?: string }) {
  const prev = useRef(value);
  const [seen, setSeen] = useState(value);
  useEffect(() => {
    prev.current = seen;
    setSeen(value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const before = prev.current.padStart(value.length, " ");
  return (
    <span className={cn("whitespace-nowrap", className)} aria-label={value}>
      {value.split("").map((ch, i) => (
        <span key={`${i}:${before[i] === ch ? "same" : ch}`} aria-hidden className={before[i] === ch ? "inline-block" : "digit-in"}>
          {ch === " " ? " " : ch}
        </span>
      ))}
    </span>
  );
}

export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

export function PageHeader({ title, description, actions, eyebrow }: { title: string; description?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <p className="kicker mb-2">{eyebrow}</p>}
        <h1 className="text-[28px] leading-9 font-semibold tracking-[-0.03em] text-ink">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-[13.5px] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-ink">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export const inputClass = "h-9 w-full rounded-md border border-line-strong bg-[color-mix(in_oklab,var(--surface)_60%,var(--bg))] px-3 text-sm text-ink shadow-[inset_0_1px_2px_rgb(0_0_0/0.12)] hover:border-[color-mix(in_oklab,var(--line-strong)_60%,var(--muted))] transition-[border-color,box-shadow] placeholder:text-muted focus:border-accent focus:shadow-[0_0_0_3px_var(--accent-soft)] focus:outline-none";
