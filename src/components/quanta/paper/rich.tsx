"use client";

/**
 * rich.tsx — renders the paper's tokenized text runs as HTML.
 *
 * The words (Run[][]) carry **bold** / *italic* markers and ^{sup}/_{sub}
 * script tokens exactly as pdf.ts tokenizes them; here they become inline
 * spans. Script metrics mirror the engine: 0.58em size, sup rises 0.325em,
 * sub drops 0.225em. The browser performs line wrapping at the container
 * width — no width measurement needed, which is what makes the paper live.
 */

import type { Run } from "@/lib/paper-text";

const SUP_STYLE: React.CSSProperties = { fontSize: "0.58em", verticalAlign: "0.325em", lineHeight: 1 };
const SUB_STYLE: React.CSSProperties = { fontSize: "0.58em", verticalAlign: "-0.225em", lineHeight: 1 };

function RunSpan({ r }: { r: Run }) {
  if (r.box) {
    // exam checkbox: light-filled square sitting on the baseline (drawBox)
    return (
      <span
        aria-hidden
        style={{
          display: "inline-block",
          width: "8.8pt",
          height: "8.8pt",
          background: "#dbdde0",
          border: "0.8pt solid #241f21",
          margin: "0 2pt 0 2pt",
          verticalAlign: "-0.5pt",
        }}
      />
    );
  }
  const style = r.sup ? SUP_STYLE : r.sub ? SUB_STYLE : undefined;
  const cls = r.b && r.i ? "pr-bi" : r.b ? "pr-b" : r.i ? "pr-i" : undefined;
  return (
    <span className={cls} style={style}>
      {r.text}
    </span>
  );
}

/** render one tokenized text (Run[][] words) as flowing inline content */
export function Runs({ words }: { words: Run[][] }) {
  return (
    <>
      {words.map((word, wi) => (
        <span key={wi}>
          {word.map((r, ri) => (
            <RunSpan key={ri} r={r} />
          ))}
        </span>
      ))}
    </>
  );
}
