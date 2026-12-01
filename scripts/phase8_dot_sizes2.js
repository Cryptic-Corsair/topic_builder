const pdfLib = require("pdf-lib");
const fs = require("fs");
const fontkit = require("@pdf-lib/fontkit");

(async () => {
  for (const size of [6.0, 5.9, 5.8, 5.6, 5.4]) {
    const tag = String(size).replace(".", "");
    const doc = await pdfLib.PDFDocument.create();
    const page = doc.addPage([595.28, 841.89]);
    doc.registerFontkit(fontkit);
    const bytes = fs.readFileSync("/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf");
    const font = await doc.embedFont(bytes, { subset: true });
    const fontKey = page.node.newFontDictionary(font.name, font.ref);
    const dotW = font.widthOfTextAtSize(".", size);
    const tc = 2.1 - dotW;
    page.pushOperators(
      pdfLib.beginText(),
      pdfLib.setFontAndSize(fontKey, size),
      pdfLib.setFillingRgbColor(0.14, 0.12, 0.13),
      pdfLib.setCharacterSpacing(tc),
      pdfLib.moveText(42.5, 700),
      pdfLib.showText(font.encodeText(".".repeat(243))),
      pdfLib.endText(),
    );
    fs.writeFileSync(`/tmp/render/p8/tc_${tag}.pdf`, await doc.save());
    console.log(tag, "dotW", dotW.toFixed(3), "tc", tc.toFixed(3), "tc/size", (tc / size).toFixed(3));
  }
})();
