"""Build the STRING network demo data in docs/data/.

Source: STRING version 12.5, human (NCBI taxon 9606), the functional
network, combined score of 0.7 or more (STRING's "high confidence").
STRING states that all its data and download files are under CC BY 4.0
(https://string-db.org/cgi/access). Cite: Szklarczyk D et al. The STRING
database in 2025: protein networks with directionality of regulation.
Nucleic Acids Res. 2025;53(D1):D730-D737. PMID 39558183.

The genes come from docs/data/airway.json, the DESeq2 result of the airway
study (scripts/demo-data/make_data.R).

Two steps, each run once:

  api   The airway genes with an adjusted p-value under 0.01 and an
        absolute log2 fold change of 1 or more, mapped to STRING with the
        get_string_ids method of the STRING API, then the network method for
        the mapped proteins. Both calls go by POST to the version-pinned
        address https://version-12-5.string-db.org, with a wait of one
        second between them, and caller_identity set to plotomics-docs.
        Writes string.json to
        <out_dir>.
  bulk  Every airway gene tested, mapped to STRING through the bulk files
        of the same version (protein.info, protein.aliases and
        protein.links of 9606, from https://string-db.org/cgi/download),
        with every link of a combined score of 700 or more between two
        mapped genes. Writes the whole network to <full_out> for a local
        scale run, and the network of the genes with an adjusted p-value
        under 0.05 to string-scale.json in <out_dir> for the scale test.

The derived files keep the gene symbols of the airway table, so the genes
match the volcano of the same data.

Peak memory: api under 100 MB; bulk under 1 GB (the links file is read
line by line, and only the links between mapped genes are kept).

Usage:
  uv run python scripts/demo-data/make_string.py api \
      docs/data/airway.json docs/data
  uv run python scripts/demo-data/make_string.py bulk \
      docs/data/airway.json <string_dir> docs/data <full_out.json>
"""

import gzip
import json
import math
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

HOST = "https://version-12-5.string-db.org/api/tsv"
VERSION = "12.5"
SPECIES = 9606
REQUIRED_SCORE = 700
CALLER = "plotomics-docs"
# The genes of the article network: adjusted p under 0.01, |log2 FC| >= 1.
DE_PADJ = 0.01
DE_LFC = 1.0
# The genes of the scale test: adjusted p under 0.05.
SCALE_PADJ = 0.05


def airway(path: Path) -> dict:
    v = json.loads(path.read_bytes().decode("utf-8"))["volcano"]
    return v


def post(method: str, params: dict) -> list[dict]:
    """Call a STRING API method by POST; the rows of its TSV answer."""
    body = urllib.parse.urlencode(params).encode("ascii")
    req = urllib.request.Request(f"{HOST}/{method}", data=body)
    with urllib.request.urlopen(req, timeout=300) as r:
        text = r.read().decode("utf-8")
    lines = [ln for ln in text.split("\n") if ln.strip()]
    head = lines[0].split("\t")
    return [dict(zip(head, ln.split("\t"))) for ln in lines[1:]]


def write_json(path: Path, data: dict) -> None:
    path.write_bytes(json.dumps(data, separators=(",", ":")).encode("utf-8"))
    print(f"wrote {path}: {path.stat().st_size:,} bytes")


def run_api(airway_json: Path, out: Path) -> None:
    v = airway(airway_json)
    genes = [
        g
        for g, lfc, nlp in zip(v["gene"], v["lfc"], v["nlp"])
        if nlp > -math.log10(DE_PADJ) and abs(lfc) >= DE_LFC
    ]
    print(f"airway genes with padj < {DE_PADJ} and |log2 FC| >= {DE_LFC}:", len(genes))
    ids = post(
        "get_string_ids",
        {
            "identifiers": "\r".join(genes),
            "species": SPECIES,
            "limit": 1,
            "echo_query": 1,
            "caller_identity": CALLER,
        },
    )
    # One protein per gene, and one gene per protein: the first gene of the
    # table keeps a protein that two names map to.
    gene_of: dict[str, str] = {}
    string_of: dict[str, str] = {}
    for row in ids:
        gene, sid = row["queryItem"], row["stringId"]
        if gene in string_of or sid in gene_of:
            continue
        string_of[gene] = sid
        gene_of[sid] = gene
    mapped = [g for g in genes if g in string_of]
    print("mapped to STRING:", len(mapped), "not mapped:", len(genes) - len(mapped))
    time.sleep(1)
    rows = post(
        "network",
        {
            "identifiers": "\r".join(string_of[g] for g in mapped),
            "species": SPECIES,
            "required_score": REQUIRED_SCORE,
            "network_type": "functional",
            "caller_identity": CALLER,
        },
    )
    index = {g: i for i, g in enumerate(mapped)}
    seen: set[tuple[int, int]] = set()
    a: list[int] = []
    b: list[int] = []
    score: list[float] = []
    for row in rows:
        ga = gene_of.get(row["stringId_A"])
        gb = gene_of.get(row["stringId_B"])
        if ga is None or gb is None or ga == gb:
            continue
        i, j = sorted((index[ga], index[gb]))
        if (i, j) in seen:
            continue
        seen.add((i, j))
        a.append(i)
        b.append(j)
        score.append(round(float(row["score"]), 3))
    print("edges:", len(a))
    write_json(
        out / "string.json",
        {
            "version": VERSION,
            "species": SPECIES,
            "requiredScore": REQUIRED_SCORE,
            "networkType": "functional",
            "padj": DE_PADJ,
            "lfc": DE_LFC,
            "genes": mapped,
            "stringId": [string_of[g] for g in mapped],
            "edges": {"a": a, "b": b, "score": score},
        },
    )


def lines(path: Path):
    with gzip.open(path, "rt", encoding="utf-8") as f:
        next(f)
        for line in f:
            yield line.rstrip("\n")


def run_bulk(airway_json: Path, string_dir: Path, out: Path, full_out: Path) -> None:
    v = airway(airway_json)
    genes = v["gene"]
    wanted = set(genes)
    tag = f"9606.protein.%s.v{VERSION}.txt.gz"
    # Gene symbol to protein: the preferred name first, then the HGNC and
    # UniProt gene names, then the previous and alias symbols. A name that
    # points to more than one protein at a level is left out at that level.
    levels: list[dict[str, set[str]]] = [{}, {}, {}]
    for line in lines(string_dir / (tag % "info")):
        sid, name = line.split("\t")[:2]
        if name in wanted:
            levels[0].setdefault(name, set()).add(sid)
    first = {"Ensembl_HGNC_symbol", "Ensembl_HGNC", "BioMart_HUGO", "UniProt_GN_Name"}
    second = {
        "Ensembl_HGNC_prev_symbol",
        "Ensembl_HGNC_alias_symbol",
        "UniProt_GN_Synonyms",
    }
    for line in lines(string_dir / (tag % "aliases")):
        sid, alias, source = line.split("\t")
        if alias not in wanted:
            continue
        if source in first:
            levels[1].setdefault(alias, set()).add(sid)
        elif source in second:
            levels[2].setdefault(alias, set()).add(sid)
    string_of: dict[str, str] = {}
    gene_of: dict[str, str] = {}
    for level in levels:
        for gene in genes:
            if gene in string_of:
                continue
            sids = level.get(gene)
            if not sids or len(sids) != 1:
                continue
            sid = next(iter(sids))
            if sid in gene_of:
                continue
            string_of[gene] = sid
            gene_of[sid] = gene
    mapped = [g for g in genes if g in string_of]
    print("airway genes:", len(genes), "mapped to STRING:", len(mapped))
    index = {g: i for i, g in enumerate(mapped)}
    a: list[int] = []
    b: list[int] = []
    score: list[int] = []
    n_lines = 0
    for line in lines(string_dir / (tag % "links")):
        n_lines += 1
        p1, p2, s = line.split(" ")
        s = int(s)
        # Each link is listed twice, once from each end.
        if s < REQUIRED_SCORE or p1 >= p2:
            continue
        g1 = gene_of.get(p1)
        g2 = gene_of.get(p2)
        if g1 is None or g2 is None:
            continue
        a.append(index[g1])
        b.append(index[g2])
        score.append(s)
    print("links read:", n_lines, "kept:", len(a))
    padj = dict(zip(genes, v["nlp"]))
    lfc = dict(zip(genes, v["lfc"]))

    def network(keep: list[str]) -> dict:
        at = {g: k for k, g in enumerate(keep)}
        ea: list[int] = []
        eb: list[int] = []
        es: list[int] = []
        for i, j, s in zip(a, b, score):
            gi, gj = mapped[i], mapped[j]
            if gi in at and gj in at:
                ea.append(at[gi])
                eb.append(at[gj])
                es.append(s)
        return {
            "version": VERSION,
            "species": SPECIES,
            "requiredScore": REQUIRED_SCORE,
            "genes": keep,
            "lfc": [lfc[g] for g in keep],
            "edges": {"a": ea, "b": eb, "score": es},
        }

    full = network(mapped)
    write_json(full_out, full)
    print("full network: genes", len(mapped), "edges", len(full["edges"]["a"]))
    de = [g for g in mapped if padj[g] > -math.log10(SCALE_PADJ)]
    scale = network(de)
    scale["padj"] = SCALE_PADJ
    write_json(out / "string-scale.json", scale)
    print("scale network: genes", len(de), "edges", len(scale["edges"]["a"]))


def main() -> None:
    if len(sys.argv) == 4 and sys.argv[1] == "api":
        run_api(Path(sys.argv[2]), Path(sys.argv[3]))
    elif len(sys.argv) == 6 and sys.argv[1] == "bulk":
        run_bulk(
            Path(sys.argv[2]), Path(sys.argv[3]), Path(sys.argv[4]), Path(sys.argv[5])
        )
    else:
        sys.exit(
            "usage: make_string.py api <airway.json> <out_dir>\n"
            "       make_string.py bulk <airway.json> <string_dir> <out_dir> <full_out.json>"
        )


main()
