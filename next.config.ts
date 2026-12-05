import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
  /* Serverless deployment (Vercel): the export engine reads bundled assets at
   * runtime — the embedded fonts and the seeded SQLite database. File tracing
   * must carry those into the function bundle.
   *
   * The question FIGURES are deliberately NOT traced: they ship as static
   * assets under public/figures and the export engine fetches their bytes
   * over HTTP from the deployment origin (see readFigureBytes in pdf.ts).
   * That keeps the function bundle CONSTANT in size while the bank grows to
   * thousands of questions — tracing 16MB today would become 300MB+ at full
   * scale and blow Vercel's 250MB function limit. The db + fonts stay
   * bundled (tens of MB ceiling — the payload column is the only grower,
   * ~3.3KB/question). Locally (dev, standalone, gates) the disk path serves
   * figures with zero HTTP cost. */
  outputFileTracingIncludes: {
    "/api/export": ["./assets/fonts/**", "./db/**"],
    "/api/questions": ["./db/**"],
    "/api/papers": ["./db/**"],
    "/api": ["./db/**"],
  },
};

export default nextConfig;
