"""Kataegis foci among the single base substitutions of a tumour.

Plain Python with no import from the package, so the script that builds
the demo data can load this file on its own.
"""

from __future__ import annotations

from typing import Any

_NAMED = {"X": 23.0, "Y": 24.0, "M": 25.0}


def _key(name: Any) -> str:
    """A chromosome name as it is looked up: no "chr", upper case, M for MT."""
    if name is None:
        return ""
    k = str(name).strip()
    if k[:3].lower() == "chr":
        k = k[3:]
    k = k.upper()
    return "M" if k == "MT" else k


def _rank(key: str) -> tuple[int, float, str]:
    """The order of a chromosome: 1 to 22, X, Y, M, then the others by name."""
    if key.isdigit():
        return (0, float(key), key)
    if key in _NAMED:
        return (0, _NAMED[key], key)
    return (1, 0.0, key)


def _whole(v: float) -> int | float:
    return int(v) if float(v).is_integer() else float(v)


def kataegis_foci(
    chroms: list[Any],
    starts: Any,
    min_snvs: int = 6,
    max_distance: float = 1000.0,
) -> dict[str, list]:
    """Runs of ``min_snvs`` or more substitutions on one chromosome whose
    mean distance to the next is ``max_distance`` bp or less.

    The rule that ``rainfallPlot()`` of the R package maftools documents
    (``detect_kataegis_chr()`` in maftools 2.28): a window of ``min_snvs``
    consecutive substitutions moves along each chromosome until their mean
    distance is ``max_distance`` or less; it then takes in the next while
    the mean stays there, and the substitutions in it make one focus. The
    window starts again with the ``min_snvs`` substitutions after the focus.
    """
    keys = [_key(c) for c in chroms]
    order = sorted(range(len(keys)), key=lambda i: (*_rank(keys[i]), float(starts[i])))
    out: dict[str, list] = {
        "chrom": [],
        "start": [],
        "end": [],
        "size": [],
        "snvs": [],
        "mean_distance": [],
    }
    k = 0
    while k < len(order):
        j = k
        while j < len(order) and keys[order[j]] == keys[order[k]]:
            j += 1
        idx = order[k:j]
        p = [float(starts[i]) for i in idx]
        n = len(p)
        s, e = 0, min_snvs - 1
        while e < n:
            if (p[e] - p[s]) / (e - s) > max_distance:
                s += 1
                e += 1
                continue
            while e + 1 < n and (p[e + 1] - p[s]) / (e + 1 - s) <= max_distance:
                e += 1
            size = p[e] - p[s]
            out["chrom"].append(chroms[idx[0]])
            out["start"].append(_whole(p[s]))
            out["end"].append(_whole(p[e]))
            out["size"].append(_whole(size))
            out["snvs"].append(e - s + 1)
            out["mean_distance"].append(size / (e - s))
            s = e + 1
            e = s + min_snvs - 1
        k = j
    return out


def _size_text(bp: float) -> str:
    if bp < 1000:
        return f"{bp:.0f} bp"
    if bp < 1e6:
        return f"{bp / 1e3:.1f} kb"
    return f"{bp / 1e6:.1f} Mb"


def kataegis_regions(foci: dict[str, list]) -> dict[str, list]:
    """The foci as the regions of the genome plot, the focus with the most
    substitutions first so that its label goes first."""
    order = sorted(range(len(foci["snvs"])), key=lambda i: -foci["snvs"][i])
    return {
        "regionChrom": [str(foci["chrom"][i]) for i in order],
        "regionStart": [foci["start"][i] for i in order],
        "regionEnd": [foci["end"][i] for i in order],
        "regionText": [
            f"chr{_key(foci['chrom'][i])}, {_size_text(foci['size'][i])}" for i in order
        ],
    }
