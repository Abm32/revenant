"use client";

// Ticker — a reduced-motion-aware wrapper over Magic UI's NumberTicker.
//
// The animated count must honour the theme rule and the accessibility rule:
// the final displayed value is always the TRUE datum passed in `value`
// (revenant-hardening Requirement 14.2), and a visitor who prefers reduced
// motion sees that final figure immediately with no movement (Requirement
// 14.7). NumberTicker's spring does not itself read the reduced-motion
// setting, so this wrapper renders a plain, formatted number in that case.
import { useReducedMotion } from "motion/react";
import { NumberTicker } from "@/components/ui/number-ticker";

export interface TickerProps {
  value: number;
  className?: string;
  /** Seconds to wait before the count starts (for staggered choreography). */
  delay?: number;
}

export function Ticker({ value, className, delay }: TickerProps) {
  const reduce = useReducedMotion();
  if (reduce) {
    // Static, fully-visible final value; same tabular formatting as the ticker.
    return (
      <span className={`inline-block tabular-nums tracking-wider ${className ?? ""}`}>
        {Intl.NumberFormat("en-US").format(value)}
      </span>
    );
  }
  return <NumberTicker value={value} delay={delay} className={className} />;
}
