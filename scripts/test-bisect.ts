/** Bisect: which co-embedded font corrupts full-embed Carlito? */
import { PDFDocument, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { writeFileSync } from "fs";

const readFile = (p: string) => import("fs/promises").then((fs) => fs.readFile(p)).then((b) => new Uint8Array(b));
const L = "/usr/share/fonts/truetype/liberation/";
const D = "/usr/share/fonts/truetype/dejavu/";
const C = "/usr/share/fonts/truetype/english/";

async function build(name: string, extra: boolean) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const car = await doc.embedFont(await readFile(`${C}Carlito-Regular.ttf`), { subset: false });
  const carB = await doc.embedFont(await readFile(`${C}Carlito-Bold.ttf`), { subset: false });
  const page = doc.addPage([500, 700]);
  let y = 650;
  const words = "International questions are selected by topic so that a single paper targets one area".split(" ");
  for (const w of words) {
    page.drawText(w, { x: 36, y, size: 10.6, font: car, color: rgb(0, 0, 0) });
    y -= 14;
  }
  if (extra) {
    // simulate the real doc: Liberation + DejaVu subsets drawn on the same page
    const ser = await doc.embedFont(await readFile(`${L}LiberationSerif-Regular.ttf`), { subset: true });
    const deb = await doc.embedFont(await readFile(`${D}DejaVuSans.ttf`), { subset: true });
    for (const [txt, f] of [["Times words here", ser], ["\u221a \u2248 \u2260 exotic", deb]] as const) {
      page.drawText(txt, { x: 36, y, size: 10, font: f, color: rgb(0, 0, 0) });
      y -= 14;
    }
  }
  const bytes = await doc.save();
  writeFileSync(`/tmp/bisect-${name}.pdf`, bytes);
  console.log(name, "saved");
}

await build("plain", false);
await build("extra", true);
