"""Write the reference pages in reference/ from the docstrings.

quartodoc writes one page per class or function, grouped as in _quarto.yml.
This script then edits each page:

- The example in examples/_<name>.qmd goes under the description, where it
  runs with real data and draws its plot. It takes the place of the
  examples of the docstring, which stay for help() and the doctests.
- The Sphinx roles of the docstrings, such as :class:`~plotomics.Km`,
  become links to the page of that class or function.
- A link keeps its anchor only when the rendered page has it. Quarto moves
  the title of a page into the title block and drops its anchor, so a link
  to a class or function names the page alone. quartodoc links each row of
  an attribute table to an anchor, and only methods get a section, so the
  name of an attribute stays as text.

Run it from any folder before `quarto render`:

    python _reference.py
"""

from __future__ import annotations

import os
import re
from pathlib import Path

from quartodoc import Builder

HERE = Path(__file__).resolve().parent
REFERENCE = HERE / "reference"
EXAMPLES = HERE / "examples"

ROLE = re.compile(r":(class|func|meth|attr):`~?(?:plotomics\.)?([\w.]+)`")
SECTION = re.compile(r"^## .*$", re.MULTILINE)
ANCHOR = re.compile(r"\{ #([\w.]+) \}")
TITLE_LINK = re.compile(r"\]\(([\w.]+)\.qmd#plotomics\.\1\)")
LOCAL_LINK = re.compile(r"\[([^\]]+)\]\(#([\w.]+)\)")


def _pages() -> dict[str, str]:
    """The reference page of each name: ``memo_sort`` is on
    ``oncoplot.memo_sort.qmd``, ``Km`` on ``Km.qmd``."""
    return {p.stem.split(".")[-1]: p.stem for p in REFERENCE.glob("*.qmd")}


def _role_link(match: re.Match, pages: dict[str, str]) -> str:
    role, name = match.groups()
    first, _, member = name.partition(".")
    text = name.split(".")[-1] + ("()" if role in ("func", "meth") else "")
    page = pages.get(first)
    if page is None:
        return f"`{text}`"
    anchor = f"#plotomics.{page}.{member}" if member else ""
    return f"[`{text}`]({page}.qmd{anchor})"


def section_anchors(text: str, name: str) -> set[str]:
    """The anchors of the page ``name`` that Quarto keeps: every one but
    the anchor of the title."""
    return set(ANCHOR.findall(text)) - {f"plotomics.{name}"}


def _fix_anchors(text: str, name: str) -> str:
    """``text`` with no link to an anchor that the rendered site lacks."""
    text = TITLE_LINK.sub(r"](\1.qmd)", text)
    kept = section_anchors(text, name)
    return LOCAL_LINK.sub(
        lambda m: m.group(0) if m.group(2) in kept else m.group(1), text
    )


def _drop_section(text: str, title: str) -> str:
    """``text`` without its ``## title`` section."""
    heads = list(SECTION.finditer(text))
    for k, head in enumerate(heads):
        if head.group(0).startswith(f"## {title} "):
            end = heads[k + 1].start() if k + 1 < len(heads) else len(text)
            return text[: head.start()] + text[end:]
    return text


def _add_example(text: str, name: str) -> str:
    """``text`` with the example of ``name`` before its first section."""
    block = f"## Example\n\n{{{{< include ../examples/_{name}.qmd >}}}}\n\n"
    first = SECTION.search(text)
    if first is None:
        return text.rstrip() + "\n\n" + block
    return text[: first.start()] + block + text[first.start() :]


def edit_page(text: str, name: str, pages: dict[str, str]) -> str:
    """The page of ``name`` with links for the roles and its example."""
    text = ROLE.sub(lambda m: _role_link(m, pages), text)
    text = _fix_anchors(text, name)
    if (EXAMPLES / f"_{name}.qmd").exists():
        text = _add_example(_drop_section(text, "Examples"), name)
    return text


def main() -> None:
    os.chdir(HERE)
    Builder.from_quarto_config("_quarto.yml").build()
    pages = _pages()
    # The index too: its table quotes the first line of each docstring.
    for page in REFERENCE.glob("*.qmd"):
        text = page.read_text(encoding="utf-8")
        page.write_text(edit_page(text, page.stem, pages), encoding="utf-8")


if __name__ == "__main__":
    main()
