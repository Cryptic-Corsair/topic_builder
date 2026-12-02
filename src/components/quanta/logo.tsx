"use client";

/**
 * Site wordmark — text only, no logo tile. The papers themselves carry no
 * branding either: they print the user's institution name (Customize your
 * paper in the sidebar) or nothing at all by default.
 */
export function Wordmark() {
  return (
    <div className="flex items-center select-none">
      <div className="leading-none">
        <div
          className="text-[15px] font-semibold tracking-[0.14em] text-zinc-50 whitespace-nowrap"
          style={{ fontFamily: "var(--font-qmono)" }}
        >
          TOPICAL BUILDER
        </div>
      </div>
    </div>
  );
}
