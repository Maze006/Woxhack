"""
STEMSense integrated OCR & local workspace service:
- Equation image -> LaTeX, fully local (pix2tex)
- Local preference persistence across origins/ports/sessions
- Optional static serving of ../app/dist so one process can host everything

Run:  .venv/Scripts/python -m uvicorn main:app --host 127.0.0.1 --port 8000
"""

from __future__ import annotations

import io
import json
import os
import threading
from pathlib import Path
from typing import Any

os.environ.setdefault("NO_ALBUMENTATIONS_UPDATE", "1")

from fastapi import Body, FastAPI, File, HTTPException, UploadFile  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from fastapi.staticfiles import StaticFiles  # noqa: E402
from PIL import Image, UnidentifiedImageError  # noqa: E402

MAX_BYTES = 8 * 1024 * 1024
MAX_SIDE = 4000
HERE = Path(__file__).resolve().parent
PREFS_FILE = HERE / ".preferences.json"
DIST_DIR = HERE.parent / "app" / "dist"

app = FastAPI(title="STEMSense Integrated OCR & Workspace", version="1.1")

# Only local origins: the dev server, a local preview build, and the Chrome/Edge extension.
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"^(https?://(localhost|127\.0\.0\.1)(:\d+)?|chrome-extension://[a-p]{32})$",
    allow_methods=["GET", "POST", "PUT", "OPTIONS"],
    allow_headers=["*"],
)

_model = None
_model_lock = threading.Lock()
_prefs_lock = threading.Lock()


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
@app.get("/api/ocr/health")
def health() -> dict[str, Any]:
    return {"status": "ok", "model_loaded": _model is not None}


@app.get("/preferences")
@app.get("/api/ocr/preferences")
def get_preferences() -> dict[str, Any]:
    with _prefs_lock:
        if not PREFS_FILE.is_file():
            return {}
        try:
            data = json.loads(PREFS_FILE.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else {}
        except OSError:
            return {}
        except ValueError:
            return {}


@app.post("/preferences")
@app.post("/api/ocr/preferences")
def save_preferences(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Preferences must be a JSON object.")
    raw = json.dumps(payload, indent=2)
    if len(raw) > 64 * 1024:
        raise HTTPException(status_code=413, detail="Preferences payload is too large.")
    with _prefs_lock:
        tmp = PREFS_FILE.with_suffix(".tmp")
        tmp.write_text(raw, encoding="utf-8")
        tmp.replace(PREFS_FILE)
    return {"status": "saved"}


@app.post("/ocr/equation")
@app.post("/api/ocr/equation")
async def ocr_equation(image: UploadFile = File(...)) -> dict[str, Any]:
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


if (DIST_DIR / "index.html").is_file():
    app.mount("/", StaticFiles(directory=str(DIST_DIR), html=True), name="app")
