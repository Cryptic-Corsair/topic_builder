/** Replicate msFlow drawing pattern: many drawText calls with same embedded font. */
import { PDFDocument, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { writeFileSync } from "fs";

const doc = await PDFDocument.create();
doc.registerFontkit(fontkit);
const readFile = (p: string) => import("fs/promises").then((fs) => fs.readFile(p)).then((b) => new Uint8Array(b));
const car = await doc.embedFont(await readFile("/usr/share/fonts/truetype/english/Carlito-Regular.ttf"), { subset: false });
const carB = await doc.embedFont(await readFile("/usr/share/fonts/truetype/english/Carlito-Bold.ttf"), { subset: false });
const page = doc.addPage([500, 700]);

const words = "All candidates must receive the same treatment as they mark the last one".split(" ");
let y = 650;
for (const w of words) {
  page.drawText(w, { x: 36, y, size: 10.6, font: car, color: rgb(0, 0, 0) });
  y -= 14;
}
page.drawText("General Marking Guidance", { x: 36, y: y - 20, size: 11.5, font: carB, color: rgb(0, 0, 0) });
const bytes = await doc.save();
writeFileSync("/tmp/carlito-many.pdf", bytes);
console.log("saved", bytes.length, "fonts:", doc.getPages()[0].node.Resources() ? "has res" : "?");
