import warnings

import numpy as np
import pytest

from plotomics import Upset


def make_args():
    """Three intersections over two sets: A only, B only, A and B."""
    data = {"size": [40, 25, 12]}
    membership = np.array([[1, 0], [0, 1], [1, 1]])
    return data, membership


def test_upset_flattens_membership_row_major():
    data, membership = make_args()
    w = Upset(data, sets=["A", "B"], membership=membership)

    meta = w.data["meta"]
    assert meta["sets"] == ["A", "B"]
    # The component indexes membership as intersection * nSets + set. Getting
    # this order wrong silently pairs each bar with the wrong dot column.
    assert meta["membership"] == [1, 0, 0, 1, 1, 1]
    for i in range(3):
        assert meta["membership"][i * 2:(i + 1) * 2] == membership[i].tolist()


def test_upset_packs_sizes_as_float64():
    data, membership = make_args()
    w = Upset(data, sets=["A", "B"], membership=membership)

    specs = {c["name"]: c for c in w.schema["columns"]}
    assert specs["size"]["dtype"] == "float64"
    assert specs["size"]["length"] == 3
    assert np.frombuffer(w.buffer, dtype=np.float64).tolist() == [40.0, 25.0, 12.0]


def test_upset_sends_a_count_past_2_to_the_24_exactly():
    # float32 rounds 16,777,217 to 16,777,216; R sends the exact number.
    data = {"size": [16_777_217, 3]}
    w = Upset(data, sets=["A", "B"], membership=[[1, 0], [0, 1]])
    spec = w.schema["columns"][0]
    sizes = np.frombuffer(w.buffer, dtype=spec["dtype"], count=spec["length"])
    assert sizes.tolist() == [16_777_217, 3]


def test_upset_accepts_boolean_membership():
    data, _ = make_args()
    m = np.array([[True, False], [False, True], [True, True]])
    w = Upset(data, sets=["A", "B"], membership=m)
    assert w.data["meta"]["membership"] == [1, 0, 0, 1, 1, 1]


def test_upset_reads_any_membership_value_other_than_0_as_a_member():
    # Before the fix 0.5 became 0 and 2 stayed 2, which drew no dot.
    data = {"size": [3, 2, 1]}
    m = np.array([[2, 0], [0.5, np.nan], [True, 1]], dtype=object)
    w = Upset(data, sets=["A", "B"], membership=m)
    assert w.data["meta"]["membership"] == [1, 0, 1, 0, 1, 1]
    w = Upset(data, sets=["A", "B"], membership=[[2, 0], [0.5, None], [1, 1]])
    assert w.data["meta"]["membership"] == [1, 0, 1, 0, 1, 1]
    with pytest.raises(ValueError, match="boolean or numeric array"):
        Upset({"size": [1]}, sets=["A"], membership=[["x"]])


def test_upset_stops_on_sizes_below_0():
    data, membership = make_args()
    with pytest.raises(ValueError, match="`size` has to be 0 or more; found 1"):
        Upset({"size": [40, -3, 12]}, sets=["A", "B"], membership=membership)
    with pytest.raises(ValueError, match="`set_sizes` has to be 0 or more"):
        Upset(data, sets=["A", "B"], membership=membership, set_sizes=[5, -1])


def test_upset_sends_a_missing_set_name_as_null():
    # Before the fix a missing name was sent as the text "None"; R sends
    # null, which the plot reads "NA".
    data, membership = make_args()
    w = Upset(data, sets=["A", None], membership=membership)
    assert w.data["meta"]["sets"] == ["A", None]
    w = Upset(data, sets=np.array(["A", np.nan], dtype=object), membership=membership)
    assert w.data["meta"]["sets"] == ["A", None]


def test_upset_show_counts():
    data, membership = make_args()
    assert Upset(data, sets=["A", "B"], membership=membership).options[
        "showCounts"
    ] is True
    w = Upset(data, sets=["A", "B"], membership=membership, show_counts=False)
    assert w.options["showCounts"] is False
    with pytest.raises(ValueError, match="`show_counts` .*single true or false"):
        Upset(data, sets=["A", "B"], membership=membership, show_counts=1)


def test_upset_set_sizes_and_total():
    data, membership = make_args()
    w = Upset(data, sets=["A", "B"], membership=membership,
              set_sizes=[52, 37], total=77)
    assert w.data["meta"]["setSizes"] == [52.0, 37.0]
    assert w.data["meta"]["total"] == 77.0


def test_upset_omits_optional_meta_when_absent():
    data, membership = make_args()
    w = Upset(data, sets=["A", "B"], membership=membership)
    assert "setSizes" not in w.data["meta"]
    assert "total" not in w.data["meta"]


def test_upset_options_passthrough():
    data, membership = make_args()
    w = Upset(data, sets=["A", "B"], membership=membership, bar_fraction=0.4,
              show_set_sizes=False, dot_radius=3.0, bar_color="#123456",
              empty_dot_color="#eee", y_label="shared drivers",
              theme={"foreground": "#fff"})
    assert w.options["barFraction"] == 0.4
    assert w.options["showSetSizes"] is False
    assert w.options["dotRadius"] == 3.0
    assert w.options["barColor"] == "#123456"
    assert w.options["emptyDotColor"] == "#eee"
    assert w.options["yLabel"] == "shared drivers"
    assert w.options["theme"] == {"foreground": "#fff"}


def test_upset_defaults():
    data, membership = make_args()
    w = Upset(data, sets=["A", "B"], membership=membership)
    assert w.options["barFraction"] == 0.55
    assert w.options["showSetSizes"] is True
    assert w.options["yLabel"] == "intersection size"
    assert "barColor" not in w.options


def test_upset_validates_its_input():
    data, membership = make_args()

    with pytest.raises(ValueError, match="`size` column"):
        Upset({"n": [1, 2, 3]}, sets=["A", "B"], membership=membership)
    with pytest.raises(ValueError, match="at least one row"):
        Upset({"size": []}, sets=["A", "B"], membership=np.zeros((0, 2)))
    with pytest.raises(ValueError, match="at least one set"):
        Upset(data, sets=[], membership=membership)
    with pytest.raises(ValueError, match="one row per intersection"):
        Upset(data, sets=["A", "B"], membership=membership[:2])
    with pytest.raises(ValueError, match="one column per set"):
        Upset(data, sets=["A", "B", "C"], membership=membership)
    with pytest.raises(ValueError, match="one entry per set"):
        Upset(data, sets=["A", "B"], membership=membership, set_sizes=[1])


def test_upset_intersections_matches_r():
    import pandas as pd

    from plotomics import upset_intersections

    # R: upset_intersections(m) on the same table, NA counted as not in A.
    m = pd.DataFrame({
        "A": pd.array([True, True, False, True, None, False, True, False],
                      dtype="boolean"),
        "B": [True, False, True, False, True, False, True, True],
        "C": [0, 0, 1, 0, 0, 0, 1, 2],
    })
    r = upset_intersections(m)
    assert r["size"].tolist() == [2, 2, 1, 1, 1]
    assert r["membership"].astype(int).tolist() == [
        [0, 1, 1], [1, 0, 0], [0, 1, 0], [1, 1, 0], [1, 1, 1],
    ]
    assert r["sets"] == ["A", "B", "C"]
    assert r["set_sizes"].tolist() == [4, 5, 3]
    assert r["total"] == 8
    with pytest.warns(UserWarning, match="Kept the 2 largest of 5"):
        top = upset_intersections(m, max_n=2)
    assert top["size"].tolist() == [2, 2]
    assert top["membership"].astype(int).tolist() == [[0, 1, 1], [1, 0, 0]]
    # The result plugs into Upset.
    w = Upset({"size": r["size"]}, sets=r["sets"], membership=r["membership"],
              set_sizes=r["set_sizes"], total=r["total"])
    assert w.data["meta"]["membership"][:3] == [0, 1, 1]


def test_upset_intersections_keeps_the_40_largest_by_default():
    import itertools

    from plotomics import upset_intersections

    # 6 sets give 63 combinations; every element is in exactly one of them.
    combos = [c for c in itertools.product([0, 1], repeat=6) if any(c)]
    rows = [c for k, c in enumerate(combos) for _ in range(k + 1)]
    m = {name: [r[j] for r in rows] for j, name in enumerate("ABCDEF")}
    with pytest.warns(UserWarning, match="Kept the 40 largest of 63"):
        r = upset_intersections(m)
    assert r["size"].size == 40
    assert r["size"][0] == 63
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        assert upset_intersections(m, max_n=None)["size"].size == 63
        small = {k: v[:10] for k, v in m.items()}
        upset_intersections(small)
    for bad in (0, 1.5, "3", True):
        with pytest.raises(ValueError, match="`max_n` has to be None"):
            upset_intersections(m, max_n=bad)


def test_upset_intersections_with_no_element_in_any_set():
    from plotomics import upset_intersections

    r = upset_intersections({"A": [False, False], "B": [0, 0]})
    assert r["size"].tolist() == []
    assert r["membership"].shape == (0, 2)
    assert r["total"] == 2


def test_upset_intersections_needs_set_names():
    from plotomics import upset_intersections

    with pytest.raises(ValueError, match="column names naming the sets"):
        upset_intersections(np.array([[1, 0], [0, 1]]))


def test_upset_intersections_keeps_the_largest_sets():
    from plotomics import upset_intersections

    # Sizes: A 3, B 1, C 3, D 2. The two largest are A and C, in column
    # order; B and D are left out, and the intersections are counted over
    # A and C alone.
    m = {
        "A": [1, 1, 1, 0, 0, 0],
        "B": [1, 0, 0, 0, 0, 0],
        "C": [0, 1, 1, 1, 0, 0],
        "D": [0, 0, 0, 1, 1, 0],
    }
    with pytest.warns(UserWarning, match="Kept the 2 largest of 4 sets"):
        r = upset_intersections(m, max_sets=2)
    assert r["sets"] == ["A", "C"]
    assert r["set_sizes"].tolist() == [3, 3]
    # {A}: element 1 (also in B); {A, C}: elements 2 and 3; {C}: element 4
    # (also in D). Element 5, in D alone, has no kept set.
    assert r["size"].tolist() == [2, 1, 1]
    assert r["membership"].astype(int).tolist() == [[1, 1], [0, 1], [1, 0]]
    assert r["total"] == 6
    # A tie keeps the earlier column: A and C are both 3, so one set keeps A.
    with pytest.warns(UserWarning, match="Kept the 1 largest of 4 sets"):
        assert upset_intersections(m, max_sets=1)["sets"] == ["A"]
    # As many sets as given, or None, keep every set without a warning.
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        assert upset_intersections(m, max_sets=4)["sets"] == ["A", "B", "C", "D"]
        assert len(upset_intersections(m, max_sets=None)["sets"]) == 4
    for bad in (0, 1.5, "3", True, float("inf"), float("nan")):
        with pytest.raises(ValueError, match="`max_sets` has to be None"):
            upset_intersections(m, max_sets=bad)
