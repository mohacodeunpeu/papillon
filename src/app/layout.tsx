import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/instrument-sans";
import type { Metadata, Viewport } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Stage } from "@/components/stage/stage";
import "./globals.css";

export const metadata: Metadata = {
  title: "PAPILLON: from intention to execution",
  description:
    "Say what is weighing on you. PAPILLON picks one action, prepares it, and finishes it once you approve.",
};

export const viewport: Viewport = { themeColor: "#070a14", colorScheme: "dark" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Stage />
        <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
          <Link href="/" className="font-display text-lg font-bold tracking-[0.14em]">
            PAPILLON
          </Link>
          <Link href="/done" className="rounded-full px-3 py-2 text-mist hover:text-ink">
            Finished
          </Link>
        </header>
        {children}
      </body>
    </html>
  );
}
