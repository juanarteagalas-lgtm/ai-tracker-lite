"use client";

import type { ReactNode } from "react";
import { EngineGate, Shell, ShellSkeleton } from "@/components/shell/Shell";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <EngineGate fallback={<ShellSkeleton />}>
      <Shell>{children}</Shell>
    </EngineGate>
  );
}
