"use client";

export function QuantaMark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
      {/* orbital ring */}
      <circle cx="16" cy="16" r="12.5" stroke="url(#qg)" strokeWidth="1.6" />
      {/* inner nucleus */}
      <circle cx="16" cy="16" r="4.6" fill="#2BE3C1" />
      {/* electron */}
      <circle cx="27" cy="10.5" r="2.3" fill="#F2A83B" />
      {/* orbit path */}
      <ellipse cx="16" cy="16" rx="12.5" ry="5.4" stroke="rgba(255,255,255,0.25)" strokeWidth="1" transform="rotate(-24 16 16)" />
      <defs>
        <linearGradient id="qg" x1="4" y1="4" x2="28" y2="28" gradientUnits="userSpaceOnUse">
          <stop stopColor="#2BE3C1" />
          <stop offset="1" stopColor="#2BE3C1" stopOpacity="0.25" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function QuantaWordmark() {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <QuantaMark />
      <div className="leading-none">
        <div
          className="text-[17px] font-semibold tracking-[0.16em] text-q-ink"
          style={{ fontFamily: "var(--font-sora)" }}
        >
          QUANTA
        </div>
        <div className="q-tag text-q-faint mt-1">TOPICAL PAPER ENGINE</div>
      </div>
    </div>
  );
}
