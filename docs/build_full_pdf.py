"""
Build a PDF version of the AIP Large (Full) Whitepaper at v1.1.0.

This is the public-release PDF — no NDA/signature gate, just a
clean cover with title, version, date, and a one-paragraph
abstract, followed by the full document body.

The markdown→flowables parser and most of the style code is
shared with `build_concise_pdf.py` (the concise PDF builder
that ships with a signature gate). When this script runs, it
imports from the concise builder to avoid duplicating the
markdown parser.

Usage:
  python build_full_pdf.py
Outputs:
  docs/AIP Whitepaper v1.1.pdf
"""
import re
import sys
from pathlib import Path
from datetime import datetime

from reportlab.lib import colors
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import (
    BaseDocTemplate, PageTemplate, Frame, Paragraph, Spacer,
    PageBreak, Table, TableStyle, KeepTogether, NextPageTemplate,
)
from reportlab.platypus.flowables import HRFlowable
from reportlab.pdfgen import canvas
from reportlab.lib.enums import TA_LEFT, TA_CENTER, TA_JUSTIFY

# Re-use the concise builder's markdown parser and styles.
sys.path.insert(0, str(Path(__file__).parent))
import build_concise_pdf as cc  # noqa: E402

ROOT = Path(__file__).parent
SRC = ROOT / "AIP-whitepaper.md"
OUT = ROOT / "AIP Whitepaper v1.1.pdf"

PAGE_WIDTH, PAGE_HEIGHT = LETTER
LEFT_MARGIN = 1.0 * inch
RIGHT_MARGIN = 1.0 * inch
TOP_MARGIN = 1.0 * inch
BOTTOM_MARGIN = 1.0 * inch
BODY_WIDTH = PAGE_WIDTH - LEFT_MARGIN - RIGHT_MARGIN

# Re-style: the full whitepaper is denser than the concise, so
# bump body type up a touch and tighten the leading.
styles = getSampleStyleSheet()
styles["Title"].fontSize = 26
styles["Title"].leading = 32
styles["Title"].spaceAfter = 18
styles["Title"].textColor = colors.HexColor("#1a1a1a")

styles["Heading1"].fontSize = 18
styles["Heading1"].leading = 22
styles["Heading1"].spaceBefore = 22
styles["Heading1"].spaceAfter = 10
styles["Heading1"].textColor = colors.HexColor("#1a1a1a")
styles["Heading1"].keepWithNext = True

styles["Heading2"].fontSize = 14
styles["Heading2"].leading = 18
styles["Heading2"].spaceBefore = 16
styles["Heading2"].spaceAfter = 6
styles["Heading2"].textColor = colors.HexColor("#1a1a1a")
styles["Heading2"].keepWithNext = True

styles["Heading3"].fontSize = 11.5
styles["Heading3"].leading = 15
styles["Heading3"].spaceBefore = 12
styles["Heading3"].spaceAfter = 4
styles["Heading3"].textColor = colors.HexColor("#1a1a1a")
styles["Heading3"].keepWithNext = True

body = ParagraphStyle(
    "Body",
    parent=styles["BodyText"],
    fontSize=10,
    leading=14,
    spaceAfter=8,
    alignment=TA_JUSTIFY,
    textColor=colors.HexColor("#222222"),
)
mono = ParagraphStyle(
    "Mono",
    parent=body,
    fontName="Courier",
    fontSize=8.5,
    leading=11.5,
    spaceAfter=6,
    leftIndent=12,
    rightIndent=12,
    alignment=TA_LEFT,
    textColor=colors.HexColor("#2a2a2a"),
    backColor=colors.HexColor("#f6f6f6"),
    borderPadding=6,
)
caption = ParagraphStyle(
    "Caption",
    parent=body,
    fontSize=9,
    leading=12,
    spaceAfter=4,
    spaceBefore=2,
    alignment=TA_LEFT,
    textColor=colors.HexColor("#555555"),
)
centered = ParagraphStyle(
    "Centered",
    parent=body,
    alignment=TA_CENTER,
)
small_centered = ParagraphStyle(
    "SmallCentered",
    parent=body,
    fontSize=8,
    leading=10,
    alignment=TA_CENTER,
    textColor=colors.HexColor("#666666"),
)
disclaimer = ParagraphStyle(
    "Disclaimer",
    parent=body,
    fontSize=8.5,
    leading=11,
    textColor=colors.HexColor("#444444"),
)


class NumberedCanvas(canvas.Canvas):
    """Canvas that draws the page-number footer on every page."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._saved_pages = []

    def showPage(self):
        self._saved_pages.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        total = len(self._saved_pages)
        for state in self._saved_pages:
            self.__dict__.update(state)
            self._draw_footer(total)
            super().showPage()
        super().save()

    def _draw_footer(self, total):
        self.saveState()
        self.setFont("Helvetica", 8)
        self.setFillColor(colors.HexColor("#666666"))
        page_num = self._pageNumber
        self.drawString(
            LEFT_MARGIN, 0.5 * inch,
            "AIP v1.1.0 — Large Whitepaper"
        )
        self.drawCentredString(
            PAGE_WIDTH / 2.0, 0.5 * inch,
            f"Page {page_num} of {total}"
        )
        self.drawRightString(
            PAGE_WIDTH - RIGHT_MARGIN, 0.5 * inch,
            "CC BY 4.0"
        )
        self.restoreState()


class FullDoc(BaseDocTemplate):
    def __init__(self, filename, **kwargs):
        super().__init__(filename, pagesize=LETTER, **kwargs)
        body_frame = Frame(
            LEFT_MARGIN, BOTTOM_MARGIN,
            BODY_WIDTH, PAGE_HEIGHT - TOP_MARGIN - BOTTOM_MARGIN,
            id="body",
            showBoundary=0,
        )
        cover_frame = Frame(
            LEFT_MARGIN, BOTTOM_MARGIN,
            BODY_WIDTH, PAGE_HEIGHT - TOP_MARGIN - BOTTOM_MARGIN,
            id="cover",
            showBoundary=0,
        )
        self.addPageTemplates([
            PageTemplate(id="Cover", frames=[cover_frame]),
            PageTemplate(id="Body", frames=[body_frame]),
        ])


def build():
    if not SRC.exists():
        sys.exit(f"Source not found: {SRC}")

    md_text = SRC.read_text(encoding="utf-8")
    md_lines = md_text.splitlines()

    # Find the first H1 for the cover title
    title = "AIP: An Agent Interoperability Protocol"
    h1_idx = None
    for idx, line in enumerate(md_lines):
        if re.match(r"^#\s+", line):
            title = re.sub(r"^#\s+", "", line).strip()
            h1_idx = idx
            break

    # Capture the abstract: everything between `## Abstract` and
    # the next H1/H2. Skip the `## Abstract` heading itself.
    abstract_idx = None
    if h1_idx is not None:
        for idx in range(h1_idx + 1, len(md_lines)):
            if re.match(r"^##\s+Abstract\s*$", md_lines[idx].strip()):
                abstract_idx = idx
                break

    if abstract_idx is not None:
        j = abstract_idx + 1
        while j < len(md_lines) and not md_lines[j].strip():
            j += 1
        abstract_lines = []
        while j < len(md_lines) and md_lines[j].strip() and \
                not re.match(r"^#{1,6}\s+", md_lines[j]) and \
                not md_lines[j].strip().startswith("```"):
            abstract_lines.append(md_lines[j].strip())
            j += 1
        abstract = " ".join(abstract_lines)
        body_start = j
    elif h1_idx is not None:
        j = h1_idx + 1
        while j < len(md_lines) and not md_lines[j].strip():
            j += 1
        abstract_lines = []
        while j < len(md_lines) and md_lines[j].strip() and \
                not re.match(r"^#{1,6}\s+", md_lines[j]) and \
                not md_lines[j].strip().startswith("```"):
            abstract_lines.append(md_lines[j].strip())
            j += 1
        abstract = " ".join(abstract_lines)
        body_start = j
    else:
        abstract = ""
        body_start = 0

    body_lines = md_lines[body_start:]

    cover_flowables = build_cover_page(title, abstract)
    body_flowables = list(cc.render_block(body_lines))

    story = []
    story.extend(cover_flowables)
    story.append(NextPageTemplate("Body"))
    story.append(PageBreak())
    story.extend(body_flowables)

    doc = FullDoc(str(OUT))
    doc.build(story, canvasmaker=NumberedCanvas)

    print(f"Built: {OUT}  ({OUT.stat().st_size} bytes)")


def build_cover_page(title, abstract):
    flow = []

    flow.append(Spacer(1, 0.6 * inch))
    flow.append(Paragraph(title, styles["Title"]))
    flow.append(Spacer(1, 0.05 * inch))
    flow.append(Paragraph(
        "<b>Version 1.1.0</b> — 2026-07-06 — "
        "Normative Specification (Large Edition)",
        styles["Heading3"]))
    flow.append(Spacer(1, 0.15 * inch))
    flow.append(Paragraph(
        "<font color='#555555'>Specification license: CC BY 4.0. "
        "Reference implementation license: Apache License 2.0.</font>",
        caption))
    flow.append(Spacer(1, 0.5 * inch))

    flow.append(Paragraph("Abstract", styles["Heading2"]))
    flow.append(Paragraph(cc.md_inline_to_rl(abstract), body))

    flow.append(Spacer(1, 0.3 * inch))

    flow.append(HRFlowable(
        width="100%", thickness=0.5,
        color=colors.HexColor("#cccccc"),
        spaceBefore=4, spaceAfter=8))

    flow.append(Paragraph(
        "<i>The companion public-facing document is the "
        "<b>AIP Concise Whitepaper v1.1.0</b>. A reader who needs "
        "the high-level overview should read the concise edition "
        "first; a reader who needs to implement the protocol "
        "should read this document and reference the "
        "<b>v1.1.0 normative spec</b> "
        "(`docs/aip-v1.0-spec.md`) for the canonical machine-"
        "readable schemas.</i>",
        disclaimer))

    return flow


if __name__ == "__main__":
    build()
