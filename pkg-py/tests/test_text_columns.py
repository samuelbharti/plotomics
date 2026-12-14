"""Text columns read in one call, with the same result as reading each value."""

from __future__ import annotations

from decimal import Decimal

import numpy as np
import pandas as pd
import pytest

from plotomics._base import _as_list, _text_or_none


def _one_by_one(values):
    """The text of each value, read one value at a time."""
    out = []
    for v in values:
        if hasattr(v, "as_py"):
            v = v.as_py()
        missing = (
            v is None
            or type(v).__name__ in ("NAType", "NaTType")
            or (isinstance(v, (float, np.floating)) and bool(np.isnan(v)))
        )
        out.append(None if missing else str(v))
    return out


def _columns():
    cols = {
        "list": ["a", None, float("nan"), 1, 2.5, np.float32(0.1), pd.NA, True],
        "decimal": [Decimal("1.10"), None],
        "numpy object": np.array(["a", None, np.nan, 3, 1.5], dtype=object),
        "numpy text": np.array(["a", "bb"]),
        "numpy float32": np.array([0.1, np.nan, 2], dtype=np.float32),
        "numpy int": np.array([1, 2, 3]),
        "pandas str": pd.Series(["a", None, "c"]),
        "pandas object": pd.Series(["a", None, 1, 2.5], dtype=object),
        "pandas string": pd.Series(["a", None], dtype="string[python]"),
        "pandas category": pd.Series(["a", None, "b"], dtype="category"),
        "pandas Int64": pd.Series([1, None, 3], dtype="Int64"),
        "pandas Float64": pd.Series([1.5, None], dtype="Float64"),
        "pandas boolean": pd.Series([True, None], dtype="boolean"),
        "pandas float32": pd.Series([0.1, None], dtype="float32"),
        "pandas Float32": pd.Series([0.1, None], dtype="Float32"),
        "pandas datetime": pd.Series(pd.to_datetime(["2020-01-01", None])),
        "pandas index": pd.Index(["a", None]),
    }
    try:
        import polars as pl
    except ImportError:
        pass
    else:
        cols["polars str"] = pl.Series(["a", None, "c"])
        cols["polars float"] = pl.Series([1.5, None, float("nan")])
    try:
        import pyarrow as pa
    except ImportError:
        pass
    else:
        cols["pyarrow"] = pa.array(["a", None, "c"])
        cols["pyarrow chunked"] = pa.chunked_array([["a", None], ["c"]])
    return cols


@pytest.mark.parametrize("name", list(_columns()))
def test_text_or_none_reads_a_column_as_one_value_at_a_time(name):
    values = _columns()[name]
    assert _text_or_none(values) == _one_by_one(values)


def test_a_pandas_text_column_is_read_in_one_call(monkeypatch):
    # Reading a pandas text column one value at a time costs about a
    # microsecond a value; the column is read with tolist() instead.
    col = pd.Series(["a", None, "c"] * 10)
    kind = type(col.array)

    def no_iteration(self):
        raise AssertionError("read one value at a time")

    monkeypatch.setattr(kind, "__iter__", no_iteration)
    assert _text_or_none(col) == ["a", None, "c"] * 10
    assert _as_list(col) == col.tolist()


def test_a_numeric_numpy_array_keeps_its_own_values():
    # float32 0.1 reads "0.1"; as a Python float it would read
    # "0.10000000149011612".
    arr = np.array([0.1], dtype=np.float32)
    assert _as_list(arr) is arr
    assert _text_or_none(arr) == ["0.1"]
