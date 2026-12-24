# WebMolViz

[中文说明](README.zh-CN.md)

View molecular structures, orbitals and vibrations in the browser. Drop in a file and look at it. Everything is parsed, computed and rendered on your own computer: there is no server and files are never uploaded.

![Caffeine with its HOMO](docs/screenshot.png)

## Features

- **Files:** XYZ, Gaussian (gjf, log, fchk), ORCA (inp, out), Molden, cube, CIF, PDB, MOL/SDF, MOL2, POSCAR, Turbomole coord
- **Orbitals:** energies, HOMO–LUMO gap and isosurfaces from Molden, fchk and cube files
- **Styles:** one-click presets, your own presets, and import of Chemcraft style files
- **Images:** transparent PNG up to 7200 px wide, plus JPG, WebP and SVG (SVG without orbitals)
- **Editing:** add, remove and change bonds; measure distances, angles and dihedrals
- **Also:** vibrations, optimization steps, unit cells, English and Chinese interface
- **Website:** autosave, share links, offline use, and refresh when a file changes (Chrome and Edge)

## Privacy

- The site's security policy only lets the page contact its own address.
- Open files are autosaved, unencrypted, in your browser. Close a file with ✕ to remove it.
- A share link contains the structure itself. Anyone with the link can read it.

## Run it locally

Needs Python 3.

```bash
python3 web/build.py
```

```bash
python3 -m http.server 8000 --bind 127.0.0.1 --directory web/site
```

Then open http://localhost:8000.

- **Single offline file:** `python3 tools/offline.py` writes `dist/webmolviz-offline.html`
- **Mac app** (macOS 12 or later, needs Apple's command line tools): `cd mac && bash build.sh`

## Development

| Folder | Contents |
|---|---|
| `app/` | The viewer: parsers, rendering, orbitals, interface. No build step or framework |
| `web/` | Website additions: autosave, share links, offline cache |
| `mac/` | Swift shell for the Mac app |
| `tests/` | Parser and browser tests |
| `tools/` | Offline build and the check for private data |

```bash
npm install && npx playwright install chromium
```

```bash
npm run check && npm run build && npm test
```

Every push to `main` is checked, tested and then published to GitHub Pages. Interface text is written in Chinese in the source and translated in `app/i18n.js`; code comments are mostly Chinese.

## Known limits

- `.chk` and `.gbw` need `formchk` or `orca_2mkl` first. The Mac app runs them for you if they are installed.
- Orbital shapes are not available from plain `.log` or `.out` files.
- Tested in Chromium. Safari has had little testing.

## Third-party software

[three.js](https://threejs.org) (MIT) and [3Dmol.js](https://3dmol.org) (BSD-3-Clause); see [THIRD_PARTY.txt](THIRD_PARTY.txt). Chemcraft, Gaussian, ORCA and Turbomole are products of their owners. This project is not affiliated with them.
