"use client";

export function QuantaMark({ size = 24, accent = "#1D3A5F" }: { size?: number; accent?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
      {/* a stylised "Q" — circle with a vector tail */}
      <circle cx="15" cy="14" r="9.5" stroke={accent} strokeWidth="2.4" />
      <path d="M21 20.5L26 27" stroke={accent} strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="15" cy="14" r="2.6" fill="#B42318" />
    </svg>
  );
}

export function QuantaWordmark() {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <QuantaMark />
      <div className="leading-none">
        <div
          className="text-[16px] font-semibold tracking-[0.18em] text-q-ink"
          style={{ fontFamily: "var(--font-qmono)" }}
        >
          QUANTA
        </div>
        <div className="q-label mt-[3px] text-[8px]">Topical paper engine</div>
      </div>
    </div>
  );
}
