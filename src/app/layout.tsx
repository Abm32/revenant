import type { Metadata } from "next";
import { Cinzel, JetBrains_Mono } from "next/font/google";
import { MotionProvider } from "@/components/MotionProvider";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import "./globals.css";

// One display font and one mono font, loaded through next/font so they are
// self-hosted with no external request and no layout shift (revenant-hardening
// Requirement 14.6). Cinzel is an engraved-capitals serif that reads like
// carved stone — fitting for a graveyard — used for headings and the hero
// title; JetBrains Mono carries all the code, versions, and engraved package
// names. Each is bound to a CSS variable that globals.css maps onto
// --font-display / --font-mono.
const display = Cinzel({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-display-src",
  display: "swap",
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono-src",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Revenant",
  description:
    "Find dead npm dependencies, resurrect them, and prove the risen package behaves like the corpse.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // Dark-only (revenant-hardening Requirement 14.6): the `dark` class stays on
    // <html> and color-scheme is dark in globals.css.
    <html lang="en" className={`dark ${display.variable} ${mono.variable}`}>
      <body className="min-h-screen overflow-x-hidden bg-sky-1 font-mono text-[15px] leading-relaxed text-ink-dim antialiased sm:text-base">
        {/* reducedMotion="user" makes every `motion` component honour the OS
            "reduce motion" setting by jumping straight to its final state, so
            no entrance leaves content hidden (revenant-hardening Requirement
            14.7). The CSS backstop in globals.css covers non-motion animation. */}
        <MotionProvider>
          <SiteHeader />
          {children}
          <SiteFooter />
        </MotionProvider>
      </body>
    </html>
  );
}
