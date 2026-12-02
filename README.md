# PrintLab

A browser-based print layout editor for arranging images, PDFs, preset labels, text, grids, and ruler guides. It runs entirely in the browser and can be hosted on GitHub Pages.

## Features

- Import images and first-page PDF previews
- Resize, move, duplicate, delete, and crop imported objects
- Add text, TOP, and FRAGILE presets
- A4 default with A5 and Letter formats plus portrait/landscape orientation
- A4 split layouts for two A5 or four A6 blocks
- Top and left rulers in millimetres or pixels
- Adjustable grid, grid visibility, and grid snapping
- Ruler-to-page guides with center and quarter-page snap points
- Exact guide positions in the sidebar
- Export to PNG or PDF, or print directly

## Local development

```powershell
npm install
npm run dev
```

Open the local URL shown by Vite.

## Build

```powershell
npm run build
```

The deployable static files are generated in `dist/`.

## GitHub Pages deployment

1. Push the repository to GitHub.
2. In **Settings → Pages**, set **Source** to **GitHub Actions**.
3. Add a workflow that runs `npm ci`, `npm run build`, uploads `dist`, and deploys it with `actions/deploy-pages`.

The included Vite configuration uses relative asset paths, so the site also works from a project GitHub Pages subdirectory.

## Browser support

Modern Chromium, Firefox, Edge, and Safari browsers are supported. PDF imports render the first page locally; no files are uploaded to a server.
