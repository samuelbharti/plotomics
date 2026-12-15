"""Build pkg-js/src/core/cytobands.ts from the cytoband tables of maftools.

Source: hg19_cytobands.tsv.gz and hg38_cytobands.tsv.gz in the extdata
folder of the R package maftools (MIT), the UCSC cytoband tables of
chromosomes 1 to 22, X and Y. Some positions are written as 1.73e+08;
they are read as whole numbers. Each band starts where the one before it
ends, from 0, so the file keeps the end, the name and the stain of each.

Peak memory is a few MB: each table holds 862 bands.

Usage:
  uv run python scripts/make_cytobands.py <maftools_extdata> pkg-js/src/core/cytobands.ts

The maftools folder is the one that
  Rscript -e 'cat(system.file("extdata", package = "maftools"))'
prints.
"""

import gzip
import sys
from pathlib import Path

STAINS = {
    "gneg": "n",
    "gpos25": "1",
    "gpos50": "2",
    "gpos75": "3",
    "gpos100": "4",
    "acen": "a",
    "gvar": "v",
    "stalk": "s",
}
ORDER = [str(i) for i in range(1, 23)] + ["X", "Y"]

HEADER = """\
/**
 * The cytobands of the built-in human assemblies, hg19 and hg38: the
 * Giemsa bands of chromosomes 1 to 22, X and Y, as the karyotype draws
 * them.
 *
 * Source: the cytoband tables that the R package maftools ships,
 * `hg19_cytobands.tsv.gz` and `hg38_cytobands.tsv.gz` (MIT licence), which
 * are the UCSC cytoband tables. Built by `scripts/make_cytobands.py`; do
 * not edit by hand.
 *
 * Each chromosome is one line: its name, the end of each band in base
 * pairs, the name of each band and one letter per band for its stain (n
 * gneg, 1 to 4 gpos25 to gpos100, a acen, v gvar, s stalk). Each band
 * starts where the one before it ends, the first at 0.
 */

/** A Giemsa stain of a cytoband. */
export type BandStain =
  | "gneg"
  | "gpos25"
  | "gpos50"
  | "gpos75"
  | "gpos100"
  | "acen"
  | "gvar"
  | "stalk";

/** The cytobands of a genome, one row per band. */
export interface Cytobands {
  chrom: string[];
  start: number[];
  end: number[];
  name: string[];
  stain: BandStain[];
}

const STAIN: Record<string, BandStain> = {
  n: "gneg",
  "1": "gpos25",
  "2": "gpos50",
  "3": "gpos75",
  "4": "gpos100",
  a: "acen",
  v: "gvar",
  s: "stalk",
};

function decode(text: string): Cytobands {
  const out: Cytobands = { chrom: [], start: [], end: [], name: [], stain: [] };
  for (const line of text.split("\\n")) {
    if (!line) continue;
    const [chrom, ends, names, stains] = line.split("|") as [
      string,
      string,
      string,
      string,
    ];
    const e = ends.split(",");
    const nm = names.split(",");
    let start = 0;
    for (let k = 0; k < e.length; k += 1) {
      const end = Number(e[k]);
      out.chrom.push(chrom);
      out.start.push(start);
      out.end.push(end);
      out.name.push(nm[k] as string);
      out.stain.push(STAIN[stains[k] as string] ?? "gneg");
      start = end;
    }
  }
  return out;
}

"""


def bp(text: str) -> int:
    """A position, which R may have written as 1.73e+08."""
    v = float(text)
    assert v == int(v), text
    return int(v)


def read(path: Path) -> list[str]:
    bands: dict[str, list[tuple[int, int, str, str]]] = {}
    with gzip.open(path, "rt", encoding="utf-8") as f:
        for line in f:
            if line.startswith("#"):
                continue
            chrom, start, end, name, stain = line.rstrip("\n").split("\t")
            if not start[:1].isdigit():
                continue
            chrom = chrom.removeprefix("chr")
            bands.setdefault(chrom, []).append((bp(start), bp(end), name, stain))
    lines = []
    for chrom in ORDER:
        rows = sorted(bands[chrom])
        at = 0
        for start, end, _, stain in rows:
            assert start == at, (chrom, start, at)
            assert stain in STAINS, stain
            at = end
        ends = ",".join(str(r[1]) for r in rows)
        names = ",".join(r[2] for r in rows)
        stains = "".join(STAINS[r[3]] for r in rows)
        lines.append(f"{chrom}|{ends}|{names}|{stains}")
    assert sorted(bands) == sorted(ORDER), sorted(bands)
    return lines


def main() -> None:
    extdata, out = Path(sys.argv[1]), Path(sys.argv[2])
    text = HEADER
    for asm in ("hg19", "hg38"):
        lines = read(extdata / f"{asm}_cytobands.tsv.gz")
        body = "\n".join(f"  {line!r}," for line in lines).replace("'", '"')
        text += f'const {asm.upper()} = [\n{body}\n].join("\\n");\n\n'
    text += """\
let hg19: Cytobands | null = null;
let hg38: Cytobands | null = null;

/** The cytobands of a built-in assembly: "hg19", or "hg38" for any other name. */
export function cytobands(assembly: string): Cytobands {
  if (assembly === "hg19") {
    hg19 ??= decode(HG19);
    return hg19;
  }
  hg38 ??= decode(HG38);
  return hg38;
}
"""
    out.write_bytes(text.encode("utf-8"))
    print(out, len(text.encode("utf-8")), "bytes")


if __name__ == "__main__":
    main()
