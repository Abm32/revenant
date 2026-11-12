import type { Metadata } from "next";
import "./globals.css";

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
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
