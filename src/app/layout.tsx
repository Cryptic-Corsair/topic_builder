import type { Metadata } from "next";
import { Sora, IBM_Plex_Sans, JetBrains_Mono, Source_Serif_4 } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";

const sora = Sora({
  variable: "--font-sora",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const plex = IBM_Plex_Sans({
  variable: "--font-plex",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

const jbmono = JetBrains_Mono({
  variable: "--font-jbmono",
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
    <html lang="en" className="dark">
      <body className={`${sora.variable} ${plex.variable} ${jbmono.variable} ${sourceSerif.variable} antialiased`}>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
