import { useId } from "react";

/** The AI Tracker logo: a viewfinder around a tracked point, on a brand-gradient tile. */
export function Mark({ size = 22 }: { size?: number }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <defs>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse">
          <stop stopColor="var(--accent)" />
          <stop offset="1" stopColor="var(--accent-2)" />
        </linearGradient>
        <linearGradient id={`${id}-hl`} x1="12" y1="0" x2="12" y2="12" gradientUnits="userSpaceOnUse">
          <stop stopColor="#fff" stopOpacity="0.35" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="0.5" y="0.5" width="23" height="23" rx="7" fill={`url(#${id}-bg)`} />
      <rect x="0.5" y="0.5" width="23" height="23" rx="7" fill={`url(#${id}-hl)`} />
      <path d="M6.5 9.2V6.5h2.7M14.8 6.5h2.7v2.7M17.5 14.8v2.7h-2.7M9.2 17.5H6.5v-2.7" stroke="#03141a" strokeOpacity="0.85" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="12" cy="12" r="2.3" fill="#03141a" fillOpacity="0.85" />
    </svg>
  );
}
