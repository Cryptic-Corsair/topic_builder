import * as fs from "fs";
import sharp from "sharp";

async function optionRowFracs(png: Buffer): Promise<number[] | null> {
  const { data, info } = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
  const w: number = info.width, h: number = info.height;
  const winW = Math.min(40, w);
  const dark: boolean[] = [];
  for (let y = 0; y < h; y++) {
    let c = 0;
    for (let x = 0; x < winW; x++) if (data[y * w + x] < 140) c++;
    dark.push(c > 0);
  }
  const bands: Array<[number, number]> = [];
  let s = -1;
  for (let y = 0; y < h; y++) {
    if (dark[y] && s < 0) s = y;
    if (!dark[y] && s >= 0) { bands.push([s, y - 1]); s = -1; }
  }
  if (s >= 0) bands.push([s, h - 1]);
  if (!bands.length) return null;
  const clusters: Array<[number, number]> = [];
  let cs = bands[0][0], ce = bands[0][1];
  for (let i = 1; i < bands.length; i++) {
    if (bands[i][0] - ce < 25) ce = bands[i][1];
    else { clusters.push([cs, ce]); cs = bands[i][0]; ce = bands[i][1]; }
  }
  clusters.push([cs, ce]);
  return clusters.map(([, b]) => (b + 1) / h);
}

async function main() {
  const png = fs.readFileSync("pipeline/bank/2025-jun/figures/Q2_options.png");
  console.log("Q2 fracs:", await optionRowFracs(png));
  const png2 = fs.readFileSync("pipeline/bank/2024-jun/figures/Q5_options.png");
  console.log("Q5 fracs:", await optionRowFracs(png2));
}
main();
