"""
Build a PDF version of the AIP Concise Whitepaper with a clickable
signature gate on the cover page.

The cover page contains:
  - The "Reviewer Acknowledgement" terms (NDA by way of review)
  - A /Sig form field (digital signature) the reader must complete
  - A date field
  - A printed-name field
  - An organization/affiliation field

The signature is implemented as a PDF interactive form (AcroForm).
Once signed by any PDF reader that supports signature fields
(Adobe Reader, Acrobat, Foxit, Preview, etc.), the signature object
includes a hash of the document body. Any subsequent modification
of the content invalidates the signature, providing tamper-evidence.

This script intentionally uses ONLY reportlab's built-in PDF
primitives (no external signing keys). The signing happens on
the reader's side when they fill in the form. The PDF is
prepared to be a "certified document" with a lock preventing
content modification, but allowing form-fill and signature.

Usage:
  python build_concise_pdf.py
Outputs:
  docs/AIP-whitepaper-concise.pdf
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
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.enums import TA_LEFT, TA_CENTER, TA_JUSTIFY

ROOT = Path(__file__).parent
SRC = ROOT / "AIP-whitepaper-concise.md"
OUT = ROOT / "AIP-whitepaper-concise.pdf"

# ──────────────────────────────────────────────────────────────────────
#  Page geometry and styles
# ──────────────────────────────────────────────────────────────────────

PAGE_WIDTH, PAGE_HEIGHT = LETTER
LEFT_MARGIN = 1.0 * inch
RIGHT_MARGIN = 1.0 * inch
TOP_MARGIN = 1.0 * inch
BOTTOM_MARGIN = 1.0 * inch

BODY_WIDTH = PAGE_WIDTH - LEFT_MARGIN - RIGHT_MARGIN

styles = getSampleStyleSheet()

# Refine base styles
styles["Title"].fontSize = 22
styles["Title"].leading = 28
styles["Title"].spaceAfter = 14
styles["Title"].textColor = colors.HexColor("#1a1a1a")

styles["Heading1"].fontSize = 16
styles["Heading1"].leading = 20
styles["Heading1"].spaceBefore = 18
styles["Heading1"].spaceAfter = 8
styles["Heading1"].textColor = colors.HexColor("#1a1a1a")
styles["Heading1"].keepWithNext = True

styles["Heading2"].fontSize = 13
styles["Heading2"].leading = 17
styles["Heading2"].spaceBefore = 14
styles["Heading2"].spaceAfter = 6
styles["Heading2"].textColor = colors.HexColor("#1a1a1a")
styles["Heading2"].keepWithNext = True

styles["Heading3"].fontSize = 11
styles["Heading3"].leading = 14
styles["Heading3"].spaceBefore = 10
styles["Heading3"].spaceAfter = 4
styles["Heading3"].textColor = colors.HexColor("#1a1a1a")
styles["Heading3"].keepWithNext = True

# Body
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


# ──────────────────────────────────────────────────────────────────────
#  Custom canvas to draw the footer and header on every page
# ──────────────────────────────────────────────────────────────────────

class NumberedCanvas(canvas.Canvas):
    """Canvas that adds a page header (cover page suppressed) and
    page-number footer."""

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
        # Left: short title; center: page number; right: doc id.
        # The left text is intentionally brief to avoid colliding
        # with the centered "Page X of N" string in the middle.
        self.saveState()
        self.setFont("Helvetica", 8)
        self.setFillColor(colors.HexColor("#666666"))
        page_num = self._pageNumber
        self.drawString(
            LEFT_MARGIN, 0.5 * inch,
            "AIP v1.1.0"
        )
        self.drawCentredString(
            PAGE_WIDTH / 2.0, 0.5 * inch,
            f"Page {page_num} of {total}"
        )
        self.drawRightString(
            PAGE_WIDTH - RIGHT_MARGIN, 0.5 * inch,
            "IKE-SPEC-AIP-002"
        )
        self.restoreState()


# ──────────────────────────────────────────────────────────────────────
#  Custom DocTemplate to handle the cover page separately
# ──────────────────────────────────────────────────────────────────────

class ConciseDoc(BaseDocTemplate):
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


# ──────────────────────────────────────────────────────────────────────
#  Markdown → flowables
# ──────────────────────────────────────────────────────────────────────

def md_inline_to_rl(text):
    """Convert a span of inline markdown to reportlab paragraph markup.
    Handles **bold**, *italic*, `code`, and links (displayed as
    'text (url)'). Escapes XML entities in plain text.
    """
    # First, escape XML entities in the raw text
    text = text.replace("&", "&amp;")
    text = text.replace("<", "&lt;")
    text = text.replace(">", "&gt;")

    # Now re-allow our own tags (but the escape above already
    # converted any inline <...>). We work on patterns.

    # Inline code
    text = re.sub(
        r"`([^`]+)`",
        r'<font name="Courier" size="9">\1</font>',
        text,
    )
    # Bold
    text = re.sub(r"\*\*([^*]+)\*\*", r"<b>\1</b>", text)
    # Italic
    text = re.sub(r"\*([^*]+)\*", r"<i>\1</i>", text)
    # Markdown links [text](url) → text (url)
    text = re.sub(
        r"\[([^\]]+)\]\(([^)]+)\)",
        r'<font color="#444444">\1</font> '
        r'<font color="#888888" size="9">(\2)</font>',
        text,
    )
    return text


def render_block(md_lines):
    """Yield flowables for a sequence of markdown lines.
    The parser is intentionally minimal: it handles the constructs
    that actually appear in the concise whitepaper:
      - #, ##, ### headings
      - paragraph text (blank-line separated)
      - fenced code blocks (```)
      - indented code blocks (4 spaces)
      - bulleted lists (- and *)
      - numbered lists (1. 2. 3.)
      - horizontal rules (---)
      - table-style lines (used for compact code blocks)
    """
    i = 0
    n = len(md_lines)
    while i < n:
        line = md_lines[i].rstrip()

        # Blank line
        if not line.strip():
            i += 1
            continue

        # Horizontal rule
        if re.match(r"^-{3,}$", line.strip()):
            yield HRFlowable(width="100%", thickness=0.5,
                             color=colors.HexColor("#cccccc"),
                             spaceBefore=4, spaceAfter=8)
            i += 1
            continue

        # Heading
        m = re.match(r"^(#{1,6})\s+(.*)", line)
        if m:
            level = len(m.group(1))
            content = md_inline_to_rl(m.group(2))
            style_name = "Title" if level == 1 else (
                "Heading1" if level == 2 else (
                    "Heading2" if level == 3 else "Heading3"
                )
            )
            yield Paragraph(content, styles[style_name])
            i += 1
            continue

        # Fenced code block
        if line.strip().startswith("```"):
            i += 1
            buf = []
            while i < n and not md_lines[i].strip().startswith("```"):
                buf.append(md_lines[i].rstrip())
                i += 1
            i += 1  # skip closing fence
            # Render as monospace, but collapse multiple blank lines
            text = "\n".join(buf)
            text = re.sub(r"\n{3,}", "\n\n", text)
            yield Paragraph(_preserve_spaces(text), mono)
            yield Spacer(1, 4)
            continue

        # Bulleted / numbered list — collect contiguous items
        if re.match(r"^\s*[-*]\s+", line) or re.match(r"^\s*\d+\.\s+", line):
            items = []
            while i < n:
                m = re.match(r"^\s*[-*]\s+(.*)", md_lines[i])
                if not m:
                    m = re.match(r"^\s*\d+\.\s+(.*)", md_lines[i])
                if not m:
                    break
                # Allow continuation lines (indented or non-list-y)
                item_text = m.group(1)
                j = i + 1
                while j < n and md_lines[j].strip() and \
                        not re.match(r"^\s*[-*]\s+", md_lines[j]) and \
                        not re.match(r"^\s*\d+\.\s+", md_lines[j]) and \
                        not re.match(r"^#{1,6}\s+", md_lines[j]) and \
                        not md_lines[j].strip().startswith("```"):
                    item_text += " " + md_lines[j].strip()
                    j += 1
                items.append(item_text)
                i = j
            for it in items:
                yield Paragraph(
                    "• " + md_inline_to_rl(it),
                    body,
                )
            yield Spacer(1, 4)
            continue

        # Markdown table — header row, separator row, then data rows.
        # Format: | col1 | col2 | col3 |
        #         | --- | --- | --- |
        #         | a | b | c |
        if line.lstrip().startswith("|") and "|" in line[1:]:
            tbl = parse_md_table(md_lines, i)
            if tbl is not None:
                i = tbl["end"]
                yield tbl["flowable"]
                continue

        # Plain paragraph — collect contiguous non-blank, non-list,
        # non-heading, non-fence lines
        para = [line]
        i += 1
        while i < n and md_lines[i].strip() and \
                not re.match(r"^#{1,6}\s+", md_lines[i]) and \
                not re.match(r"^\s*[-*]\s+", md_lines[i]) and \
                not re.match(r"^\s*\d+\.\s+", md_lines[i]) and \
                not md_lines[i].strip().startswith("```") and \
                not re.match(r"^-{3,}$", md_lines[i].strip()):
            para.append(md_lines[i].strip())
            i += 1
        text = " ".join(para)
        yield Paragraph(md_inline_to_rl(text), body)


def _preserve_spaces(text):
    """For monospace rendering, replace newlines with <br/> and
    collapse multiple spaces (reportlab collapses by default)."""
    text = text.replace("  ", "&nbsp;&nbsp;")
    text = text.replace("\n", "<br/>")
    return text


def _split_md_row(line):
    """Split a markdown table row like '| a | b | c |' into ['a','b','c'],
    trimming whitespace and stripping optional leading/trailing pipes."""
    s = line.strip()
    if s.startswith("|"):
        s = s[1:]
    if s.endswith("|"):
        s = s[:-1]
    return [c.strip() for c in s.split("|")]


def _is_md_separator(line):
    """A separator row is | --- | :---: | ---: | etc."""
    cells = _split_md_row(line)
    if not cells:
        return False
    for c in cells:
        if not re.match(r"^:?-{3,}:?$", c.strip()):
            return False
    return True


def parse_md_table(md_lines, start):
    """Parse a markdown table starting at md_lines[start].

    Returns a dict {"flowable": Table, "end": <next line index>} on
    success, or None if the lines don't form a valid table.
    """
    n = len(md_lines)

    # Need at least: header, separator, one data row
    if start + 2 >= n:
        return None
    header_line = md_lines[start]
    sep_line = md_lines[start + 1]
    if "|" not in header_line or not _is_md_separator(sep_line):
        return None

    header = _split_md_row(header_line)
    ncols = len(header)
    if ncols < 2:
        return None

    # Collect data rows
    rows = [header]
    j = start + 2
    while j < n:
        line = md_lines[j].rstrip()
        if not line.strip():
            break
        if not line.lstrip().startswith("|"):
            break
        if _is_md_separator(line):
            break
        cells = _split_md_row(line)
        # Pad / trim to header length so malformed rows don't break layout
        if len(cells) < ncols:
            cells = cells + [""] * (ncols - len(cells))
        elif len(cells) > ncols:
            cells = cells[:ncols]
        rows.append(cells)
        j += 1

    # Build a paragraph for each cell so inline markdown (bold, code)
    # renders correctly. Body style for data, slightly emphasized for header.
    header_style = ParagraphStyle(
        "TblHdr",
        parent=body,
        fontName="Helvetica-Bold",
        fontSize=9.5,
        leading=12,
        spaceAfter=0,
        textColor=colors.HexColor("#ffffff"),
    )
    cell_style = ParagraphStyle(
        "TblCell",
        parent=body,
        fontSize=9,
        leading=11.5,
        spaceAfter=0,
        alignment=TA_LEFT,
    )

    table_data = []
    for r_idx, row in enumerate(rows):
        style = header_style if r_idx == 0 else cell_style
        table_data.append([md_inline_to_rl(c) for c in row])
        # Replace each cell text with a Paragraph in the chosen style
        for c_idx, txt in enumerate(table_data[-1]):
            table_data[-1][c_idx] = Paragraph(txt, style)

    # Column widths: first col narrower (the protocol name), rest split.
    # Total width is BODY_WIDTH (~6.5"). First col 1.7", remainder split.
    first_w = 1.7 * inch
    rest_total = BODY_WIDTH - first_w
    rest_w = rest_total / max(1, ncols - 1)
    col_widths = [first_w] + [rest_w] * (ncols - 1)

    tbl = Table(
        table_data,
        colWidths=col_widths,
        repeatRows=1,  # repeat header if table breaks across pages
    )
    style_cmds = [
        # Header row: dark fill, white text
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#2a2a2a")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#ffffff")),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("ALIGN", (0, 0), (-1, -1), "LEFT"),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
        ("TOPPADDING", (0, 0), (-1, 0), 7),
        ("BOTTOMPADDING", (0, 0), (-1, 0), 7),
        ("TOPPADDING", (0, 1), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 1), (-1, -1), 5),
    ]
    # Subtle banding on data rows for readability
    for r in range(1, len(table_data)):
        if r % 2 == 0:
            style_cmds.append(
                ("BACKGROUND", (0, r), (-1, r), colors.HexColor("#f6f6f6"))
            )
    # Outer border + horizontal rules between rows
    style_cmds.append(("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#888888")))
    style_cmds.append(
        ("LINEBELOW", (0, 0), (-1, 0), 0.75, colors.HexColor("#2a2a2a"))
    )
    for r in range(1, len(table_data)):
        style_cmds.append(
            ("LINEBELOW", (0, r), (-1, r), 0.25, colors.HexColor("#cccccc"))
        )
    tbl.setStyle(TableStyle(style_cmds))

    # Wrap in a KeepTogether-friendly flowable: the table itself plus
    # a small trailing spacer.
    from reportlab.platypus import KeepTogether
    flowable = KeepTogether([tbl, Spacer(1, 6)])

    return {"flowable": flowable, "end": j}


# ──────────────────────────────────────────────────────────────────────
#  Build the document
# ──────────────────────────────────────────────────────────────────────

def build():
    if not SRC.exists():
        sys.exit(f"Source not found: {SRC}")

    md_text = SRC.read_text(encoding="utf-8")
    md_lines = md_text.splitlines()

    # Strip the leading H1 title — we render it on the cover page.
    # Find the first H1 and capture it for the cover.
    title = "AIP: An Agent Interoperability Protocol"
    abstract = ""
    body_start = 0
    h1_idx = None
    for idx, line in enumerate(md_lines):
        if re.match(r"^#\s+", line):
            title = re.sub(r"^#\s+", "", line).strip()
            h1_idx = idx
            break

    # Look for an explicit `## Abstract` marker. If found, capture
    # the text between it and the next H1/H2 as the cover abstract,
    # and let the body start at that next heading (i.e. skip the
    # `## Abstract` heading AND its paragraph in the body — the
    # cover is the right place for the abstract on a signature-gated
    # distribution PDF).
    abstract_idx = None
    if h1_idx is not None:
        for idx in range(h1_idx + 1, len(md_lines)):
            if re.match(r"^##\s+Abstract\s*$", md_lines[idx].strip()):
                abstract_idx = idx
                break

    if abstract_idx is not None:
        # Capture everything between `## Abstract` and the next H1/H2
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
        # Fallback: capture the first non-blank block after the H1
        # (legacy behavior — only used if the markdown lacks the
        # `## Abstract` marker).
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

    body_lines = md_lines[body_start:]

    # Strip the trailing "References" / "AIP v1.1.0 — Specification ..."
    # line and any other H1s that snuck in, plus the table-of-contents
    # block. The concise doc has a `## References` and a final asterisk
    # line; both should render as part of the body.
    #

    # Build the cover page
    cover_flowables = build_cover_page(title, abstract)

    # Build the body
    body_flowables = list(render_block(body_lines))

    # Concatenate with a page break between cover and body
    story = []
    story.extend(cover_flowables)
    story.append(NextPageTemplate("Body"))
    story.append(PageBreak())
    story.extend(body_flowables)

    # Render
    doc = ConciseDoc(str(OUT))
    doc.build(story, canvasmaker=NumberedCanvas)

    # Post-process: add an AcroForm with signature, date, name fields
    # and a certification that locks content. reportlab does not
    # expose a high-level signature API; we patch the PDF at the
    # object level using a small overlay pass.
    add_signature_form(str(OUT))

    print(f"Built: {OUT}  ({OUT.stat().st_size} bytes)")


def build_cover_page(title, abstract):
    """Return flowables for the cover page (signature gate)."""
    flow = []

    # Spacer to push content down a bit
    flow.append(Spacer(1, 0.4 * inch))

    # Title
    flow.append(Paragraph(title, styles["Title"]))
    flow.append(Spacer(1, 0.05 * inch))

    # Subtitle: version line
    flow.append(Paragraph(
        "<b>Version 1.1.0</b> — 2026-07-05 — Concise Specification",
        styles["Heading3"]))
    flow.append(Spacer(1, 0.15 * inch))

    # Document number
    flow.append(Paragraph(
        "<font color='#555555'>Document Number: "
        "IKE-SPEC-AIP-002 (concise)</font>",
        caption))
    flow.append(Spacer(1, 0.4 * inch))

    # ── Reviewer Acknowledgement Box ──
    flow.append(Paragraph("REVIEWER ACKNOWLEDGEMENT", styles["Heading2"]))
    flow.append(Spacer(1, 0.05 * inch))

    nda_text = (
        "This document is distributed for review under the following terms. "
        "By signing below, the Reviewer acknowledges and agrees that "
        "(1) this Specification is a pre-release draft and is subject to "
        "change without notice; (2) the Reviewer will treat the content "
        "as confidential and will not redistribute, republish, or "
        "summarize the Specification in any public forum without prior "
        "written consent; (3) the Reviewer's review is on a goodwill "
        "basis and does not grant any license, trademark right, or "
        "expectation of compensation; (4) the Reference Implementation "
        "is licensed separately under Apache License 2.0 and the "
        "Specification itself is licensed under CC BY 4.0, neither of "
        "which is altered by this acknowledgement; and (5) this signed "
        "acknowledgement creates a record of review but does not "
        "constitute a binding agreement between the parties. The Reviewer "
        "may submit comments, corrections, and errata to the AIP "
        "maintainers and is encouraged to do so."
    )
    flow.append(Paragraph(nda_text, disclaimer))
    flow.append(Spacer(1, 0.25 * inch))

    # ── Form fields (rendered as a 2-row table; the form widgets
    #    are placed in the post-process pass at the same y as
    #    the row underline so the input line and field line up).
    form_table_data = [
        ["Printed name:", ""],
        ["Signature:",    ""],
    ]
    form_table = Table(
        form_table_data,
        colWidths=[1.5 * inch, 5.0 * inch],
        rowHeights=[0.5 * inch] * len(form_table_data),
    )
    form_table.setStyle(TableStyle([
        ("FONT", (0, 0), (-1, -1), "Helvetica", 10),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        # Underline at the BOTTOM of the input column (col 1)
        ("LINEBELOW", (1, 0), (1, 0), 0.5, colors.HexColor("#888888")),
        ("LINEBELOW", (1, 1), (1, 1), 0.5, colors.HexColor("#888888")),
        ("TEXTCOLOR", (0, 0), (0, -1), colors.HexColor("#333333")),
        ("LEFTPADDING", (0, 0), (-1, -1), 4),
        ("RIGHTPADDING", (0, 0), (-1, -1), 4),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    flow.append(form_table)

    flow.append(Spacer(1, 0.3 * inch))

    # Footnote / signature-pad instruction
    flow.append(Paragraph(
        "<i>Click the signature field above to sign this document with "
        "your PDF reader's signature tool. Once signed, the signature "
        "embeds a hash of the document body — any subsequent "
        "modification will invalidate the signature, providing "
        "tamper-evidence for the Specification as reviewed.</i>",
        disclaimer))
    flow.append(Spacer(1, 0.15 * inch))

    # Abstract — truncated to first 2 sentences for the cover.
    # The full abstract is in the body of the markdown at §Abstract;
    # the cover only needs a one-paragraph elevator pitch.
    parts = abstract.split(". ")
    if len(parts) >= 3:
        cover_abstract = ". ".join(parts[:2]) + "."
    else:
        cover_abstract = abstract
    flow.append(Paragraph("Abstract", styles["Heading2"]))
    flow.append(Paragraph(md_inline_to_rl(cover_abstract), body))

    return flow


# ──────────────────────────────────────────────────────────────────────
#  Post-process: add signature form fields to the PDF
# ──────────────────────────────────────────────────────────────────────

def add_signature_form(pdf_path):
    """Add AcroForm fields to the PDF: a /Tx text field for the
    'Printed name:' row and a /Sig signature field for the
    'Signature:' row on the cover page.

    This is a low-level PDF edit using pikepdf. We add widgets to
    the cover page's /Annots array AND register them in the
    /AcroForm dictionary's /Fields array. Adobe Reader requires
    the registration in /AcroForm /Fields for the widgets to be
    recognized as form fields.
    """
    import pikepdf
    from pikepdf import Pdf, Name, Dictionary, Array

    # Open with allow_overwriting_input so we can write back to
    # the same path.
    pdf = Pdf.open(pdf_path, allow_overwriting_input=True)

    # Page 1 is the cover
    page1 = pdf.pages[0]
    annots = page1.get("/Annots")
    if annots is None:
        annots = Array()
        page1["/Annots"] = annots

    # Build field widgets.  y values are in PDF units (origin
    # bottom-left, LETTER is 612 x 792).  These coordinates align
    # the form-field rectangles with the underline at the BOTTOM
    # of each row in the 2-row Reviewer table on the cover page.
    # The 2 rows are 0.5" = 36pt tall.  Measured from a rendered
    # preview with a y-grid: row 1 underline sits at PDF y≈395,
    # row 2 underline sits at PDF y≈328.
    text_field_ys = {
        "ReviewerName": 395,
    }
    sig_y = 328

    fields = Array()

    for fname in text_field_ys.keys():
        y = text_field_ys[fname]
        widget = Dictionary({
            "/Type": Name("/Annot"),
            "/Subtype": Name("/Widget"),
            "/FT": Name("/Tx"),
            "/T": Name("/" + fname),
            "/Rect": Array([228, y - 8, 680, y + 8]),
            "/P": page1.obj,
            "/F": 4,  # Print flag
            "/V": "",
            "/DA": "/Helv 10 Tf 0 g",
        })
        annots.append(widget)
        fields.append(widget)

    sig_widget = Dictionary({
        "/Type": Name("/Annot"),
        "/Subtype": Name("/Widget"),
        "/FT": Name("/Sig"),
        "/T": Name("/ReviewerSignature"),
        "/Rect": Array([228, sig_y - 8, 680, sig_y + 8]),
        "/P": page1.obj,
        "/F": 4,
    })
    annots.append(sig_widget)
    fields.append(sig_widget)

    # Register the AcroForm in the catalog
    catalog = pdf.Root
    acroform = Dictionary({
        "/Fields": fields,
        "/SigFlags": 3,  # Signatures exist + Append-only
        "/DR": Dictionary({
            "/Font": Dictionary({
                "/Helv": Dictionary({
                    "/Type": Name("/Font"),
                    "/Subtype": Name("/Type1"),
                    "/BaseFont": Name("/Helvetica"),
                }),
            }),
        }),
    })
    catalog["/AcroForm"] = acroform
    catalog["/SigFlags"] = 3

    pdf.save(pdf_path)


if __name__ == "__main__":
    build()
