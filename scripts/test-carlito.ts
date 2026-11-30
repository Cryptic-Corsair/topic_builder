/** Minimal Carlito embedding test: subset vs full. */
import { PDFDocument, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { writeFileSync } from "fs";

async function test(subset: boolean, name: string) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const f = await doc.embedFont(await import("fs/promises").then((fs) => fs.readFile("/usr/share/fonts/truetype/english/Carlito-Regular.ttf")).then((b) => new Uint8Array(b)), { subset });
  const page = doc.addPage([400, 200]);
  page.drawText("General Marking Guidance aeioABCDEFGgrlht 0123", { x: 20, y: 150, size: 12, font: f, color: rgb(0, 0, 0) });
  const bytes = await doc.save();
  writeFileSync(`/tmp/carlito-${name}.pdf`, bytes);
  console.log(name, "saved", bytes.length);
}

await test(true, "subset");
await test(false, "full");
