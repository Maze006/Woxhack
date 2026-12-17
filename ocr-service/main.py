"""
STEMSense OCR service (plan.md §6.6): equation image -> LaTeX, fully local (pix2tex).

Run:  .venv/Scripts/python -m uvicorn main:app --host 127.0.0.1 --port 8000
API:  GET  /health          -> {"status": "ok", "model_loaded": bool}
      POST /ocr/equation    multipart field "image" (PNG/JPEG/WebP) -> {"latex": str, "width": int, "height": int}

The LaTeX is always shown to the user for correction before it is parsed, so OCR mistakes are
never spoken silently.
"""

from __future__ import annotations

import io
import os
import threading

os.environ.setdefault("NO_ALBUMENTATIONS_UPDATE", "1")

from fastapi import FastAPI, File, HTTPException, UploadFile  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from PIL import Image, UnidentifiedImageError  # noqa: E402

MAX_BYTES = 8 * 1024 * 1024
MAX_SIDE = 4000

app = FastAPI(title="STEMSense OCR", version="1.0")

# Only local origins: the dev server, a local preview build, and the Chrome/Edge extension.
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"^(https?://(localhost|127\.0\.0\.1)(:\d+)?|chrome-extension://[a-p]{32})$",
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

_model = None
_model_lock = threading.Lock()


def get_model():
    """Load pix2tex once (takes a few seconds); later calls reuse it."""
    global _model
    if _model is None:
        with _model_lock:
            if _model is None:
                from pix2tex.cli import LatexOCR

                _model = LatexOCR()
    return _model


@app.on_event("startup")
def warm_up() -> None:
    # Load in the background so /health answers immediately.
    threading.Thread(target=get_model, daemon=True).start()


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "model_loaded": _model is not None}


@app.post("/ocr/equation")
async def ocr_equation(image: UploadFile = File(...)) -> dict:
    data = await image.read()
    if not data:
        raise HTTPException(status_code=400, detail="The image is empty.")
    if len(data) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="The image is larger than 8 MB.")
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
    except (UnidentifiedImageError, OSError):
        raise HTTPException(status_code=415, detail="That file is not a readable image.")
    if max(img.size) > MAX_SIDE:
        img.thumbnail((MAX_SIDE, MAX_SIDE))
    # pix2tex expects dark ink on a light background; flatten transparency onto white.
    if img.mode in ("RGBA", "LA", "P"):
        img = img.convert("RGBA")
        bg = Image.new("RGBA", img.size, (255, 255, 255, 255))
        bg.alpha_composite(img)
        img = bg
    img = img.convert("RGB")
    try:
        latex = get_model()(img)
    except Exception as e:  # model errors should not crash the service
        raise HTTPException(status_code=500, detail=f"Recognition failed: {e}")
    latex = (latex or "").strip()
    if not latex:
        raise HTTPException(status_code=422, detail="No equation was recognised in this image.")
    return {"latex": latex, "width": img.width, "height": img.height}
