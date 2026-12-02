"use client";

import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/primitives";

/** Opens the app on a given site. Writes the choice the app reads at start, so the engines aren't loaded on this page. */
export function OpenApp({ site, children, variant = "secondary", className }: { site: "demo" | "live"; children: React.ReactNode; variant?: "primary" | "secondary" | "ghost"; className?: string }) {
  return (
    <Button
      variant={variant}
      className={className}
      onClick={() => {
        try {
          localStorage.setItem("aitracker.workspace", site);
        } catch {}
        // A full load, so the app picks up the site even if it was opened earlier in this tab.
        window.location.assign(site === "live" ? "/onboarding" : "/");
      }}
    >
      {children} <ArrowRight size={14} aria-hidden />
    </Button>
  );
}
