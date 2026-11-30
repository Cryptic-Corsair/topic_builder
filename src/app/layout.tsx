import type { Metadata } from "next";
import { IBM_Plex_Sans, IBM_Plex_Mono, Source_Serif_4 } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";

const plex = IBM_Plex_Sans({
  variable: "--font-plex",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-qmono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

const sourceSerif = Source_Serif_4({
  variable: "--font-source-serif",
  subsets: ["latin"],
  weight: ["400", "600"],
});

export const metadata: Metadata = {
  title: "Quanta — Topical Past-Paper Engine",
  description:
    "Build topical practice papers from Edexcel IAL Physics past papers. Filter by topic, difficulty and question type; export exam-style papers and mark schemes.",
  icons: { icon: "/figures/Q1_f1.png" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${plex.variable} ${plexMono.variable} ${sourceSerif.variable} antialiased`}>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
