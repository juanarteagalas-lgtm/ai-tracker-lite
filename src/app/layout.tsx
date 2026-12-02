// © 2026 Enrique Villegas. All rights reserved.
import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist", display: "swap" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });

export const metadata: Metadata = {
  title: "AI Tracker Lite",
  description: "Connect any camera and get live numbers and alerts.",
  authors: [{ name: "Enrique Villegas" }],
  creator: "Enrique Villegas",
  other: { copyright: "© 2026 Enrique Villegas. All rights reserved." },
};

export const viewport: Viewport = {
  themeColor: "#07080b",
};

const themeScript = `try{var t=localStorage.getItem("aitracker.theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" className={`${geist.variable} ${geistMono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
