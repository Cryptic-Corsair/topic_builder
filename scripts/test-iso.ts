/** Isolate: single-string draws with Carlito full vs subset. */
import { PDFDocument, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { writeFileSync } from "fs";

const readFile = (p: string) => import("fs/promises").then((fs) => fs.readFile(p)).then((b) => new Uint8Array(b));
const C = "assets/fonts/";

async function draw(name: string, subset: boolean, texts: string[]) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const car = await doc.embedFont(await readFile(`${C}Carlito-Regular-noGSUB.ttf`), { subset });
  const page = doc.addPage([500, 400]);
  let y = 360;
  for (const t of texts) {
    page.drawText(t, { x: 30, y, size: 12, font: car, color: rgb(0, 0, 0) });
    y -= 20;
  }
  writeFileSync(`/tmp/iso-${name}.pdf`, await doc.save());
  console.log(name, "ok");
}

await draw("one-full", false, ["International questions selected"]);
await draw("perword-full", false, ["International", "questions", "selected"]);
await draw("one-sub", true, ["International questions selected"]);
await draw("perword-sub", true, ["International", "questions", "selected"]);
