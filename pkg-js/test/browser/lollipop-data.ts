/**
 * Lollipop data for the layout tests: six genes of the TCGA acute myeloid
 * leukaemia study (Cancer Genome Atlas Research Network, N Engl J Med 2013;
 * 368: 2059-2074) with their variants and protein domains, and a seeded
 * protein of 1,200 residues with about 2,000 variants whose hotspots and
 * truncating tail follow the shape of TP53 in tumours.
 */
import laml from "./fixtures/laml-lollipops.json";

export interface LamlGene {
  gene: string;
  refseq: string;
  length: number;
  domains: { name: string[]; start: number[]; end: number[] };
  position: number[];
  count: number[];
  class: string[];
  label: string[];
}

/** The genes of the fixture, the most mutated first. */
export const LAML_GENES = (laml as LamlGene[])
  .map((g) => ({ gene: g.gene, n: g.count.reduce((s, c) => s + c, 0) }))
  .sort((a, b) => b.n - a.n)
  .map((g) => g.gene);

/** The lollipop data of one gene of the fixture, as the R wrapper sends it. */
export function lamlLollipop(gene: string) {
  const g = (laml as LamlGene[]).find((x) => x.gene === gene);
  if (!g) throw new Error(`no ${gene} in the fixture`);
  return {
    columns: {
      position: g.position,
      count: g.count,
      class: g.class,
      label: g.label,
    },
    meta: {
      length: g.length,
      gene: g.gene,
      domains: g.domains.name.map((name, i) => ({
        name: name.replace(/_/g, " "),
        start: g.domains.start[i] as number,
        end: g.domains.end[i] as number,
      })),
    },
  };
}

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const AA = "ACDEFGHIKLMNPQRSTVWY";

/**
 * A protein of 1,200 residues with about 2,000 variants. As in TP53, about
 * a quarter of the mutated samples carry one of eight hotspots, each with a
 * few alleles; most other missense changes fall in the DNA-binding domain,
 * densest near the hotspots; and truncating changes spread over the whole
 * protein. The samples are drawn from a seeded generator and the variants
 * counted by residue and change, so the counts fall off as in a tumour
 * cohort: about ninety at the top hotspot, and one or two for most.
 */
export function tp53Like(samples = 2900, seed = 53) {
  const r = seeded(seed);
  const length = 1200;
  // Residue, share of the hotspot samples, and the alleles there.
  const hotspots: [number, number, string][] = [
    [525, 0.22, "R>H,C"],
    [744, 0.17, "R>Q,W,L"],
    [819, 0.16, "R>H,C"],
    [735, 0.1, "G>S,D"],
    [747, 0.09, "R>S,G"],
    [660, 0.08, "Y>C,N"],
    [846, 0.1, "R>W,Q"],
    [714, 0.08, "V>M,G"],
  ];
  const ref = Array.from({ length }, () => AA[Math.floor(r() * 20)] as string);
  for (const [p, , spec] of hotspots) ref[p - 1] = spec[0] as string;
  const rows = new Map<
    string,
    { position: number; cls: string; label: string; count: number }
  >();
  const add = (position: number, cls: string, label: string) => {
    const key = `${position}|${label}`;
    const row = rows.get(key);
    if (row) row.count += 1;
    else rows.set(key, { position, cls, label, count: 1 });
  };
  const normal = () => {
    const u = Math.max(1e-12, r());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
  };
  for (let s = 0; s < samples; s += 1) {
    const u = r();
    if (u < 0.25) {
      // A hotspot, by its share.
      let v = r();
      let h = hotspots[0] as [number, number, string];
      for (const spot of hotspots) {
        h = spot;
        v -= spot[1];
        if (v <= 0) break;
      }
      const alts = (h[2].split(">")[1] as string).split(",");
      const alt =
        alts[Math.min(alts.length - 1, Math.floor(r() ** 1.6 * alts.length))];
      add(h[0], "Missense_Mutation", `${ref[h[0] - 1]}${h[0]}${alt}`);
    } else if (u < 0.78) {
      // Missense in the DNA-binding domain, densest near the hotspots.
      const near = hotspots[Math.floor(r() * hotspots.length)] as [
        number,
        number,
        string,
      ];
      const p =
        r() < 0.55
          ? Math.round(near[0] + 18 * normal())
          : 300 + Math.floor(r() * 580);
      if (p < 1 || p > length) continue;
      const alt = AA[Math.floor(r() * 20)] as string;
      const cls = r() < 0.06 ? "In_Frame_Del" : "Missense_Mutation";
      add(
        p,
        cls,
        cls === "In_Frame_Del"
          ? `${ref[p - 1]}${p}del`
          : `${ref[p - 1]}${p}${alt}`,
      );
    } else {
      // Truncating changes, anywhere.
      const p = 1 + Math.floor(r() * length);
      const k = r();
      const cls =
        k < 0.45
          ? "Nonsense_Mutation"
          : k < 0.75
            ? "Frame_Shift_Del"
            : k < 0.9
              ? "Frame_Shift_Ins"
              : "Splice_Site";
      const label =
        cls === "Nonsense_Mutation"
          ? `${ref[p - 1]}${p}*`
          : cls === "Splice_Site"
            ? `X${p}_splice`
            : `${ref[p - 1]}${p}fs`;
      add(p, cls, label);
    }
  }
  const list = [...rows.values()].sort(
    (a, b) => a.position - b.position || b.count - a.count,
  );
  return {
    columns: {
      position: list.map((v) => v.position),
      count: list.map((v) => v.count),
      class: list.map((v) => v.cls),
      label: list.map((v) => v.label),
    },
    meta: {
      length,
      gene: "TP53-like",
      domains: [
        { name: "Transactivation domain 1", start: 18, end: 70 },
        { name: "Transactivation domain 2", start: 105, end: 170 },
        { name: "DNA-binding domain", start: 300, end: 880 },
        { name: "Tetramerisation motif", start: 950, end: 1050 },
      ],
    },
  };
}
