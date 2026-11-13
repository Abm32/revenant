"use client";

// A thin client wrapper so the root layout (a server component) can apply
// motion's global reduced-motion policy. `reducedMotion="user"` makes every
// `motion` component honour the OS "reduce motion" setting by rendering its
// final state with no movement (revenant-hardening Requirement 14.7).
import { MotionConfig } from "motion/react";
import type { ReactNode } from "react";

export function MotionProvider({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
