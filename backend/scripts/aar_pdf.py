"""Offline typesetting. Only authorized immutable JSON arrives on stdin."""
from datetime import datetime
from io import BytesIO
import json
import os
from pathlib import Path
import re
import sys
from xml.sax.saxutils import escape

from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Flowable, LongTable, Paragraph, SimpleDocTemplate, Spacer, TableStyle

W, H = A4
NAVY = HexColor("#12263e")
BLUE = HexColor("#1262b2")
GRAY = HexColor("#49607a")
LIGHT = HexColor("#e5edf6")
PALE = HexColor("#f5f8fc")
WIN = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts"
LINUX = Path("/usr/share/fonts/truetype/dejavu")
MAC = Path("/System/Library/Fonts/Supplemental")
for directory, face, bold in [(WIN, "arial.ttf", "arialbd.ttf"), (LINUX, "DejaVuSans.ttf", "DejaVuSans-Bold.ttf"),
                              (MAC, "Arial.ttf", "Arial Bold.ttf")]:
    if (directory / face).exists() and (directory / bold).exists():
        pdfmetrics.registerFont(TTFont("Body", str(directory / face)))
        pdfmetrics.registerFont(TTFont("Bold", str(directory / bold)))
        break
else:
    raise RuntimeError("Install Arial or DejaVu Sans")

def style(name, size, leading, color=NAVY, bold=False, **kw):
    return ParagraphStyle(name, fontName="Bold" if bold else "Body", fontSize=size, leading=leading,
                          textColor=color, splitLongWords=True, **kw)

body = style("body", 10, 15, spaceAfter=5)
note = style("note", 8.5, 12, GRAY, spaceAfter=4)
title = style("title", 21, 26, bold=True, spaceAfter=7)
heading = style("heading", 14, 19, bold=True, spaceBefore=12, spaceAfter=7, keepWithNext=True)
label = style("label", 9.5, 14, BLUE, True, spaceBefore=6, spaceAfter=3, keepWithNext=True)
cell = style("cell", 9, 13)
header = style("header", 9, 13, BLUE, True)

def p(value, fmt=body):
    text = re.sub(r"[\x00-\x08\x0b-\x1f]", "", str(value)).strip()
    return Paragraph(escape(text).replace("\n", "<br/>") or "—", fmt)

def stamp(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00")).strftime("%d %b %Y  %H:%M:%S UTC") if value else "Unavailable"

def duration(ms):
    if ms is None:
        return "Unavailable"
    seconds, millis = divmod(round(ms), 1000)
    return f"{seconds//3600:02}:{seconds//60%60:02}:{seconds%60:02}.{millis:03}"

def table(rows, widths):
    t = LongTable([[p(v, header if i == 0 else cell) for v in row] for i, row in enumerate(rows)],
                  colWidths=widths, repeatRows=1, hAlign="LEFT")
    t.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"), ("BACKGROUND", (0, 0), (-1, 0), LIGHT),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [PALE, HexColor("#ffffff")]),
        ("LINEBELOW", (0, 0), (-1, -1), .4, LIGHT),
        ("TOPPADDING", (0, 0), (-1, -1), 6), ("BOTTOMPADDING", (0, 0), (-1, -1), 6)]))
    return t

class Bars(Flowable):
    def __init__(self, items):
        super().__init__()
        self.items = items
        self.width, self.height = 480, len(items)*19 + 4

    def draw(self):
        c = self.canv
        maximum = max([1] + [item["count"] for item in self.items])
        c.setFont("Body", 9)
        for i, item in enumerate(self.items):
            y = self.height - i*19 - 14
            c.setFillColor(GRAY)
            c.drawString(0, y, item["label"])
            c.drawRightString(478, y, str(item["count"]))
            c.setFillColor(LIGHT)
            c.rect(104, y, 320, 8, stroke=0, fill=1)
            c.setFillColor(BLUE)
            c.rect(104, y, 320 * item["count"]/maximum, 8, stroke=0, fill=1)

def build(data):
    review = data["snapshot"]
    stats = review["stats"]
    generated = stamp(data["generatedAt"])
    output = BytesIO()
    doc = SimpleDocTemplate(output, pagesize=A4, leftMargin=48, rightMargin=48, topMargin=69, bottomMargin=61,
                            title="Command-X | After-Action Review", author="Command-X", pageCompression=1)

    def frame(c, document):
        c.saveState()
        c.setFillColor(BLUE)
        c.setFont("Bold", 13)
        c.drawString(54, H-42, "COMMAND-X")
        c.setFont("Body", 9)
        c.setFillColor(GRAY)
        c.drawRightString(W-54, H-42, f"AFTER-ACTION REVIEW    /    VERSION {data['version']}")
        c.setStrokeColor(LIGHT)
        c.line(54, H-53, W-54, H-53)
        c.line(54, 47, W-54, 47)
        c.setFont("Body", 8)
        c.drawString(54, 31, "Generated " + generated + "   /   Private training record")
        c.drawRightString(W-54, 31, "Page " + str(document.page))
        c.restoreState()

    pct = "Unavailable" if stats["participation"] is None else str(stats["participation"]) + "%"
    story = [p(review["title"], title), p(review["label"] + "   /   " + review["status"], label),
             p(review["description"] or "No description recorded."),
             p("Start   " + stamp(review["startedAt"]) + "     |     End   " + stamp(review["endedAt"]), note),
             p("Exercise summary", heading), table([
                 ["Participants", "Respondents", "Participation", "Decisions", "Active duration"],
                 [stats["participants"], stats["respondents"], pct, stats["decisions"], duration(stats["activeMs"])]],
                 [85, 92, 93, 78, 132]), Spacer(1, 6),
             table([["Average response", "Median response", "Timed decisions", "Simulation events"],
                    [duration(stats["averageMs"]), duration(stats["medianMs"]), stats["samples"], stats["simulations"]]],
                   [125, 125, 110, 120]),
             Spacer(1, 4), p("Response time measures active time from exercise start to each timed decision. Pauses are excluded.", note),
             p("Confidence distribution", heading), Bars(stats["confidence"]),
             p("Delivery outcomes", heading)]
    deliveries = stats["deliveries"]
    if deliveries:
        story.append(Bars([{"label": k.title(), "count": v} for k, v in sorted(deliveries.items())]))
    else:
        story.append(p("No delivery records in this review.", note))
    story.append(p("Participants", heading))
    if review["participants"]:
        story.append(table([["Participant", "Decisions", "First response"]] +
                           [[u["name"], u["decisions"], duration(u["firstResponseMs"])] for u in review["participants"]],
                           [250, 90, 140]))
    else:
        story.append(p("No participants recorded.", note))

    story.append(p("Chronological timeline", heading))
    items = [(e["at"], e["type"].replace("_", " "), e["detail"], None) for e in review["events"]]
    references = {}
    for i, d in enumerate(review["decisions"], 1):
        ref = "D" + str(i)
        references[d["id"]] = ref
        confidence = "unrecorded" if d["confidence"] is None else str(d["confidence"]) + "%"
        items.append((d["at"], ref + "  /  " + d["name"], d["action"],
                      ("Confidence " + confidence + "   |   Active time " + duration(d["elapsedMs"]),
                       d["rationale"] or "No rationale recorded.")))
    for at, name, text, decision in sorted(items, key=lambda v: v[0]):
        story.append(p(stamp(at) + "    " + name, label))
        story.append(p(text or "Exercise event"))
        if decision:
            story.extend([p(decision[0], note), p(decision[1])])
    if not items:
        story.append(p("No timeline records.", note))

    reflection = review["reflection"]
    story.append(p("Reflection", heading))
    story.append(p("Local statistical text analysis / " + reflection["method"] + ". Excerpts refer to the decision labels above.", note))
    for key, name in [("summary", "Source excerpts"), ("uncertainties", "Explicit uncertainty")]:
        if reflection[key]:
            story.append(p(name, label))
            for quote in reflection[key]:
                story.append(p("[" + references[quote["decisionId"]] + "] " + quote["text"]))
    for key, name in [("keywords", "Keywords"), ("gaps", "Repeated terms in statements of missing information")]:
        if reflection[key]:
            story.append(p(name, label))
            for term in reflection[key]:
                refs = ", ".join(references[i] for i in term["decisionIds"])
                story.append(p(f"{term['term']} ({term['count']})  [{refs}]"))
    if reflection["questions"]:
        story.append(p("Questions for reflection", label))
        story.extend(p(q) for q in reflection["questions"])
    else:
        story.append(p("No written reflections recorded."))
    doc.build(story, onFirstPage=frame, onLaterPages=frame)
    return output.getvalue()

if __name__ == "__main__":
    sys.stdout.buffer.write(build(json.loads(sys.stdin.buffer.read())))
