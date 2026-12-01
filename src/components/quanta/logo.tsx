"use client";

export function QuantaMark({ size = 24, accent = "#1D3A5F" }: { size?: number; accent?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
      {/* brand tile — matches the mark printed on the exported paper cover */}
      <rect width="32" height="32" rx="8" fill={accent} />
      <circle cx="15.2" cy="14" r="7.3" stroke="#fff" strokeWidth="2.3" />
      <path d="M20.2 19.4L24.4 24.4" stroke="#fff" strokeWidth="2.3" strokeLinecap="round" />
      <circle cx="15.2" cy="14" r="2.05" fill="#E25348" />
    </svg>
  );
}

export function QuantaWordmark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <QuantaMark size={26} />
      <div className="leading-none">
        <div
          className="text-[15.5px] font-semibold tracking-[0.18em] text-q-ink"
          style={{ fontFamily: "var(--font-qmono)" }}
        >
          QUANTA
        </div>
        {!compact && <div className="q-label mt-[3px] text-[8px]">Topical paper engine</div>}
      </div>
    </div>
  );
}
