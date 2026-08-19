# Passport Photo Studio - Flask

A small Flask application for creating print-ready passport/photo sheets.

## Features

- Upload an image
- Interactive crop area
- Crop aspect ratio follows the selected physical photo dimensions
- Preset sizes:
  - 3 × 3 cm
  - 4 × 5 cm
  - 3.5 × 4.5 cm
  - 2.5 × 3.5 cm
- Custom width and height in millimetres
- Choose number of copies
- Automatic A4 layout calculation
- Live A4 preview
- Generate a Word `.docx` file
- Photos are inserted using physical millimetre dimensions

## 1. Create a virtual environment

Windows:

```bash
python -m venv venv
venv\Scripts\activate
```

## 2. Install packages

```bash
pip install -r requirements.txt
```

## 3. Start Flask

```bash
python app.py
```

Open:

http://127.0.0.1:5000

## How it works

1. Select an image.
2. Choose a preset or enter custom width/height.
3. Move the crop area around the image.
4. Choose the number of copies.
5. Check the A4 preview.
6. Click **Generate Word document**.
7. The Word file downloads automatically.

## Important printing note

The Word document uses A4 dimensions and millimetre-based image sizes. When printing, choose:

- Paper: A4
- Scale: 100% / Actual size
- Do not use "Fit to page"

Printer margins can vary. The application uses an 8 mm page margin to leave a practical printable area.
