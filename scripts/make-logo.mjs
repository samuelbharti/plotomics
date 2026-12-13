/**
 * Builds the plotomics hex logo and favicon.
 *
 * The mark is a tissue section split down the middle: binned into solid
 * hexagonal cells on the left, drawn point by point on the right. Both halves
 * are sampled from one density field, so the two sides always describe the same
 * data. That contrast is the argument for the library, which is why the logo
 * makes it rather than showing a chart.
 *
 * The package name sits in a plain panel at the foot of the hex, under a
 * thin rule, so the logo says which package it is on a sticker, a slide or
 * a row of package logos. The name is a stored outline, not text, so it
 * needs no font and draws the same everywhere; scripts/logo-name-path.mjs
 * makes the outline from a font file.
 *
 * Point placement is seeded, so this script is deterministic. Re-running it
 * reproduces the committed files byte for byte; changing SEED reshuffles the
 * scatter and nothing else.
 *
 * Usage:  pnpm logo
 */

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// ---------------------------------------------------------------------------
// Geometry. Pointy-top hexagon, the shape the R hexSticker standard uses
// (2 by 2.31 inches). The canvas carries about a unit of clearance past the
// stroke so nothing clips when this is rasterised.
// ---------------------------------------------------------------------------

const W = 174;
const H = 200;
const CX = 87;
const CY = 100;
const R = 96;
const APOTHEM = R * Math.cos(Math.PI / 6);
const STROKE = 6;

const PALETTE = {
  ground: "#EDE6D8", // bone paper
  layer1: "#8E2A3C", // oxblood
  layer2: "#C4643F", // clay
  layer3: "#3A3634", // graphite
};

const BIN_RADIUS = 17;

// The name: Source Sans 3 SemiBold (SIL Open Font License 1.1), set at a
// font size of 100 with its baseline at y = 0, as
// `node scripts/logo-name-path.mjs <font.ttf>` prints it. NAME_WIDTH is
// the width of the word in that path, from x = NAME_LEFT.
const NAME_PATH =
  "M 7.3 19.4 L 7.3 -49.1 L 16.8 -49.1 L 17.6 -43.9 L 18 -43.9 Q 21.1 -46.6 24.9 -48.45 Q 28.7 -50.3 32.8 -50.3 Q 38.9 -50.3 43.2 -47.2 Q 47.5 -44.1 49.8 -38.5 Q 52.1 -32.9 52.1 -25.3 Q 52.1 -16.9 49.1 -11 Q 46.1 -5.1 41.35 -1.95 Q 36.6 1.2 31.1 1.2 Q 27.9 1.2 24.7 -0.2 Q 21.5 -1.6 18.5 -4.2 L 18.8 4 L 18.8 19.4 L 7.3 19.4 Z M 28.7 -8.3 Q 32 -8.3 34.6 -10.2 Q 37.2 -12.1 38.7 -15.85 Q 40.2 -19.6 40.2 -25.2 Q 40.2 -30.1 39.1 -33.6 Q 38 -37.1 35.65 -38.95 Q 33.3 -40.8 29.6 -40.8 Q 26.9 -40.8 24.3 -39.45 Q 21.7 -38.1 18.8 -35.3 L 18.8 -12.4 Q 21.5 -10.2 24.05 -9.25 Q 26.6 -8.3 28.7 -8.3 Z M 74.9 1 Q 70.8 1 68.35 -0.65 Q 65.9 -2.3 64.8 -5.4 Q 63.7 -8.5 63.7 -12.8 L 63.7 -70.6 L 75.2 -70.6 L 75.2 -12.2 Q 75.2 -10 76 -9.2 Q 76.8 -8.4 77.8 -8.4 Q 78.2 -8.4 78.55 -8.45 Q 78.9 -8.5 79.5 -8.6 L 81 0 Q 80 0.4 78.45 0.7 Q 76.9 1 74.9 1 Z M 110.9 1.2 Q 104.8 1.2 99.5 -1.85 Q 94.2 -4.9 90.9 -10.65 Q 87.6 -16.4 87.6 -24.5 Q 87.6 -32.7 90.9 -38.45 Q 94.2 -44.2 99.5 -47.25 Q 104.8 -50.3 110.9 -50.3 Q 117.1 -50.3 122.4 -47.25 Q 127.7 -44.2 131 -38.45 Q 134.3 -32.7 134.3 -24.5 Q 134.3 -16.4 131 -10.65 Q 127.7 -4.9 122.4 -1.85 Q 117.1 1.2 110.9 1.2 Z M 110.9 -8.2 Q 114.5 -8.2 117.1 -10.2 Q 119.7 -12.2 121.1 -15.9 Q 122.5 -19.6 122.5 -24.5 Q 122.5 -29.4 121.1 -33.1 Q 119.7 -36.8 117.1 -38.85 Q 114.5 -40.9 110.9 -40.9 Q 107.3 -40.9 104.75 -38.85 Q 102.2 -36.8 100.8 -33.1 Q 99.4 -29.4 99.4 -24.5 Q 99.4 -19.6 100.8 -15.9 Q 102.2 -12.2 104.75 -10.2 Q 107.3 -8.2 110.9 -8.2 Z M 160.8 1 Q 152.3 1 148.75 -3.95 Q 145.2 -8.9 145.2 -16.8 L 145.2 -40 L 138.2 -40 L 138.2 -48.6 L 145.8 -49.1 L 147.2 -64.5 L 156.8 -64.5 L 156.8 -49.1 L 169.3 -49.1 L 169.3 -40 L 156.8 -40 L 156.8 -16.8 Q 156.8 -12.5 158.5 -10.35 Q 160.2 -8.2 163.7 -8.2 Q 165 -8.2 166.3 -8.4 Q 167.6 -8.6 168.8 -9.2 L 170.9 -1.1 Q 169 -0.2 166.4 0.4 Q 163.8 1 160.8 1 Z M 198.1 1.2 Q 192 1.2 186.7 -1.85 Q 181.4 -4.9 178.1 -10.65 Q 174.8 -16.4 174.8 -24.5 Q 174.8 -32.7 178.1 -38.45 Q 181.4 -44.2 186.7 -47.25 Q 192 -50.3 198.1 -50.3 Q 204.3 -50.3 209.6 -47.25 Q 214.9 -44.2 218.2 -38.45 Q 221.5 -32.7 221.5 -24.5 Q 221.5 -16.4 218.2 -10.65 Q 214.9 -4.9 209.6 -1.85 Q 204.3 1.2 198.1 1.2 Z M 198.1 -8.2 Q 201.7 -8.2 204.3 -10.2 Q 206.9 -12.2 208.3 -15.9 Q 209.7 -19.6 209.7 -24.5 Q 209.7 -29.4 208.3 -33.1 Q 206.9 -36.8 204.3 -38.85 Q 201.7 -40.9 198.1 -40.9 Q 194.5 -40.9 191.95 -38.85 Q 189.4 -36.8 188 -33.1 Q 186.6 -29.4 186.6 -24.5 Q 186.6 -19.6 188 -15.9 Q 189.4 -12.2 191.95 -10.2 Q 194.5 -8.2 198.1 -8.2 Z M 232.9 0 L 232.9 -49.1 L 242.4 -49.1 L 243.2 -42.4 L 243.6 -42.4 Q 246.7 -45.7 250.35 -48 Q 254 -50.3 258.6 -50.3 Q 264.1 -50.3 267.3 -48 Q 270.5 -45.7 272.2 -41.5 Q 275.7 -45.3 279.5 -47.8 Q 283.3 -50.3 288 -50.3 Q 295.8 -50.3 299.5 -45.2 Q 303.2 -40.1 303.2 -30.8 L 303.2 0 L 291.6 0 L 291.6 -29.3 Q 291.6 -35.4 289.8 -37.9 Q 288 -40.4 284.1 -40.4 Q 281.7 -40.4 279.2 -38.9 Q 276.7 -37.4 273.8 -34.3 L 273.8 0 L 262.3 0 L 262.3 -29.3 Q 262.3 -35.4 260.45 -37.9 Q 258.6 -40.4 254.7 -40.4 Q 250.1 -40.4 244.4 -34.3 L 244.4 0 L 232.9 0 Z M 317.2 0 L 317.2 -49.1 L 328.7 -49.1 L 328.7 0 L 317.2 0 Z M 322.9 -57.7 Q 319.9 -57.7 317.95 -59.5 Q 316 -61.3 316 -64.3 Q 316 -67.3 317.95 -69.05 Q 319.9 -70.8 322.9 -70.8 Q 326 -70.8 327.9 -69.05 Q 329.8 -67.3 329.8 -64.3 Q 329.8 -61.3 327.9 -59.5 Q 326 -57.7 322.9 -57.7 Z M 364.1 1.2 Q 357.3 1.2 351.9 -1.85 Q 346.5 -4.9 343.35 -10.65 Q 340.2 -16.4 340.2 -24.5 Q 340.2 -32.7 343.6 -38.45 Q 347 -44.2 352.65 -47.25 Q 358.3 -50.3 364.8 -50.3 Q 369.5 -50.3 373.05 -48.75 Q 376.6 -47.2 379.2 -44.8 L 373.7 -37.6 Q 372.1 -39.1 370.05 -40 Q 368 -40.9 365.4 -40.9 Q 361.5 -40.9 358.5 -38.85 Q 355.5 -36.8 353.75 -33.15 Q 352 -29.5 352 -24.5 Q 352 -19.6 353.7 -15.95 Q 355.4 -12.3 358.35 -10.25 Q 361.3 -8.2 365.2 -8.2 Q 368.1 -8.2 370.65 -9.3 Q 373.2 -10.4 375.2 -12.1 L 379.9 -5 Q 376.8 -2.2 372.75 -0.5 Q 368.7 1.2 364.1 1.2 Z M 403.3 1.2 Q 398.2 1.2 393.25 -0.7 Q 388.3 -2.6 384.7 -6 L 389.8 -12.6 Q 393.1 -9.9 396.5 -8.7 Q 399.9 -7.5 403.7 -7.5 Q 407.7 -7.5 409.6 -9.2 Q 411.5 -10.9 411.5 -13.4 Q 411.5 -15.4 410.05 -16.8 Q 408.6 -18.2 406.3 -19.2 Q 404 -20.2 401.2 -21.2 Q 397.6 -22.5 394.5 -24.35 Q 391.4 -26.2 389.45 -28.95 Q 387.5 -31.7 387.5 -35.6 Q 387.5 -42.1 392.3 -46.2 Q 397.1 -50.3 405.3 -50.3 Q 410.3 -50.3 414.5 -48.65 Q 418.7 -47 421.7 -44.4 L 416.6 -37.9 Q 414 -39.8 411.3 -40.7 Q 408.6 -41.6 405.6 -41.6 Q 401.9 -41.6 400.1 -40 Q 398.3 -38.4 398.3 -36.2 Q 398.3 -34.4 399.45 -33.15 Q 400.6 -31.9 402.8 -30.95 Q 405 -30 408.1 -29 Q 411.9 -27.7 415.2 -25.85 Q 418.5 -24 420.45 -21.15 Q 422.4 -18.3 422.4 -14 Q 422.4 -9.8 420.2 -6.35 Q 418 -2.9 413.75 -0.85 Q 409.5 1.2 403.3 1.2 Z";
const NAME_LEFT = 7.3;
const NAME_WIDTH = 415.1;
// Width of the word on the logo, its baseline, and the top of the panel
// that carries it. The foot of the hex narrows, so the width keeps the
// descender of the p clear of the border.
const NAME_SHOWN = 88;
const NAME_BASELINE = 162;
const PANEL_TOP = 140;
const POINT_COUNT = 96;
const SEED = 7202;

function hexCorners(cx, cy, r) {
  const pts = [];
  for (let i = 0; i < 6; i += 1) {
    const t = (Math.PI / 180) * (90 + 60 * i);
    pts.push(
      `${(cx + r * Math.cos(t)).toFixed(4)},${(cy - r * Math.sin(t)).toFixed(4)}`,
    );
  }
  return pts.join(" ");
}

const OUTLINE = hexCorners(CX, CY, R);

/** Distance from the centre to the hex edge along a given angle. */
function hexRadius(angle) {
  const deg = (angle * 180) / Math.PI;
  const phi = ((((deg - 30) % 60) + 60) % 60) - 30;
  return APOTHEM / Math.cos((phi * Math.PI) / 180);
}

/** xorshift32, so the scatter is identical on every machine. */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return (s >>> 0) / 4294967295;
  };
}

/**
 * The tissue: an irregular section holding three layers, with a boundary that
 * wanders instead of running straight. The wander is the point. It is what the
 * binned side cannot keep and the drawn side can.
 */
function tissue(x, y) {
  const dx = x - CX;
  const dy = y - CY;
  const angle = Math.atan2(-dy, dx);
  const edge =
    76 *
    (1 + 0.15 * Math.sin(3 * angle + 0.7) + 0.08 * Math.sin(5 * angle + 2.2));
  const dist = Math.sqrt(dx * dx + dy * dy);
  if (dist > edge) return null;
  const band = y + 17 * Math.sin(x / 21) + 6 * Math.sin(x / 9);
  const color =
    band < 76 ? PALETTE.layer1 : band < 126 ? PALETTE.layer2 : PALETTE.layer3;
  return { t: 0.55 + 0.45 * (1 - dist / edge), color };
}

/** Left half: the field read once per lattice cell and flattened to a fill. */
function binnedCells() {
  const out = [];
  const stepX = (BIN_RADIUS * Math.sqrt(3)) / 2;
  const stepY = BIN_RADIUS * 1.5;
  const reach = Math.ceil(140 / BIN_RADIUS) + 1;
  for (let q = -reach; q <= reach; q += 1) {
    for (let s = -reach; s <= reach; s += 1) {
      const x = CX + stepX * (2 * q + s);
      const y = CY + stepY * s;
      if (x < -30 || x > 204 || y < -30 || y > 230) continue;
      const v = tissue(x, y);
      if (!v) continue;
      out.push(
        `<polygon points="${hexCorners(x, y, BIN_RADIUS - 0.7)}" fill="${v.color}" opacity="${(
          0.34 + v.t * 0.62
        ).toFixed(2)}"/>`,
      );
    }
  }
  return out;
}

/** Right half: the same field, rejection sampled one mark at a time. */
function scatteredPoints() {
  const rand = rng(SEED);
  const out = [];
  let placed = 0;
  let guard = 0;
  while (placed < POINT_COUNT && guard < 40000) {
    guard += 1;
    const x = rand() * W;
    const y = rand() * H;
    if (x < CX) continue;
    const dx = x - CX;
    const dy = y - CY;
    if (Math.sqrt(dx * dx + dy * dy) > hexRadius(Math.atan2(-dy, dx)) - 5)
      continue;
    const v = tissue(x, y);
    if (!v || rand() > v.t) continue;
    const r = 1.7 + rand() * 1.9;
    const opacity = 0.62 + rand() * 0.38;
    out.push(
      `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="${
        v.color
      }" opacity="${opacity.toFixed(2)}"/>`,
    );
    placed += 1;
  }
  return out;
}

/** The panel at the foot of the hex, its rule, and the name. */
function nameBand() {
  const scale = NAME_SHOWN / NAME_WIDTH;
  const x = CX - NAME_SHOWN / 2 - NAME_LEFT * scale;
  return [
    `<rect x="0" y="${PANEL_TOP}" width="${W}" height="${H - PANEL_TOP}" fill="${PALETTE.ground}"/>`,
    `<line x1="0" y1="${PANEL_TOP}" x2="${W}" y2="${PANEL_TOP}" stroke="${PALETTE.layer1}" stroke-width="1.6"/>`,
    `<path transform="translate(${x.toFixed(3)} ${NAME_BASELINE}) scale(${scale.toFixed(5)})" fill="${PALETTE.layer1}" d="${NAME_PATH}"/>`,
  ];
}

function buildLogo() {
  const indent = (lines, pad) => lines.map((l) => `${pad}${l}`).join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="plotomics">
  <title>plotomics</title>
  <defs>
    <clipPath id="hex" clipPathUnits="userSpaceOnUse">
      <polygon points="${OUTLINE}"/>
    </clipPath>
    <clipPath id="left" clipPathUnits="userSpaceOnUse">
      <rect x="0" y="0" width="${CX}" height="${H}"/>
    </clipPath>
    <clipPath id="right" clipPathUnits="userSpaceOnUse">
      <rect x="${CX}" y="0" width="${W - CX}" height="${H}"/>
    </clipPath>
  </defs>
  <g clip-path="url(#hex)">
    <rect x="0" y="0" width="${W}" height="${H}" fill="${PALETTE.ground}"/>
    <g clip-path="url(#left)">
${indent(binnedCells(), "      ")}
    </g>
    <g clip-path="url(#right)">
${indent(scatteredPoints(), "      ")}
    </g>
    <line x1="${CX}" y1="0" x2="${CX}" y2="${H}" stroke="${PALETTE.layer3}" stroke-width="1" opacity="0.3"/>
${indent(nameBand(), "    ")}
  </g>
  <polygon points="${OUTLINE}" fill="none" stroke="${PALETTE.layer1}" stroke-width="${STROKE}" stroke-linejoin="round"/>
</svg>
`;
}

/**
 * The favicon is the same idea reduced until it survives 16 pixels: solid on
 * the left, points on the right. The lattice and the layers are both too fine
 * to register at that size, so neither is drawn.
 */
function buildFavicon() {
  const fCX = 16;
  const fCY = 16;
  const fR = 14.4;
  const outline = hexCorners(fCX, fCY, fR);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32" role="img" aria-label="plotomics">
  <defs>
    <clipPath id="fhex" clipPathUnits="userSpaceOnUse">
      <polygon points="${outline}"/>
    </clipPath>
  </defs>
  <g clip-path="url(#fhex)">
    <rect x="0" y="0" width="32" height="32" fill="${PALETTE.ground}"/>
    <rect x="0" y="0" width="${fCX}" height="32" fill="${PALETTE.layer2}"/>
    <circle cx="21" cy="10.5" r="2" fill="${PALETTE.layer1}"/>
    <circle cx="25.2" cy="16.6" r="2" fill="${PALETTE.layer1}"/>
    <circle cx="20.4" cy="21.6" r="2" fill="${PALETTE.layer3}"/>
  </g>
  <polygon points="${outline}" fill="none" stroke="${PALETTE.layer1}" stroke-width="2.4" stroke-linejoin="round"/>
</svg>
`;
}

async function emit(target, contents) {
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, contents);
  const size = Buffer.byteLength(contents);
  console.log(`  ${relative(ROOT, target)}  ${(size / 1024).toFixed(1)} KB`);
}

async function emitPng(target, svg, width) {
  const png = new Resvg(svg, {
    fitTo: { mode: "width", value: width },
    background: "rgba(0,0,0,0)",
  })
    .render()
    .asPng();
  await emit(target, png);
}

const logo = buildLogo();
const favicon = buildFavicon();

console.log("logo");
await emit(join(ROOT, "assets", "logo.svg"), logo);
await emitPng(join(ROOT, "assets", "logo.png"), logo, 1200);
await emit(join(ROOT, "pkg-r", "man", "figures", "logo.svg"), logo);
await emitPng(join(ROOT, "pkg-r", "man", "figures", "logo.png"), logo, 240);
await emit(join(ROOT, "docs", "logo.svg"), logo);

console.log("favicon");
await emit(join(ROOT, "assets", "favicon.svg"), favicon);
await emitPng(join(ROOT, "assets", "favicon.png"), favicon, 512);
await emit(join(ROOT, "docs", "favicon.svg"), favicon);
