from flask import Flask, render_template, request, jsonify, send_file
from PIL import Image
from io import BytesIO
from pathlib import Path
from docx import Document
from docx.shared import Mm
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
from docx.enum.section import WD_SECTION
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
import base64
import uuid
import math

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 15 * 1024 * 1024  # 15 MB upload limit

BASE_DIR = Path(__file__).resolve().parent
UPLOAD_DIR = BASE_DIR / "uploads"
OUTPUT_DIR = BASE_DIR / "output"
UPLOAD_DIR.mkdir(exist_ok=True)
OUTPUT_DIR.mkdir(exist_ok=True)


def mm_to_px(mm, dpi=300):
    return max(1, round(mm / 25.4 * dpi))


def add_cell_borders(cell, color="000000", size="4"):
    tc = cell._tc
    tcPr = tc.get_or_add_tcPr()
    tcBorders = tcPr.first_child_found_in("w:tcBorders")
    if tcBorders is None:
        tcBorders = OxmlElement("w:tcBorders")
        tcPr.append(tcBorders)

    for edge in ("top", "left", "bottom", "right"):
        tag = "w:" + edge
        element = tcBorders.find(qn(tag))
        if element is None:
            element = OxmlElement(tag)
            tcBorders.append(element)
        element.set(qn("w:val"), "single")
        element.set(qn("w:sz"), size)
        element.set(qn("w:space"), "0")
        element.set(qn("w:color"), color)


def calculate_a4_layout(width_mm, height_mm):
    margin = 8
    usable_width = 210 - 2 * margin
    usable_height = 297 - 2 * margin
    gap = 2.0
    columns = max(1, math.floor((usable_width + gap) / (width_mm + gap)))
    rows = max(1, math.floor((usable_height + gap) / (height_mm + gap)))
    return margin, gap, columns, rows, columns * rows


def create_word_document(photo_bytes, width_mm, height_mm, filename):
    # Open cropped image and convert to RGB for maximum Word compatibility.
    image = Image.open(BytesIO(photo_bytes)).convert("RGB")

    # High-quality image stored at 300 DPI.
    image_buffer = BytesIO()
    image.save(image_buffer, format="JPEG", quality=95, dpi=(300, 300))
    image_buffer.seek(0)

    doc = Document()
    section = doc.sections[0]

    # A4 page dimensions.
    section.page_width = Mm(210)
    section.page_height = Mm(297)

    margin, gap, columns, rows, copies = calculate_a4_layout(width_mm, height_mm)
    section.top_margin = Mm(margin)
    section.bottom_margin = Mm(margin)
    section.left_margin = Mm(margin)
    section.right_margin = Mm(margin)

    # Build a table matching the automatic A4 grid.
    table = doc.add_table(rows=rows, cols=columns)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False

    for row in table.rows:
        for cell in row.cells:
            cell.width = Mm(width_mm)
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            cell.margin_top = 0
            cell.margin_bottom = 0
            cell.margin_left = 0
            cell.margin_right = 0

    for i in range(copies):
        row_idx = i // columns
        col_idx = i % columns
        cell = table.cell(row_idx, col_idx)
        paragraph = cell.paragraphs[0]
        paragraph.alignment = 1
        paragraph.paragraph_format.space_before = 0
        paragraph.paragraph_format.space_after = 0
        run = paragraph.add_run()
        image_buffer.seek(0)
        run.add_picture(image_buffer, width=Mm(width_mm), height=Mm(height_mm))
        add_cell_borders(cell)

    # Clear unused cells so the final grid remains clean.
    for i in range(copies, rows * columns):
        row_idx = i // columns
        col_idx = i % columns
        cell = table.cell(row_idx, col_idx)
        cell.text = ""

    # Force row heights where possible.
    for row in table.rows:
        row.height = Mm(height_mm)
        row.height_rule = 1  # exact

    # Save.
    output_path = OUTPUT_DIR / filename
    doc.save(output_path)
    return output_path, columns, rows, copies


@app.route("/")
def index():
    return render_template("index.html")


@app.post("/generate")
def generate():
    try:
        image_data = request.form.get("image")
        width_mm = float(request.form.get("width_mm", "30"))
        height_mm = float(request.form.get("height_mm", "30"))

        if not image_data or "," not in image_data:
            return jsonify({"error": "No cropped image was received."}), 400

        if not (5 <= width_mm <= 100 and 5 <= height_mm <= 100):
            return jsonify({"error": "Photo dimensions must be between 5 mm and 100 mm."}), 400

        encoded = image_data.split(",", 1)[1]
        photo_bytes = base64.b64decode(encoded)

        # Validate image.
        Image.open(BytesIO(photo_bytes)).verify()

        filename = f"passport_photos_{uuid.uuid4().hex[:8]}.docx"
        path, columns, rows, copies = create_word_document(
            photo_bytes, width_mm, height_mm, filename
        )

        return jsonify({
            "success": True,
            "download_url": f"/download/{filename}",
            "columns": columns,
            "rows": rows,
            "copies": copies,
            "message": f"Word document created with {copies} automatically fitted photos."
        })

    except Exception as exc:
        return jsonify({"error": str(exc)}), 500


@app.get("/download/<filename>")
def download(filename):
    path = OUTPUT_DIR / filename
    if not path.exists():
        return "File not found", 404
    return send_file(path, as_attachment=True, download_name="passport_photos_A4.docx")


if __name__ == "__main__":
    app.run(host='0.0.0.0',debug=True)
