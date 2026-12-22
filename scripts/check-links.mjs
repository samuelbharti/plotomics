// Checks the links of the built documentation site, with no network and no
// dependency.
//
//   node scripts/check-links.mjs <site-dir> [--base <url>]
//
// <site-dir> is the folder that docs.yml deploys: the landing page at its
// root and the R, Python and JavaScript sites in r/, py/ and js/. The script
// reads every HTML page in it and tests each href and src:
//
//   - a relative link has to name a file of the site;
//   - a link that starts with the public address of the site (--base) is
//     tested the same way, against the build and not against the live
//     site, so a link to a page that the build no longer writes fails
//     before the deploy;
//   - a #fragment on either kind has to name an id of the target page;
//   - a link that starts with one slash has to stay under the path of the
//     site. /py/ names the root of the host, where the site is not.
//
// Links to other hosts are counted and not requested. The exit code is 1
// when a link is broken, and the broken links are listed by page.

import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

const DEFAULT_BASE = "https://www.samuelbharti.com/plotomics/";

const args = process.argv.slice(2);
const baseAt = args.indexOf("--base");
let base = DEFAULT_BASE;
if (baseAt !== -1) {
  base = args[baseAt + 1] ?? "";
  args.splice(baseAt, 2);
}
if (!args[0] || !base) {
  console.error(
    "usage: node scripts/check-links.mjs <site-dir> [--base <url>]",
  );
  process.exit(2);
}
if (!base.endsWith("/")) base += "/";
const baseUrl = new URL(base);
const root = path.resolve(args[0]);

/** Every file under `dir`, as absolute paths. */
async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** An attribute value with its character references decoded. */
function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, ref) => {
    if (ref[0] !== "#") return ENTITIES[ref.toLowerCase()] ?? whole;
    const code =
      ref[1].toLowerCase() === "x"
        ? Number.parseInt(ref.slice(2), 16)
        : Number.parseInt(ref.slice(1), 10);
    return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
  });
}

/** decodeURIComponent that returns the text unchanged when it is malformed. */
function decodeURIText(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

const pages = new Map();

/** The links and the ids of one HTML file, read once. */
async function readPage(file) {
  let page = pages.get(file);
  if (page) return page;
  const html = await readFile(file, "utf8");
  const links = [];
  const ids = new Set();
  // Scripts, styles and comments hold text that looks like tags, so one
  // pattern takes each of them whole, and only real tags are read. The
  // opening tag of a script is read, since its src is a link.
  const piece =
    /<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>|<[a-zA-Z][^>]*>/gi;
  for (const [whole, block] of html.matchAll(piece)) {
    if (whole.startsWith("<!--")) continue;
    const tag = block ? whole.slice(0, whole.indexOf(">") + 1) : whole;
    const attr =
      /\s(href|src|id|name)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
    for (const [, key, a, b, c] of tag.matchAll(attr)) {
      const value = decodeEntities(a ?? b ?? c ?? "").trim();
      const name = key.toLowerCase();
      if (name === "id" || name === "name") ids.add(value);
      else links.push(value);
    }
  }
  page = { links, ids };
  pages.set(file, page);
  return page;
}

/** The file a path of the site names, or null when the site has none. */
async function resolveFile(target) {
  const inside = target === root || target.startsWith(root + path.sep);
  if (!inside) return null;
  try {
    const info = await stat(target);
    if (!info.isDirectory()) return target;
    const index = path.join(target, "index.html");
    return (await stat(index)).isFile() ? index : null;
  } catch {
    return null;
  }
}

const files = (await walk(root)).filter((f) => f.endsWith(".html")).sort();
const broken = [];
let checked = 0;
let external = 0;

for (const file of files) {
  const { links } = await readPage(file);
  const fileUrl = new URL(
    path.relative(root, file).split(path.sep).map(encodeURIComponent).join("/"),
    base,
  );
  for (const link of new Set(links)) {
    if (!link || /^(mailto|tel|javascript|data|blob):/i.test(link)) continue;
    let url;
    try {
      url = new URL(link, fileUrl);
    } catch {
      broken.push([file, link, "not a valid address"]);
      continue;
    }
    // http or https, the address is the same site.
    const inSite =
      url.host === baseUrl.host && url.pathname.startsWith(baseUrl.pathname);
    if (!inSite) {
      if (/^\/(?!\/)/.test(link)) {
        broken.push([file, link, `outside the site, at ${url.href}`]);
      } else {
        external += 1;
      }
      continue;
    }
    checked += 1;
    const rel = decodeURIText(url.pathname.slice(baseUrl.pathname.length));
    const target = await resolveFile(path.resolve(root, rel));
    if (!target) {
      broken.push([file, link, "no such file in the site"]);
      continue;
    }
    const fragment = decodeURIText(url.hash.slice(1));
    if (!fragment || !target.endsWith(".html")) continue;
    const { ids } = await readPage(target);
    if (!ids.has(fragment)) {
      broken.push([file, link, `no id "${fragment}" in the target page`]);
    }
  }
}

const shown = (file) => path.relative(root, file).split(path.sep).join("/");
console.log(
  `${files.length} pages, ${checked} links into the site checked, ` +
    `${external} links to other hosts skipped.`,
);
if (broken.length > 0) {
  let last = "";
  for (const [file, link, reason] of broken) {
    if (file !== last) console.error(`\n${shown(file)}`);
    last = file;
    console.error(`  ${link}\n    ${reason}`);
  }
  console.error(`\n${broken.length} broken links.`);
  process.exit(1);
}
console.log("No broken links.");
