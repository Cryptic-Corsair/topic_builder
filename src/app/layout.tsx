import type { Metadata } from "next";
import { IBM_Plex_Sans, IBM_Plex_Mono, Source_Serif_4, Poppins, Limelight } from "next/font/google";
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

/* Poppins — the Gradbound theme's face: soft, rounded, study-app friendly */
const poppins = Poppins({
  variable: "--font-poppins",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

/* Limelight — gradbound's art-deco display face; brands the wordmark in the
 * Gradbound theme only, so the navbar keeps its monospace identity elsewhere */
const limelight = Limelight({
  variable: "--font-limelight",
  subsets: ["latin"],
  weight: "400",
});

export const metadata: Metadata = {
  title: "Topical Builder — Edexcel topical paper builder",
  description:
    "Build topical practice papers from Edexcel past-paper question banks. Filter by topic, difficulty and question type; export exam-style papers and mark schemes under your own institution name.",
  icons: { icon: "/icon.svg" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${plex.variable} ${plexMono.variable} ${sourceSerif.variable} ${poppins.variable} ${limelight.variable} antialiased`}>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
