# STEMSense

Explore STEM content by ear and keyboard, or one step at a time: equations, plots, state machines and circuits.
Everything runs on your own computer. Everything it reads is worked out by fixed rules, not AI, and nothing is sent to a server.
For formulas it cannot name, Chrome's own on-device AI can offer a guess if you ask. It is always labelled as a guess.

## What's in the repository

| Folder | What it is |
| --- | --- |
| `app/` | The web app (Vite, React, TypeScript) and the browser extension source |
| `app/src/modules/` | The four content modules: `equation`, `plot`, `statemachine`, `circuit` |
| `app/src/ingest/` | Equation-image reading (OCR client), PDF import and the plot digitizer |
| `app/src/extension/` | The Chrome/Edge extension: finds equations on any web page |
| `ocr-service/` | Optional local service that turns an equation image into LaTeX (pix2tex) |

## Run the web app

Needs Node.js 20 or newer.

```
cd app
npm install
npm run dev
```

Open the address it prints (usually http://localhost:5173). Try a sample from the Samples list, then press Tab to reach the explorer and use the arrow keys. Press `?` for every key.

Other commands, all run inside `app/`:

```
npm test                 # unit and component tests (Vitest)
npx tsc -b               # type check
npm run lint             # oxlint
npm run build            # production build into app/dist
npm run preview          # serve app/dist at http://localhost:4173
```

## Run the OCR service (optional, for equation images)

The app works without it. You only need it for "Read an equation image…", pasting a screenshot of an equation, and "Read region as an equation" in PDF import. The LaTeX it reads is always put in the paste box for you to check before anything is spoken.

Needs Python 3.10 to 3.13.

Windows:

```
cd ocr-service
python -m venv .venv
.venv\Scripts\pip install torch==2.6.0 torchvision==0.21.0 --index-url https://download.pytorch.org/whl/cpu
.venv\Scripts\pip install -r requirements.txt
.venv\Scripts\python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

macOS or Linux:

```
cd ocr-service
python3 -m venv .venv
.venv/bin/pip install torch==2.6.0 torchvision==0.21.0 --index-url https://download.pytorch.org/whl/cpu
.venv/bin/pip install -r requirements.txt
.venv/bin/python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

The first start downloads the pix2tex model once; after that it works offline. Check it with http://127.0.0.1:8000/health.

The service only accepts requests from `localhost`, `127.0.0.1` and the extension, so equation images work with `npm run dev` or `npm run preview` on the same computer, not from a deployed website.

## Import from a PDF

Press "Import from a PDF…" under the paste box and choose a PDF. Pick a page, then select a region by dragging over the page or by typing its edges as percentages.

- **Read region as an equation** sends the region to the OCR service (above) and puts the LaTeX in the paste box.
- **Digitize as a plot** turns a chart into a table and opens it in the plot explorer. Select only the plotting area, inside the axes, and type the axis values at the region's edges. The curve's colour is found automatically (or dark ink for black and white charts); axes and grid lines are skipped. The values are measured from pixels, so they are approximate.

## The browser extension (Chrome or Edge)

Build it:

```
cd app
npm run build:extension
```

Then load it:

1. Open `chrome://extensions` (or `edge://extensions`) and turn on Developer mode.
2. Choose "Load unpacked" and pick the `app/dist-extension` folder.

Use it on any page with maths written in MathML, KaTeX, MathJax or on Wikipedia:

- **Alt+Shift+M** opens the side panel on the equation at the cursor, or the first one in view.
- **M** on its own does the same while the side panel is open. It is ignored while you type in a field.
- **Copy a formula** while the side panel is open to explain it: an equation on the page, LaTeX, or plain text such as `x^2 + 3x = 5`. From a PDF or another program, copy it and paste it into the side panel. Other text you copy is ignored.
- **Alt+Shift+.** and **Alt+Shift+,** move to the next and previous equation.
- Right-click an equation and choose "Explore this equation with STEMSense", or click the toolbar button.

The equation opens in a side panel with the same explorer and speech as the web app, and is outlined on the page. You can change the shortcuts at `chrome://extensions/shortcuts`.
