"""Checks on the docs: the README, the docstring examples and the reference."""

import ast
import doctest
import importlib.util
import re
import sys
import types
from importlib.metadata import requires
from pathlib import Path

import pytest

import plotomics

README = Path(__file__).resolve().parents[1] / "README.md"
DOCS = Path(__file__).resolve().parents[1] / "docs"


def _code_blocks(text: str, lang: str) -> list[str]:
    return re.findall(rf"```{lang}\n(.*?)```", text, flags=re.DOTALL)


def test_readme_names_classes_not_modules():
    # `igv()` names a module in Python; calling it raises TypeError. The
    # README names the classes.
    text = README.read_text(encoding="utf-8")
    for name in sorted(set(re.findall(r"`([A-Za-z_]\w*)(?:\(\))?`", text))):
        obj = getattr(plotomics, name, None)
        assert not isinstance(obj, types.ModuleType), (
            f"the README names `{name}`, which is a module of plotomics"
        )


def test_readme_installs_what_its_code_imports():
    text = README.read_text(encoding="utf-8")
    shipped = {"plotomics"}
    for req in requires("plotomics") or []:
        if "extra ==" not in req:
            shipped.add(re.split(r"[\s;<>=!~\[]", req, maxsplit=1)[0].lower())
    installed = set()
    for line in re.findall(r"pip install ([^\n`]+)", text):
        installed |= {w.lower() for w in line.split() if not w.startswith("-")}
    imported = set()
    for block in _code_blocks(text, "python"):
        for node in ast.walk(ast.parse(block)):
            if isinstance(node, ast.Import):
                imported |= {a.name.split(".")[0] for a in node.names}
            elif isinstance(node, ast.ImportFrom) and node.module:
                imported.add(node.module.split(".")[0])
    missing = sorted(
        m
        for m in imported - set(sys.stdlib_module_names)
        if m.lower() not in shipped | installed
    )
    assert missing == [], f"the README imports {missing} but never installs them"


def test_spatial_example_builds_its_own_image():
    # The example draws its own image. A file such as tissue.png, which no
    # one has, would leave the browser with a blank background.
    finder = doctest.DocTestFinder(recurse=False)
    (test,) = finder.find(
        plotomics.Spatial, "Spatial", globs={"Spatial": plotomics.Spatial}
    )
    result = doctest.DocTestRunner().run(test, clear_globs=False)
    assert result.failed == 0
    widget = test.globs.get("w")
    assert isinstance(widget, plotomics.Spatial), "the example builds no widget"
    assert widget.data["meta"]["image"].startswith("data:image/svg+xml,")


def _load_reference_script():
    # docs/_reference.py is a script, not a module of the package.
    spec = importlib.util.spec_from_file_location("_reference", DOCS / "_reference.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _quarto_config() -> dict:
    if not (DOCS / "_quarto.yml").exists():
        pytest.skip("the docs site is not in the sdist")
    yaml = pytest.importorskip("yaml")
    return yaml.safe_load((DOCS / "_quarto.yml").read_text(encoding="utf-8"))


def _reference_entries() -> list[str]:
    sections = _quarto_config()["quartodoc"]["sections"]
    return [name for section in sections for name in section["contents"]]


def test_reference_lists_every_export():
    entries = _reference_entries()
    assert sorted(set(plotomics.__all__) - set(entries)) == []
    for name in entries:
        obj = plotomics
        for part in name.split("."):
            obj = getattr(obj, part, None)
        assert obj is not None, f"the reference lists {name}, which plotomics lacks"


def test_reference_entries_have_examples():
    # Each reference page shows a plot drawn from real data, kept in
    # docs/examples/_<name>.qmd.
    entries = set(_reference_entries())
    examples = {p.stem[1:] for p in (DOCS / "examples").glob("_*.qmd")}
    assert sorted(entries - examples) == []
    assert sorted(examples - entries) == []


def test_reference_pages_link_and_include(tmp_path, monkeypatch):
    # The pages quartodoc writes, after docs/_reference.py edits them: each
    # has its example, no Sphinx role is left as text, and every link goes
    # to an anchor that the rendered page keeps. The anchor of a page title
    # is not one of them: Quarto drops it.
    pytest.importorskip("quartodoc")
    reference = _load_reference_script()
    config = _quarto_config()
    config["quartodoc"]["dir"] = str(tmp_path / "reference")
    config["quartodoc"]["sidebar"] = str(tmp_path / "reference" / "_sidebar.yml")
    monkeypatch.chdir(tmp_path)
    reference.Builder.from_quarto_config(config).build()
    monkeypatch.setattr(reference, "REFERENCE", tmp_path / "reference")

    pages = reference._pages()
    built = {}
    for path in (tmp_path / "reference").glob("*.qmd"):
        text = path.read_text(encoding="utf-8")
        built[path.stem] = reference.edit_page(text, path.stem, pages)

    assert sorted(set(_reference_entries()) - set(built)) == []
    anchors = {
        stem: reference.section_anchors(text, stem) for stem, text in built.items()
    }
    for stem, text in built.items():
        assert not re.search(r":(class|func|meth|attr):`", text), stem
        if stem != "index":
            assert f"{{{{< include ../examples/_{stem}.qmd >}}}}" in text, stem
            assert "\n## Examples" not in text, stem
        for page, anchor in re.findall(r"\]\(([\w.]+)\.qmd#([\w.]+)\)", text):
            assert anchor in anchors.get(page, set()), (
                f"{stem} links to {page}#{anchor}"
            )
        for anchor in re.findall(r"\]\(#([\w.]+)\)", text):
            assert anchor in anchors[stem], f"{stem} links to its own #{anchor}"
