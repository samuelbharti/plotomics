import { describe, expect, it } from "vitest";
import {
  bandsFor,
  chromosomesOf,
  densityCounts,
  densityTitle,
  rowsFor,
} from "../src/components/karyotype.js";
import { cytobands } from "../src/core/cytobands.js";
import { ASSEMBLIES } from "../src/core/genome.js";

describe("the built-in cytobands", () => {
  for (const asm of ["hg19", "hg38"] as const) {
    it(`cover each chromosome of ${asm} from 0 to its length`, () => {
      const b = cytobands(asm);
      expect(b.chrom).toHaveLength(862);
      const sizes = ASSEMBLIES[asm];
      sizes.names.forEach((name, k) => {
        const rows = b.chrom.flatMap((c, i) => (c === name ? [i] : []));
        expect(rows.length).toBeGreaterThan(0);
        expect(b.start[rows[0] as number]).toBe(0);
        for (let j = 1; j < rows.length; j += 1) {
          expect(b.start[rows[j] as number]).toBe(b.end[rows[j - 1] as number]);
        }
        expect(b.end[rows[rows.length - 1] as number]).toBe(sizes.lengths[k]);
        // One centromere: two acen bands side by side.
        const acen = rows.filter((i) => b.stain[i] === "acen");
        expect(acen).toHaveLength(2);
      });
    });
  }

  it("read the bands of the tables", () => {
    const b = cytobands("hg19");
    const i = b.chrom.findIndex((c, k) => c === "7" && b.name[k] === "q31.2");
    expect([b.start[i], b.end[i], b.stain[i]]).toEqual([
      114600000,
      117400000,
      "gneg",
    ]);
    // An assembly it does not know takes hg38.
    expect(cytobands("mm10")).toBe(cytobands("hg38"));
  });
});

describe("the chromosomes of a karyotype", () => {
  it("find each centromere, in the order of the bands", () => {
    const chroms = chromosomesOf(cytobands("hg38"), null);
    expect(chroms.map((c) => c.name)).toEqual(ASSEMBLIES.hg38.names);
    expect(chroms[0]?.cen).toEqual([121700000, 125100000]);
    expect(chroms[22]?.cen).toEqual([58100000, 63800000]);
  });

  it("keep the chromosomes asked for, by any spelling of their names", () => {
    const chroms = chromosomesOf(cytobands("hg19"), ["chr7", "23", "Y", "M"]);
    expect(chroms.map((c) => c.name)).toEqual(["7", "X", "Y"]);
  });

  it("take the bands of another genome from meta", () => {
    const b = bandsFor(
      {
        bandChrom: ["chr1", "chr1", "chr1", "chr2"],
        bandStart: [0, 1000, 2000, 0],
        bandEnd: [1000, 2000, 5000, 3000],
        bandName: ["p1", "q1", "q2", "p1"],
        bandStain: ["gneg", "acen", "gpos50", "nope"],
      },
      "hg38",
    );
    expect(b.stain).toEqual(["gneg", "acen", "gpos50", "gneg"]);
    const chroms = chromosomesOf(b, null);
    expect(chroms.map((c) => [c.name, c.length])).toEqual([
      ["chr1", 5000],
      ["chr2", 3000],
    ]);
    expect(chroms[0]?.cen).toEqual([1000, 2000]);
    expect(chroms[1]?.cen.every(Number.isNaN)).toBe(true);
    // No band to read: the built-in bands.
    expect(bandsFor({ bandChrom: [] }, "hg19")).toBe(cytobands("hg19"));
  });
});

describe("karyotype helpers", () => {
  it("put the chromosomes in as few rows as their slots need", () => {
    expect(rowsFor(24, 1200, 22)).toBe(1);
    expect(rowsFor(24, 330, 22)).toBe(2);
    expect(rowsFor(24, 200, 22)).toBe(3);
    expect(rowsFor(24, 50, 22)).toBe(4);
    expect(rowsFor(2, 10, 22)).toBe(2);
  });

  it("count the variants of each bin", () => {
    const n = densityCounts(
      [0, 999_999, 1e6, 2.5e6, Number.NaN, 9e6],
      3e6,
      1e6,
    );
    expect([...n]).toEqual([2, 1, 2]);
    expect([...densityCounts([], 10, 0)]).toEqual([0]);
  });

  it("name the bin of the density strip", () => {
    expect(densityTitle(1e6)).toBe("variants per Mb");
    expect(densityTitle(5e5)).toBe("variants per 500 kb");
    expect(densityTitle(2e6)).toBe("variants per 2 Mb");
  });
});
