// BentoGrid — the responsive bento layout container from Magic UI
// (https://magicui.design/r/bento-grid.json), trimmed to the grid container
// only. The upstream marketing `BentoCard` (which required an Icon, href, and
// CTA and pulled in @radix-ui/react-icons and a Button) is not used by
// Revenant: the summary strip (revenant-hardening Requirement 14.4) renders its
// own data-bearing stat cards, so those heavy, unused dependencies were removed
// to honour "add only dependencies actually used".
import { type ComponentPropsWithoutRef, type ReactNode } from "react";

import { cn } from "@/lib/utils";

interface BentoGridProps extends ComponentPropsWithoutRef<"div"> {
  children: ReactNode;
  className?: string;
}

const BentoGrid = ({ children, className, ...props }: BentoGridProps) => {
  return (
    <div
      className={cn("grid w-full auto-rows-[10rem] grid-cols-3 gap-3", className)}
      {...props}
    >
      {children}
    </div>
  );
};

export { BentoGrid };
