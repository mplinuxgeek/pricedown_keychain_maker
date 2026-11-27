# Pricedown Keychain Maker

Generate a multi-colour 3D-printable name keychain: a name in the Pricedown
font above a row of stars, with layered black/white outlines and a key ring loop.

**Web app:** https://mplinuxgeek.github.io/pricedown_keychain_maker/

- Adjust the name, stars, outlines, layer heights and key ring in the browser.
- Download a multi-colour 3MF (one object, three coloured parts) or one STL per colour.
- Every setting is stored in the URL, so a link reopens the exact design.

## Contents

- `web/`: static web app (see `web/README.md`). Deployed to GitHub Pages by
  `.github/workflows/pages.yml` on every push to `main`.
- `pricedown_keychain.scad`: the original OpenSCAD version.
- `Pricedown Bl.otf`: the font used by both.
