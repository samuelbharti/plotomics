/**
 * Prints the outline of the word on the plotomics logo as SVG path data, for
 * NAME_PATH in make-logo.mjs. The logo keeps the outline, not text, so it
 * draws the same in every browser and in the PNG with no font installed.
 *
 * The committed outline is Source Sans 3 SemiBold (SIL Open Font License 1.1).
 * The path starts at the left edge of the word, with the baseline at y = 0, at
 * a font size of 100.
 *
 * Usage:  node scripts/logo-name-path.mjs <font.ttf>
 */

import { Resvg } from "@resvg/resvg-js";

const WORD = "plotomics";
const SIZE = 100;
const BASE = 200;

const font = process.argv[2];
if (!font) {
  console.error("Usage: node scripts/logo-name-path.mjs <font.ttf>");
  process.exit(1);
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="400"><text x="0" y="${BASE}" font-family="Source Sans 3" font-weight="600" font-size="${SIZE}">${WORD}</text></svg>`;
const flat = new Resvg(svg, {
  font: {
    fontFiles: [font],
    loadSystemFonts: false,
    defaultFontFamily: "Source Sans 3",
  },
}).toString();

const paths = [...flat.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]);
if (paths.length === 0) {
  console.error("The font drew no outline for the word.");
  process.exit(1);
}

// Move the baseline to y = 0 and round to two decimals, which is far finer
// than the logo draws it.
const shifted = paths
  .join(" ")
  .replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, (_, x, y) => {
    const nx = Number(x);
    const ny = Number(y) - BASE;
    return `${+nx.toFixed(2)} ${+ny.toFixed(2)}`;
  })
  .replace(/\s+/g, " ")
  .trim();

let minX = Infinity;
let maxX = -Infinity;
let minY = Infinity;
let maxY = -Infinity;
for (const m of shifted.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)) {
  const x = Number(m[1]);
  const y = Number(m[2]);
  minX = Math.min(minX, x);
  maxX = Math.max(maxX, x);
  minY = Math.min(minY, y);
  maxY = Math.max(maxY, y);
}

console.log(shifted);
console.error(
  `width ${(maxX - minX).toFixed(2)}, x ${minX.toFixed(2)} to ${maxX.toFixed(2)}, y ${minY.toFixed(2)} to ${maxY.toFixed(2)}`,
);
