import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
  /* Serverless deployment (Vercel): the export engine reads bundled assets at
   * runtime — embedded fonts, the seeded SQLite database and the cropped
   * question figures. File tracing must carry them into the function bundle. */
  outputFileTracingIncludes: {
    "/api/export": ["./assets/fonts/**", "./db/**", "./public/figures/**"],
    "/api/questions": ["./db/**"],
    "/api": ["./db/**"],
  },
};

export default nextConfig;
