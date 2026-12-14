"""Shared base widget and binary column packing for plotomics components.

Large datasets are packed into a single contiguous ``bytes`` buffer plus a tiny
JSON schema (mirroring ``plotomics/core``'s ``BufferSchema``) instead of being
serialized as JSON. anywidget delivers the buffer to the browser as a
``DataView`` which the JS core decodes zero-copy into typed arrays.
"""

from __future__ import annotations

import math
import numbers
import warnings
from decimal import Decimal
from pathlib import Path
from typing import Any, Mapping

import anywidget
import numpy as np
import traitlets

STATIC = Path(__file__).parent / "static"

# numpy dtype -> transport dtype string understood by plotomics/core.
_DTYPE_MAP: dict[str, str] = {
    "float32": "float32",
    "float64": "float64",
    "int8": "int8",
    "int16": "int16",
    "int32": "int32",
    "uint8": "uint8",
    "uint16": "uint16",
    "uint32": "uint32",
}

# numpy dtype kinds that cannot be packed into the binary transport at all:
# object, unicode string, bytes, datetime64, timedelta64 and void/structured.
_NON_NUMERIC_KINDS = frozenset("OUSMmV")


def _ensure_numeric(arr: np.ndarray, name: str) -> np.ndarray:
    """Raise a clear, column-named error if ``arr`` is not a numeric dtype."""
    if arr.dtype.kind in _NON_NUMERIC_KINDS:
        raise ValueError(
            f"column '{name}' must be numeric; got dtype {arr.dtype.name}"
        )
    return arr


def _to_float32(values: Any, name: str) -> np.ndarray:
    """Coerce ``values`` to a ``float32`` array, with a clear error on bad dtype.

    Components use this for coordinate/weight columns so that a string or object
    column raises a helpful, column-named message instead of numpy's raw
    ``could not convert string to float`` error.
    """
    arr = np.asarray(values)
    if arr.dtype.kind in _NON_NUMERIC_KINDS:
        # pandas nullable extension dtypes (Int64/Float64/boolean) and object
        # columns of python numbers surface as kind 'O' under ``np.asarray``.
        # Try an explicit float coercion first (a clean nullable column becomes
        # float; NA/None become NaN) so these keep working on the happy path;
        # only a column that is not numeric falls through to the clear error.
        try:
            return np.asarray(values, dtype=np.float32)
        except (ValueError, TypeError):
            _ensure_numeric(arr, name)  # raises the friendly, column-named error
    return arr.astype(np.float32, copy=False)


def _to_float64(values: Any, name: str) -> np.ndarray:
    """As :func:`_to_float32`, but ``float64``.

    For counts: float32 holds every whole number only up to 2**24, so
    16,777,217 would arrive as 16,777,216. float64 holds them up to 2**53,
    as a number R sends in JSON does.
    """
    arr = np.asarray(values)
    if arr.dtype.kind in _NON_NUMERIC_KINDS:
        try:
            return np.asarray(values, dtype=np.float64)
        except (ValueError, TypeError):
            _ensure_numeric(arr, name)
    return arr.astype(np.float64, copy=False)


def _warn_nonfinite(arr: np.ndarray, name: str) -> None:
    """Emit exactly one warning if a float column carries NaN/Inf values.

    The count takes in missing values (None and NaN, which arrive here as
    NaN) and infinite ones, and the words are the ones R uses.
    """
    if arr.dtype.kind != "f":
        return
    count = int(np.count_nonzero(~np.isfinite(arr)))
    if count:
        warnings.warn(
            f"`{name}` has {count} value(s) that are missing (NA or NaN) or "
            "infinite (Inf or -Inf).",
            stacklevel=3,
        )


def _little_endian(arr: np.ndarray) -> np.ndarray:
    """``arr`` with its bytes in little-endian order, the order JS reads.

    A typed array in the browser reads the bytes in the order of the machine,
    which is little-endian on every platform a notebook runs on. A big-endian
    array, as h5py or FITS files give, keeps its own order in ``tobytes()``,
    so it is converted first. An array already in that order is not copied.
    """
    little = arr.dtype.newbyteorder("<")
    return arr if arr.dtype == little else arr.astype(little)


def _to_transport(
    arr: np.ndarray, name: str, *, warn: bool = True
) -> tuple[np.ndarray, str]:
    """Return a contiguous array + transport dtype for a single named column.

    Raises ``ValueError`` (naming the column) on a non-numeric dtype or on 64-bit
    integer values that would overflow ``int32``; warns once on NaN/Inf unless
    ``warn`` is false. Keeps the float32/float64 and small-int fast paths
    untouched. The array comes back in little-endian byte order, whatever
    order it came in.
    """
    arr = np.ascontiguousarray(arr)
    dtype = arr.dtype
    tname = dtype.name

    # Non-numeric (object/string/datetime/...) cannot be packed: fail clearly.
    if dtype.kind in _NON_NUMERIC_KINDS:
        raise ValueError(
            f"column '{name}' must be numeric; got dtype {tname}"
        )

    # Fast path: already a supported transport dtype.
    if tname in _DTYPE_MAP:
        if warn:
            _warn_nonfinite(arr, name)
        return _little_endian(arr), _DTYPE_MAP[tname]

    # 64-bit ints (and other unsupported integers) downcast to int32, but only
    # when every value fits -- silent truncation would corrupt the data.
    if np.issubdtype(dtype, np.integer):
        info = np.iinfo(np.int32)
        lo = int(arr.min()) if arr.size else 0
        hi = int(arr.max()) if arr.size else 0
        if lo < info.min or hi > info.max:
            raise ValueError(
                f"column '{name}' has integer values outside the int32 range "
                f"[{info.min}, {info.max}]; got [{lo}, {hi}]"
            )
        return _little_endian(arr.astype(np.int32, copy=False)), "int32"

    # Any other numeric dtype (e.g. float16) is transported as float32.
    arr = arr.astype(np.float32, copy=False)
    if warn:
        _warn_nonfinite(arr, name)
    return _little_endian(arr), "float32"


def pack_columns(
    numeric: Mapping[str, Any],
    *,
    equal_length: bool = True,
    quiet: Any = (),
    names: Mapping[str, str] | None = None,
) -> tuple[bytes, dict]:
    """Pack named numeric columns into one buffer and a ``BufferSchema`` dict.

    Parameters
    ----------
    numeric:
        Mapping of column name to array-like numeric values.
    equal_length:
        When ``True`` (the default), every column needs the same length, and a
        mismatch raises a ``ValueError`` that names the columns and their
        lengths. Pass ``False`` to pack columns of different lengths on purpose
        (e.g. per-node and per-edge columns share one buffer in ``network``).
    quiet:
        Names of columns whose NaN/Inf values are not warned about here,
        because the caller warns about them in its own words.
    names:
        The name a warning or an error gives a column, where the user passed
        it under another name, such as the ``matrix`` packed as ``values``.
        A column not in it goes by its own name.
    """
    names = names or {}
    converted: list[tuple[str, np.ndarray, str]] = []
    for name, values in numeric.items():
        arr, dtype = _to_transport(
            np.asarray(values), names.get(name, name), warn=name not in quiet
        )
        converted.append((name, arr, dtype))

    if equal_length and len(converted) > 1:
        sizes = {name: int(arr.size) for name, arr, _ in converted}
        if len(set(sizes.values())) > 1:
            detail = ", ".join(f"{n}={s}" for n, s in sizes.items())
            raise ValueError(
                f"columns must all have the same length; got {detail}"
            )

    buf = bytearray()
    specs: list[dict] = []
    offset = 0
    for name, arr, dtype in converted:
        raw = arr.tobytes()
        specs.append(
            {
                "name": name,
                "dtype": dtype,
                "length": int(arr.size),
                "byteOffset": offset,
            }
        )
        buf.extend(raw)
        offset += len(raw)
    return bytes(buf), {"columns": specs}


def _column(data: Any, name: str) -> Any | None:
    """Fetch a column from a DataFrame-like or mapping; ``None`` if absent.

    A plain numpy array has no named columns, so indexing it by a string key
    would silently yield ``None`` and later surface as a confusing error about
    missing x and y columns. Instead, reject it up front with an actionable
    message telling the caller to pass a DataFrame / dict of named columns.
    """
    if isinstance(data, np.ndarray):
        raise ValueError(
            "expected a pandas DataFrame or a dict of named columns, but got a "
            "plain numpy array; wrap your data with named columns "
            "(e.g. a pandas.DataFrame or a dict of arrays)."
        )
    _reject_lazy(data)
    # Ask for the name only when the frame or mapping has it: polars raises
    # its own ColumnNotFoundError for a missing column, which is none of the
    # errors a pandas frame or a dict raises. A pyarrow Table keeps the names
    # in `column_names`, and its `columns` holds the arrays.
    columns = getattr(data, "column_names", None)
    if columns is None:
        columns = getattr(data, "columns", None)
    if columns is not None and not isinstance(data, Mapping):
        try:
            if name not in list(columns):
                return None
        except (TypeError, ValueError):
            pass
    elif isinstance(data, Mapping) and name not in data:
        return None
    try:
        return data[name]
    except (KeyError, TypeError, IndexError, LookupError):
        return None


def _reject_lazy(data: Any) -> None:
    """Stop with a clear message for a polars LazyFrame.

    A LazyFrame holds a query, not its rows, so it has no column to read:
    indexing it fails, and reading its column names runs part of the query.
    Collecting it here would run the whole query once for every column, so
    the caller is asked to collect it once.
    """
    kind = type(data)
    if kind.__name__ == "LazyFrame" and kind.__module__.startswith("polars"):
        raise ValueError(
            "got a polars LazyFrame, which holds a query, not its rows; "
            "call `.collect()` on it and pass the DataFrame."
        )


_PADDING_SIDES = ("top", "right", "bottom", "left")
_PADDING_ERROR = (
    "theme['padding'] must be a number of 0 or more, or a dict of them "
    "with keys from top, right, bottom and left."
)


def _padding_number(value: Any) -> float | None:
    """``value`` as a float when it is a finite number of 0 or more, else None."""
    if isinstance(value, (bool, np.bool_)):
        return None
    if not isinstance(value, (int, float, np.integer, np.floating)):
        return None
    try:
        number = float(value)
    except OverflowError:
        # An int past the float range, such as 10**400.
        return None
    return number if math.isfinite(number) and number >= 0 else None


def _check_theme_padding(options: Mapping[str, Any]) -> dict[str, Any]:
    """Check ``options["theme"]["padding"]`` and shape it for the browser.

    The padding is the space in px between the edge of the widget and the
    plot. A number of 0 or more sets all four sides and is sent as a number.
    A dict with keys from top, right, bottom and left sets those sides and is
    sent as an object. ``None`` sends no padding. Anything else (a negative
    number, NaN, infinity, text, another key) raises the ValueError that R
    raises too.
    """
    theme = options.get("theme")
    if not isinstance(theme, Mapping) or "padding" not in theme:
        return dict(options)
    padding = theme["padding"]
    theme = dict(theme)
    if padding is None:
        del theme["padding"]
        return {**options, "theme": theme}
    if isinstance(padding, Mapping):
        sides = {k: _padding_number(v) for k, v in padding.items()}
        if (
            not sides
            or any(k not in _PADDING_SIDES for k in sides)
            or any(v is None for v in sides.values())
        ):
            raise ValueError(_PADDING_ERROR)
        theme["padding"] = sides
    else:
        number = _padding_number(padding)
        if number is None:
            raise ValueError(_PADDING_ERROR)
        theme["padding"] = number
    return {**options, "theme": theme}


def _json_plain(value: Any) -> Any:
    """``value`` with every NumPy scalar or array in it as plain Python values.

    The Jupyter kernel writes widget state with the standard ``json`` module,
    which stops at ``np.bool_``, ``np.int64`` or an array: a plot built with
    ``z_score=np.True_`` or ``vmax=m.max()`` drew in Python and failed when
    the notebook sent it. A dict, list or tuple is walked; anything else is
    kept as it is.
    """
    if isinstance(value, np.generic):
        return value.item()
    if isinstance(value, np.ndarray):
        return value.tolist()
    if isinstance(value, Mapping):
        return {k: _json_plain(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_json_plain(v) for v in value]
    return value


class PlotomicsWidget(anywidget.AnyWidget):
    """Base class for all plotomics widgets.

    The trait names match the interface of the JS adapter in ``plotomics``
    (``lib/anywidget.ts``).
    """

    # JSON side-channel: string columns + non-columnar metadata.
    data = traitlets.Dict({"columns": {}, "meta": {}}).tag(sync=True)
    """Text columns and metadata, sent to the browser as JSON."""
    # Binary numeric columns + their schema.
    buffer = traitlets.Bytes(b"").tag(sync=True)
    """Numeric columns, packed into one binary buffer."""
    schema = traitlets.Dict({"columns": []}).tag(sync=True)
    """Name, type, length and byte offset of each column in the buffer."""
    # Component options (camelCase keys, matching the TS options interface).
    options = traitlets.Dict({}).tag(sync=True)
    """Options of the plot, with the camelCase keys of the JavaScript."""
    _height = traitlets.Int(480).tag(sync=True)
    # JS -> Python: the latest selection from the component. Its shape depends on
    # the component: a list of point indices for a lasso or click selection
    # (Embedding, Volcano), or a single clicked node id (a string) or None for
    # a click selection (Network). Observe it with ``widget.observe(fn, names="selected")``.
    selected = traitlets.Any(default_value=[]).tag(sync=True)
    """The latest selection in the browser.

    A list of point indices for a selection in an Embedding or a Volcano, of
    spot rows in a Spatial map or of rows (or columns) in a Heatmap, or the id
    of the clicked node (a string), or None, in a Network. Observe it with
    ``widget.observe(fn, names="selected")``.
    """
    # JS -> Python and Python -> JS: the link messages of a plot in a link
    # group, which link_plots() passes from one widget to the others, and
    # the pages (browser frames) the widget is shown in.
    _link_out = traitlets.Any(None).tag(sync=True)
    _link_in = traitlets.Any(None).tag(sync=True)
    _link_pages = traitlets.List(traitlets.Unicode()).tag(sync=True)
    @traitlets.validate("options")
    def _validate_options(self, proposal: Any) -> dict[str, Any]:
        return _json_plain(_check_theme_padding(proposal["value"]))

    def export(self, fmt: str = "png") -> None:
        """Download the current on-screen view as ``"png"`` or ``"svg"``.

        The figure is rendered in the browser, so this method posts a message
        to the front end, which does the download. Nothing is returned to
        Python.
        """
        if fmt not in ("png", "svg"):
            raise ValueError(f"fmt must be 'png' or 'svg', got {fmt!r}")
        self.send({"plotomics": "export", "format": fmt})


def _as_list(values: Any) -> Any:
    """The values iterating ``values`` gives, as a list made in one call.

    Iterating a pandas column of text, or a pyarrow array, builds each value
    through the library's own indexing, about a microsecond apiece: 60 ms for
    60,000 labels. ``tolist()`` (numpy and pandas columns of objects or
    text), ``to_pylist()`` (pyarrow) and ``to_list()`` (polars) give the same
    values at once. Any other numpy array or pandas column keeps its own
    scalars, whose type and text can differ from those of a Python value (a
    float32 0.1 reads "0.1", the Python float "0.10000000149011612"), so it is
    returned as it is, and so is anything else.
    """
    if isinstance(values, (list, tuple)):
        return values
    if isinstance(values, np.ndarray):
        if values.ndim == 1 and values.dtype.kind == "O":
            return values.tolist()
        return values
    module = type(values).__module__
    if (
        module.startswith("pandas")
        and getattr(getattr(values, "dtype", None), "kind", None) == "O"
        and hasattr(values, "tolist")
    ):
        return values.tolist()
    if module.startswith("pyarrow") and hasattr(values, "to_pylist"):
        return values.to_pylist()
    if module.startswith("polars") and hasattr(values, "to_list"):
        return values.to_list()
    return values


def _text_or_none(values: Any) -> list[str | None]:
    """Text of each value, with a missing value (None, NaN, pandas NA) as None.

    ``str(v)`` turns a missing value into the text "None", "nan" or "<NA>",
    which the browser would show as a real label or category. None crosses as
    JSON null, which the components read as missing.
    """
    out: list[str | None] = []
    for v in _as_list(values):
        # Text stays as it is, as str() would give it back.
        if type(v) is str:
            out.append(v)
            continue
        # A pyarrow value, null included, as the Python value it holds.
        if hasattr(v, "as_py"):
            v = v.as_py()
        missing = (
            v is None
            or type(v).__name__ in ("NAType", "NaTType")
            or (isinstance(v, (float, np.floating)) and bool(np.isnan(v)))
        )
        out.append(None if missing else str(v))
    return out


def _na_text(values: Any) -> str:
    """Values joined for an error message, a missing one written NA as in R."""
    return ", ".join("NA" if v is None else str(v) for v in values)


def _not_in(values: Any, allowed: Any) -> list[str | None]:
    """The distinct values not in ``allowed``, in order of first appearance.

    As R's ``setdiff(unique(values), allowed)``: a missing value (None) is
    listed too when ``allowed`` has no None.
    """
    allowed = set(allowed)
    return [v for v in dict.fromkeys(values) if v not in allowed]


def _keyed_colors(colors: Any, levels: Any) -> dict[str | None, str] | None:
    """Colours keyed by level, or None when they go by position.

    A dict is keyed, and so is a pandas Series whose index names a level.
    A list, a Series with the default row-number index, or a Series whose
    index names no level (row numbers, as left by filtering) goes by
    position. The default index stays by position even when the levels are
    numbers such as 1, 2 and 3. A missing key (None) stays None, so it can
    name a missing level.
    """
    keyed = None
    if isinstance(colors, Mapping):
        keyed = dict(colors.items())
    elif hasattr(colors, "to_dict") and hasattr(colors, "index"):
        index = [str(k) for k in colors.index]
        default_index = type(colors.index).__name__ == "RangeIndex"
        if not default_index and set(index) & set(levels):
            keyed = dict(zip(index, colors.tolist()))
    if keyed is None:
        return None
    return {(None if k is None else str(k)): str(v) for k, v in keyed.items()}


def _level_colors(
    colors: Any, levels: Any, owner: str, noun: str = "level(s)"
) -> list[str]:
    """Colours in the order of the levels, as R's ``bv_level_colors()``.

    The browser gives level i the colour i. Colours keyed by level (see
    :func:`_keyed_colors`) are put in level order by name, so they colour
    the right levels whatever their order; each level needs a colour, and a
    key that is no level is not used. Other colours are taken in the order
    given. ``owner`` and ``noun`` name the colours and the levels in the
    error, as in "annotation 'grade' has no colour for level(s): high".
    """
    keyed = _keyed_colors(colors, levels)
    if keyed is not None:
        missing = [lv for lv in levels if lv not in keyed]
        if missing:
            raise ValueError(
                f"{owner} has no colour for {noun}: " + _na_text(missing[:5])
            )
        return [keyed[lv] for lv in levels]
    return [str(c) for c in colors]


def _category_levels(values: Any) -> list[str] | None:
    """The level order a categorical column states, or None when it states none.

    A pandas Categorical states its levels, unused ones included, as an R
    factor does. A polars Categorical states none: its ``categories`` list
    every string any Categorical in the session has seen, so its values are
    read as text, in order of appearance. A polars Enum states its own.
    """
    dtype = getattr(values, "dtype", None)
    cats = getattr(dtype, "categories", None)
    if cats is None:
        return None
    if type(dtype).__name__ == "Categorical" and type(dtype).__module__.startswith(
        "polars"
    ):
        return None
    return [str(v) for v in cats]


def _numeric_values(values: Any, dtype: Any = np.float32) -> np.ndarray | None:
    """A colour column as float32 when it holds numbers, else None.

    A missing value (None, NaN, pandas NA) does not decide the type, so a
    numeric column that starts with None stays numeric, with NaN for each
    missing value. Text, or a Categorical, gives None.
    """
    if getattr(getattr(values, "dtype", None), "categories", None) is not None:
        return None
    arr = np.asarray(values)
    if arr.dtype.kind == "b":
        return None
    if np.issubdtype(arr.dtype, np.number):
        return arr.astype(dtype)
    present = [v for v in _text_or_none(arr.tolist()) if v is not None]
    if not present:
        return None
    out = []
    for v in arr.tolist():
        if _text_or_none([v])[0] is None:
            out.append(np.nan)
        elif isinstance(v, (int, float, np.number)) and not isinstance(v, bool):
            out.append(float(v))
        else:
            return None
    return np.asarray(out, dtype=dtype)


def _as_matrix(matrix: Any) -> tuple[np.ndarray, list | None, list | None]:
    """Coerce a matrix to a 2-D float32 array, with labels from a DataFrame.

    Returns ``(array, row_labels_or_None, col_labels_or_None)``. A DataFrame
    is read through ``to_numpy`` with NA as NaN, so nullable ``Int64`` and
    ``Float64`` columns with a missing value work. Anything else, a nested
    list included, goes through ``np.asarray``.
    """
    _reject_lazy(matrix)
    # A list has an ``index`` method too, so a frame needs ``columns`` as well.
    is_frame = hasattr(matrix, "index") and hasattr(matrix, "columns")
    if is_frame:
        # Dates and durations convert to large numbers without complaint;
        # R rejects them, so Python does too.
        kinds = {getattr(dt, "kind", "") for dt in getattr(matrix, "dtypes", [])}
        if kinds & {"m", "M"}:
            raise ValueError("`matrix` must be numeric; it has a date column.")
    try:
        if is_frame:
            try:
                arr = matrix.to_numpy(dtype=np.float32, na_value=np.nan)
            except (AttributeError, TypeError):
                # A frame-like object without pandas' to_numpy keywords.
                arr = np.asarray(getattr(matrix, "values", matrix), dtype=np.float32)
            return arr, list(matrix.index), list(matrix.columns)
        return np.asarray(matrix, dtype=np.float32), None, None
    except (TypeError, ValueError) as err:
        if "inhomogeneous" in str(err):
            raise ValueError(
                "`matrix` rows must all have the same length."
            ) from None
        raise ValueError("`matrix` must be numeric.") from None


def _check_labels(labels: Any, n: int, name: str) -> list[str | None] | None:
    """Labels as text, checked to have one entry per row or column.

    A missing label (None, NaN, pandas NA) is None, which crosses as null, as
    R sends an NA row or column name; the browser draws no text for it.
    """
    if labels is None:
        return None
    out = _text_or_none(labels)
    if len(out) != n:
        raise ValueError(f"`{name}` has {len(out)} entries; expected {n}.")
    return out


def _require_flag(value: Any, name: str) -> bool:
    """``value`` as one plain ``bool``, or a clear error, as R checks it.

    A numpy bool and a 0-d array of one count. Anything else, ``None``, a
    number, a string or a longer array, stops with the message R gives.
    """
    if isinstance(value, np.ndarray) and value.ndim == 0:
        value = value.item()
    if not isinstance(value, (bool, np.bool_)):
        raise ValueError(f"`{name}` must be a single true or false value.")
    return bool(value)


def _check_choice(value: Any, name: str, choices: tuple[str, ...]) -> str:
    """Stop with a clear message when ``value`` is not one of ``choices``.

    The browser cannot draw an unknown colormap or mode and would leave the
    widget blank, so the wrappers check every choice the way R's
    ``match.arg`` does.
    """
    if value not in choices:
        listed = ", ".join(repr(c) for c in choices)
        raise ValueError(f"`{name}` must be one of {listed}; got {value!r}.")
    return value


def _positive_cap(value: Any, name: str) -> float | None:
    """A size cap as the browser takes it: a positive number, or None.

    Any real number above zero that is not a bool is taken: int, float,
    Fraction, Decimal, a numpy scalar, or a numpy array of one value with no
    dimensions. None and infinity turn the cap off and are sent as None,
    since JSON has no infinity. NaN, zero, negative and complex numbers,
    strings, bools and sequences stop with the message R gives.
    """
    if value is None:
        return None
    if isinstance(value, np.ndarray) and value.ndim == 0:
        value = value.item()
    out = math.nan
    # numpy registers its integer and floating scalars as numbers.Real, and
    # leaves out its complex ones.
    if isinstance(value, (numbers.Real, Decimal)) and not isinstance(
        value, (bool, np.bool_)
    ):
        try:
            out = float(value)
        except (TypeError, ValueError, OverflowError):
            out = math.nan
    if not out > 0:
        raise ValueError(f"`{name}` has to be a single positive number.")
    return out if math.isfinite(out) else None


def _check_title(value: Any, name: str) -> str | None:
    """A title text: a single string, or None for none.

    None, NaN and pandas NA give None, as NA does in R. Anything else
    raises the ValueError R raises too.
    """
    if value is None or type(value).__name__ == "NAType":
        return None
    if isinstance(value, (float, np.floating)) and math.isnan(value):
        return None
    if not isinstance(value, str):
        raise ValueError(f"`{name}` has to be a single string, or None.")
    return str(value)


def _titles(
    options: dict[str, Any],
    title: Any = None,
    subtitle: Any = None,
    caption: Any = None,
) -> dict[str, Any]:
    """``options`` with the title, the subtitle and the caption given.

    Each is checked by :func:`_check_title` and sent as the option of the
    same name, which every plot draws.
    """
    texts = {"title": title, "subtitle": subtitle, "caption": caption}
    for name, value in texts.items():
        text = _check_title(value, name)
        if text is not None:
            options[name] = text
    return options


def _check_legend_position(value: Any) -> str:
    """Stop with a clear message when ``value`` is not a legend position.

    The matrix plots put their legend at ``"right"``, ``"top"``,
    ``"bottom"`` or nowhere (``"none"``); the browser would guess for any
    other value.
    """
    if not isinstance(value, str) or value not in ("right", "top", "bottom", "none"):
        raise ValueError(
            '`legend_position` has to be one of "right", "top", "bottom" or "none".'
        )
    return value
