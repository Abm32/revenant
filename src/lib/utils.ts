// The shadcn `cn` helper: merges conditional class names (clsx) and resolves
// conflicting Tailwind utilities (tailwind-merge). Added for the UI redesign
// (revenant-hardening Requirement 14) so community components installed through
// the shadcn CLI can import it from `@/lib/utils`.
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
