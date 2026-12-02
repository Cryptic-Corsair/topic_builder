"use client";

/**
 * Paper customisation — institution name + watermark text.
 *
 * Everything typed here flows verbatim into the exported / previewed PDF:
 * the institution name replaces the old wordmark on the paper covers
 * (blank by default — nothing prints until the user types a name) and the
 * watermark is stamped diagonally across every page.
 *
 * Persisted to localStorage so a returning teacher keeps their branding.
 * Rehydration is manual (skipHydration) so SSR markup and the first client
 * render always agree.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";

interface BrandingState {
  orgName: string;
  watermark: string;
  setOrgName: (v: string) => void;
  setWatermark: (v: string) => void;
}

export const useBranding = create<BrandingState>()(
  persist(
    (set) => ({
      orgName: "",
      watermark: "",
      setOrgName: (v) => set({ orgName: v }),
      setWatermark: (v) => set({ watermark: v }),
    }),
    { name: "topical-builder-branding", skipHydration: true },
  ),
);
