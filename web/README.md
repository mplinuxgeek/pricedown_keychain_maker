# Pricedown Keychain Maker

Static, browser-only port of `../pricedown_keychain.scad`. No server code.

- `site/`: the deployable site (`index.html`, `style.css`, `app.js`).
  Upload it to any static host, or open `site/index.html` directly from disk.
  The Pricedown font is bundled into `app.js`; other fonts can be loaded in the UI.
- `src/`: sources. `geometry.js` (2D outlines via Clipper), `mesh.js`
  (extrusion, STL and 3MF export), `main.js` (UI and three.js preview).

Rebuild after editing `src/`:

    npm install
    npm run build
