/** Inspect fontkit layout advances for the problem words. */
import fontkit from "@pdf-lib/fontkit";
import { readFileSync } from "fs";

const font = fontkit.open("/usr/share/fonts/truetype/english/Carlito-Regular.ttf");
for (const word of ["International", "questions", "All", "candidates"]) {
  const run = font.layout(word);
  const glyphs = run.glyphs.map((g, i) => ({
    c: g.name ?? String.fromCharCode(g.codePoint ?? 0),
    gid: g.id,
    ax: run.positions[i].xAdvance,
    ay: run.positions[i].yAdvance,
    dx: run.positions[i].xOffset,
  }));
  console.log(word, JSON.stringify(glyphs));
}
