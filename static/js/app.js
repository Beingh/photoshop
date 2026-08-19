const photoInput = document.getElementById("photoInput");
const canvas = document.getElementById("cropCanvas");
const ctx = canvas.getContext("2d", { alpha: false });
const widthMm = document.getElementById("widthMm");
const heightMm = document.getElementById("heightMm");
const dimensionsGroup = document.getElementById("dimensionsGroup");
const generateBtn = document.getElementById("generateBtn");
const resetCrop = document.getElementById("resetCrop");
const zoom = document.getElementById("zoom");
const statusBox = document.getElementById("status");
const a4Page = document.getElementById("a4Page");
const capacity = document.getElementById("capacity");
const layoutInfo = document.getElementById("layoutInfo");

const image = new Image();
const A4 = { width: 210, height: 297, margin: 8, gap: 2 };

let imageLoaded = false;
let displayScale = 1;
let zoomValue = 1;
let cropPreviewUrl = "";
let drawQueued = false;
let previewTimer = 0;

let crop = { x: 0, y: 0, width: 0, height: 0 };
let drag = null;

photoInput.addEventListener("change", function () {
    const file = this.files[0];

    if (!file) return;
    if (!file.type.startsWith("image/")) {
        alert("Please select an image.");
        return;
    }

    const reader = new FileReader();
    reader.onload = function (event) {
        image.onload = function () {
            imageLoaded = true;
            zoomValue = 1;
            zoom.value = "1";
            zoom.disabled = false;
            cropPreviewUrl = "";
            setCrop(0, 0, 0, 0);
            fitCanvas();
            setStatus("Drag on the photo to crop it first.");
        };
        image.src = event.target.result;
    };
    reader.readAsDataURL(file);
});

window.addEventListener("resize", debounce(function () {
    if (imageLoaded) {
        fitCanvas();
    }
}, 120));

zoom.addEventListener("input", function () {
    zoomValue = Number(this.value) || 1;
    fitCanvas();
});

document.querySelectorAll(".presets button").forEach(function (button) {
    button.addEventListener("click", function () {
        if (!hasCrop()) return;
        widthMm.value = this.dataset.w;
        heightMm.value = this.dataset.h;
        updateA4Preview();
    });
});

[widthMm, heightMm].forEach(function (input) {
    input.addEventListener("input", updateA4Preview);
});

canvas.addEventListener("pointerdown", function (event) {
    if (!imageLoaded) return;

    canvas.setPointerCapture(event.pointerId);
    const point = getCanvasPoint(event);

    if (isInsideCrop(point)) {
        drag = {
            mode: "move",
            startX: point.x,
            startY: point.y,
            cropX: crop.x,
            cropY: crop.y
        };
    } else {
        drag = {
            mode: "draw",
            startX: point.x,
            startY: point.y
        };
        setCrop(point.x, point.y, 0, 0, false);
    }
});

canvas.addEventListener("pointermove", function (event) {
    if (!drag || !imageLoaded) return;

    const point = getCanvasPoint(event);

    if (drag.mode === "move") {
        const x = clamp(drag.cropX + point.x - drag.startX, 0, canvas.width - crop.width);
        const y = clamp(drag.cropY + point.y - drag.startY, 0, canvas.height - crop.height);
        setCrop(x, y, crop.width, crop.height, false);
    } else {
        const x = Math.min(drag.startX, point.x);
        const y = Math.min(drag.startY, point.y);
        const width = Math.abs(point.x - drag.startX);
        const height = Math.abs(point.y - drag.startY);
        setCrop(x, y, width, height, false);
    }
});

canvas.addEventListener("pointerup", finishDrag);
canvas.addEventListener("pointercancel", finishDrag);

resetCrop.addEventListener("click", function () {
    setCrop(0, 0, 0, 0);
    setStatus(imageLoaded ? "Drag on the photo to crop it first." : "");
});

generateBtn.addEventListener("click", async function () {
    const croppedImage = createCroppedImage(1200, 0.95);
    if (!croppedImage) return;

    const formData = new FormData();
    formData.append("image", croppedImage);
    formData.append("width_mm", widthMm.value);
    formData.append("height_mm", heightMm.value);

    generateBtn.disabled = true;
    generateBtn.textContent = "Creating Word document...";
    setStatus("Creating the Word document...");

    try {
        const response = await fetch("/generate", {
            method: "POST",
            body: formData
        });
        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || "Something went wrong.");
        }

        setStatus(data.message);
        window.location.href = data.download_url;
    } catch (error) {
        alert(error.message);
        setStatus(error.message);
    } finally {
        generateBtn.disabled = !hasCrop();
        generateBtn.textContent = "Generate Word document";
    }
});

function finishDrag() {
    if (!drag) return;
    drag = null;

    if (crop.width < 8 || crop.height < 8) {
        setCrop(0, 0, 0, 0);
        setStatus("Crop area is too small. Drag a larger area.");
        return;
    }

    finalizeCrop();
}

function fitCanvas() {
    const stage = canvas.parentElement;
    const maxWidth = Math.min(stage.clientWidth - 24, 760);
    const maxHeight = 620;
    const baseScale = Math.min(maxWidth / image.width, maxHeight / image.height, 1);
    const nextScale = baseScale * zoomValue;
    const previousWidth = canvas.width || image.width * nextScale;
    const previousHeight = canvas.height || image.height * nextScale;
    const ratioX = previousWidth ? (image.width * nextScale) / previousWidth : 1;
    const ratioY = previousHeight ? (image.height * nextScale) / previousHeight : 1;

    displayScale = nextScale;
    canvas.width = Math.max(1, Math.round(image.width * displayScale));
    canvas.height = Math.max(1, Math.round(image.height * displayScale));

    if (hasCrop()) {
        crop.x *= ratioX;
        crop.y *= ratioY;
        crop.width *= ratioX;
        crop.height *= ratioY;
        keepCropInBounds();
    }

    scheduleDraw();
    updateA4Preview();
}

function setCrop(x, y, width, height, shouldFinalize = true) {
    crop = { x, y, width, height };
    keepCropInBounds();
    scheduleDraw();

    if (shouldFinalize) {
        finalizeCrop();
    } else {
        const enabled = hasCrop();
        dimensionsGroup.classList.toggle("is-locked", !enabled);
        dimensionsGroup.setAttribute("aria-disabled", String(!enabled));
        widthMm.disabled = !enabled;
        heightMm.disabled = !enabled;
        document.querySelectorAll(".presets button").forEach(function (button) {
            button.disabled = !enabled;
        });
    }
}

function finalizeCrop() {
    setFormEnabled(hasCrop());
    clearTimeout(previewTimer);
    previewTimer = setTimeout(function () {
        cropPreviewUrl = hasCrop() ? createCroppedImage(360, 0.8) : "";
        updateA4Preview();
    }, 80);
}

function scheduleDraw() {
    if (drawQueued) return;
    drawQueued = true;
    requestAnimationFrame(function () {
        drawQueued = false;
        drawCanvas();
    });
}

function drawCanvas() {
    if (!imageLoaded) {
        ctx.fillStyle = "#111827";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        return;
    }

    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

    if (!hasCrop()) return;

    ctx.save();
    ctx.fillStyle = "rgba(0, 0, 0, 0.52)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.clearRect(crop.x, crop.y, crop.width, crop.height);
    ctx.drawImage(
        image,
        crop.x / displayScale,
        crop.y / displayScale,
        crop.width / displayScale,
        crop.height / displayScale,
        crop.x,
        crop.y,
        crop.width,
        crop.height
    );

    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.strokeRect(crop.x, crop.y, crop.width, crop.height);
    ctx.restore();
}

function updateA4Preview() {
    const width = Number(widthMm.value);
    const height = Number(heightMm.value);
    const validSize = width >= 5 && width <= 100 && height >= 5 && height <= 100;

    a4Page.innerHTML = "";

    if (!hasCrop() || !validSize) {
        layoutInfo.textContent = "A4";
        capacity.textContent = hasCrop()
            ? "Enter width and height between 5 mm and 100 mm."
            : "Crop the photo first, then choose size.";
        generateBtn.disabled = true;
        return;
    }

    const usableWidth = A4.width - A4.margin * 2;
    const usableHeight = A4.height - A4.margin * 2;
    const columns = Math.max(1, Math.floor((usableWidth + A4.gap) / (width + A4.gap)));
    const rows = Math.max(1, Math.floor((usableHeight + A4.gap) / (height + A4.gap)));
    const copies = columns * rows;

    a4Page.style.setProperty("--margin", `${A4.margin / A4.width * 100}%`);

    for (let index = 0; index < copies; index += 1) {
        const col = index % columns;
        const row = Math.floor(index / columns);
        const photo = document.createElement("div");
        photo.className = "a4-photo";
        photo.style.left = `${(A4.margin + col * (width + A4.gap)) / A4.width * 100}%`;
        photo.style.top = `${(A4.margin + row * (height + A4.gap)) / A4.height * 100}%`;
        photo.style.width = `${width / A4.width * 100}%`;
        photo.style.height = `${height / A4.height * 100}%`;

        if (cropPreviewUrl) {
            photo.style.backgroundImage = `url("${cropPreviewUrl}")`;
        }

        a4Page.appendChild(photo);
    }

    layoutInfo.textContent = `${columns} x ${rows}`;
    capacity.textContent = `${copies} photos will automatically fit on one A4 Word page.`;
    generateBtn.disabled = false;
}

function createCroppedImage(targetWidth, quality) {
    if (!hasCrop()) {
        alert("Please crop the image first.");
        return null;
    }

    const sourceX = crop.x / displayScale;
    const sourceY = crop.y / displayScale;
    const sourceWidth = crop.width / displayScale;
    const sourceHeight = crop.height / displayScale;
    const outputCanvas = document.createElement("canvas");
    const outputContext = outputCanvas.getContext("2d");

    outputCanvas.width = targetWidth;
    outputCanvas.height = Math.max(1, Math.round(targetWidth * sourceHeight / sourceWidth));
    outputContext.imageSmoothingEnabled = true;
    outputContext.imageSmoothingQuality = "high";
    outputContext.drawImage(
        image,
        sourceX,
        sourceY,
        sourceWidth,
        sourceHeight,
        0,
        0,
        outputCanvas.width,
        outputCanvas.height
    );

    return outputCanvas.toDataURL("image/jpeg", quality);
}

function setFormEnabled(enabled) {
    dimensionsGroup.classList.toggle("is-locked", !enabled);
    dimensionsGroup.setAttribute("aria-disabled", String(!enabled));
    widthMm.disabled = !enabled;
    heightMm.disabled = !enabled;
    document.querySelectorAll(".presets button").forEach(function (button) {
        button.disabled = !enabled;
    });
    generateBtn.disabled = !enabled;
    if (enabled) {
        setStatus("Now choose width and height. The A4 preview updates live.");
    }
    updateA4Preview();
}

function hasCrop() {
    return imageLoaded && crop.width >= 8 && crop.height >= 8;
}

function isInsideCrop(point) {
    return hasCrop()
        && point.x >= crop.x
        && point.x <= crop.x + crop.width
        && point.y >= crop.y
        && point.y <= crop.y + crop.height;
}

function keepCropInBounds() {
    crop.width = clamp(crop.width, 0, canvas.width);
    crop.height = clamp(crop.height, 0, canvas.height);
    crop.x = clamp(crop.x, 0, Math.max(0, canvas.width - crop.width));
    crop.y = clamp(crop.y, 0, Math.max(0, canvas.height - crop.height));
}

function getCanvasPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return {
        x: (event.clientX - rect.left) * (canvas.width / rect.width),
        y: (event.clientY - rect.top) * (canvas.height / rect.height)
    };
}

function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
}

function debounce(callback, delay) {
    let timer = 0;
    return function () {
        clearTimeout(timer);
        timer = setTimeout(callback, delay);
    };
}

function setStatus(message) {
    statusBox.textContent = message;
}

setFormEnabled(false);
