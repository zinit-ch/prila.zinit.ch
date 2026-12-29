# PrintLab

A browser-based print layout editor for arranging images, PDFs, preset labels, text, grids, and ruler guides. It runs entirely in the browser and can be hosted on GitHub Pages.

## Features

- German interface in the style of [qrcr.zinit.ch](https://qrcr.zinit.ch); light by default, dark mode via the button in the header
- Works on phones and tablets: one-finger pan, two-finger zoom, and the panels open as a sheet from the tab bar
- Import images and PDFs (rendered at 300 dpi); for PDFs with several pages you pick the page, and can change it later in the properties
- Number fields have up/down arrows (hold to repeat, Shift = steps of 10)
- Undo / redo, and a warning before leaving with unexported work
- Resize, move, rotate (Shift = 15° steps), duplicate, delete and crop objects directly on the page
- Zoom (buttons, slider, Ctrl/Cmd + mouse wheel, Fit)
- Add text (font, size in pt, colour, bold, alignment, border with style/radius/padding), TOP, and FRAGILE presets
- Built-in colour picker (saturation/hue, swatches, hex input) for text and border colours
- Exported files are named `print-layout_YYYY-MM-DD_HH-mm.pdf/png`
- Layers panel on the right: select, show/hide, delete and drag to reorder
- Show imported images/PDFs at original size and scale them from 1–100 % (PDFs = true page size, images = 96 dpi)
- A4 default with A5 and Letter formats plus portrait/landscape orientation
- A4 split layouts for two A5 or four A6 blocks
- Top and left rulers in millimetres or pixels (96 dpi)
- Grid with adjustable size, colour, transparency and layer (behind, in front of or between objects), optionally printed and exported; grid snapping
- Guides: drag down from the top ruler for horizontal lines, right from the left ruler for vertical lines; drag them back onto the ruler to remove. Objects and guides snap to guides, page centre and layout lines
- Exact guide positions in the sidebar
- Export to PNG or PDF, or print directly

## Shortcuts

| Key | Action |
| --- | --- |
| Delete / Backspace | Delete selected object |
| Arrow keys (+ Shift) | Nudge by 1 (10) mm/px |
| Ctrl/Cmd + D | Duplicate |
| Ctrl/Cmd + Z | Undo |
| Ctrl/Cmd + Shift + Z, Ctrl + Y | Redo |
| Double-click on text | Edit the text |
| Ctrl/Cmd + mouse wheel | Zoom at the pointer |
| Esc | Deselect |
| Alt while dragging | Disable snapping |
| Shift while resizing | Toggle proportional resize (set per object with “Proportional”, on by default for images) |

## Local development

```sh
npm install
npm run dev
```

Open the local URL shown by Vite.

## Source files

| File | Purpose |
| --- | --- |
| `index.html` | Page structure |
| `src/style.css` | Styling (light/dark, phone layout, print) |
| `src/main.js` | Entry point, connects the controls |
| `src/core.js` | State, units, snapping and crop geometry |
| `src/render.js` | Page, rulers, zoom, objects, selection |
| `src/interaction.js` | Mouse, touch and keyboard |
| `src/panels.js`, `src/color-picker.js` | Guides, layers, properties |
| `src/actions.js`, `src/history.js` | Object operations, undo/redo |
| `src/files.js`, `src/page-dialog.js` | Import and export, PDF page selection |
| `src/ui.js` | Toast, theme, tabs |

## Build

```sh
npm run build
```

The deployable static files are generated in `dist/`.

## GitHub Pages deployment

1. Push the repository to GitHub.
2. In **Settings → Pages**, set **Source** to **GitHub Actions**.
3. Push a `v*` tag (see [Versioning](#versioning)) or start the workflow (`.github/workflows/pages.yml`) by hand under **Actions**.

The included Vite configuration uses relative asset paths, so the site also works from a project GitHub Pages subdirectory.

## Versioning

The version badge next to the logo shows the latest Git tag (`git describe --tags`). To release a version:

```sh
git tag v1.0.0
git push origin v1.0.0
```

The workflow runs on `v*` tags. A commit after a tag shows as e.g. `v1.0.0-3-gabc1234`; without any tag the short commit hash is shown, and local builds without Git show `dev`. If a tag push does not deploy, allow tags in **Settings → Environments → github-pages → Deployment branches and tags**.

## Browser support

Modern Chromium, Firefox, Edge, and Safari browsers are supported. PDFs are rendered locally; no files are uploaded to a server.
