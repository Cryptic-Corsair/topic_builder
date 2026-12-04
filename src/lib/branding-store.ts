"use client";

/**
 * Paper customization store — everything a teacher can tailor about the
 * PAPERS this tool prints, from fonts to the accent colour.
 *
 * The settings SHAPE lives in src/lib/paper-settings.ts (shared with the
 * pdf engine so the live paper and the export can never drift); this store
 * is just the persisted client state. Institution name + watermark keep
 * their original fields. Persisted to localStorage so a returning teacher
 * keeps their setup. Rehydration is manual (skipHydration) so SSR markup
 * and the first client render agree.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { DEFAULT_PAPER_SETTINGS, type PaperSettings } from "@/lib/paper-settings";

interface BrandingState extends PaperSettings {
  orgName: string;
  watermark: string;
  setOrgName: (v: string) => void;
  setWatermark: (v: string) => void;
  setSetting: <K extends keyof PaperSettings>(key: K, v: PaperSettings[K]) => void;
  resetPaperSettings: () => void;
}

export const useBranding = create<BrandingState>()(
  persist(
    (set) => ({
      ...DEFAULT_PAPER_SETTINGS,
      orgName: "",
      watermark: "",
      setOrgName: (v) => set({ orgName: v }),
      setWatermark: (v) => set({ watermark: v }),
      setSetting: (key, v) => set({ [key]: v } as Partial<BrandingState>),
      resetPaperSettings: () => set({ ...DEFAULT_PAPER_SETTINGS }),
    }),
    { name: "topical-builder-branding", skipHydration: true },
  ),
);

export { DEFAULT_PAPER_SETTINGS };
export type { PaperSettings, PaperFontFace, CoverStyle, PaperAccent } from "@/lib/paper-settings";
export { PAPER_ACCENTS } from "@/lib/paper-settings";
