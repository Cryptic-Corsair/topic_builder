import { tokenizeBold } from "../src/lib/pdf";
const text = "**For questions 1\u201310, in Section A, select one answer from A to D and put a cross in the box \u2610.**";
const words = tokenizeBold(text, true);
console.log("words:", JSON.stringify(words.slice(0, 10)));
