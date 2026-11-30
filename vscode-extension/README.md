# KiCad Online

Inspect KiCad schematics, PCB layouts, 3D boards, and Bills of Materials directly beside your code in VS Code — no KiCad installation required. Cross-probe nets, search buses and properties, track assembly fields, pin review notes, and resolve Git conflicts visually.

![Schematic review inside VS Code](https://raw.githubusercontent.com/wayri/kiview-marketplace-assets/634d2135944e9d2601b178864514df8d9aa9243a/schematic-review.jpg)

## Key Features

- **Fast Schematic & PCB Viewer:** Smooth 60 FPS pan/zoom, board flip, layer focus/isolation, upright copper net labels, and 2D/3D measurement tools (`M`).
- **Universal Search, Buses & Group Highlighting:** Search across components, pins, nets, values, `${VAR}` text variables (`var:`), and fields (`prop:`). Expand KiCad bus notations (`DATA[0..7]`, `SPI{MOSI MISO SCK CS}`) and highlight entire buses, subsheets, or component groups in one click.
- **Paired Cross-Probing:** Run **KiCad: Open Paired Schematic and PCB Review** to inspect schematic and PCB side-by-side with linked selection.
- **BoM & Assembly Review:** Full-width grouped BoM table with sticky headers, variant/DNP highlighting, column customization, CSV export, and testpoint/net inspection.
- **PrintView Mechanical Drawing Sheets:** Multi-sheet mechanical/assembly drawings (`A4`/`A3`/`Letter`, Modern or KiCad title block) with orthographic views (copper hidden), auto/snapped dimensions, callout notes, auto-paginated BoM tables, direct Print (`Ctrl+P`), and PDF/SVG/JSON export.
- **Git History & Visual Conflict Resolution:** Browse commit history and pinned read-only snapshots, or run **KiCad: Resolve Git Conflict Visually** to compare **Current** vs **Incoming** visually before saving.
- **Design Review & Collaboration:** Keep local review notes in `.kicad-review.json` or connect GitHub/GitLab to read, reply to, and publish Issue/Discussion threads with optional screenshots.

## Quick Start

1. Open a folder containing `.kicad_sch` or `.kicad_pcb` files in VS Code.
2. Click any schematic or PCB file (or right-click → **Open With → KiCad Online**).
3. Or press `Ctrl+Shift+P` and run **KiCad: Open Visual Viewer**.

![Open the visual viewer from the VS Code Command Palette](https://raw.githubusercontent.com/wayri/kiview-marketplace-assets/634d2135944e9d2601b178864514df8d9aa9243a/open-viewer-command.jpg)

## PCB Inspection & Copper Net Labels

Pan, zoom, flip the board, focus individual copper layers, and enable **Layers → Net names** to display upright trace and zone labels.

![PCB inspection and drawing tools](https://raw.githubusercontent.com/wayri/kiview-marketplace-assets/634d2135944e9d2601b178864514df8d9aa9243a/pcb-inspection.jpg)

![Copper net names in the installed VS Code extension](https://raw.githubusercontent.com/wayri/kiview-marketplace-assets/634d2135944e9d2601b178864514df8d9aa9243a/copper-net-names.jpg)

## BoM Manager & Assembly

Inspect grouped parts, filter fitted/DNP footprints, cross-select directly with the board, and export visible CSV tables without modifying source design files.

![KiCad-style BoM field table](https://raw.githubusercontent.com/wayri/kiview-marketplace-assets/634d2135944e9d2601b178864514df8d9aa9243a/assembly-bom.jpg)

## Visual Git Conflict Resolution

Compare **Current** and **Incoming** drawing states side-by-side and choose a resolution explicitly (requires a trusted workspace; never commits or pushes automatically).

![Current and Incoming conflict comparison](https://raw.githubusercontent.com/wayri/kiview-marketplace-assets/634d2135944e9d2601b178864514df8d9aa9243a/visual-merge-conflict.jpg)

## 3D & Review Comments (Shared Viewer)

The shared viewer engine also powers 3D board inspection and pinned review comments (shown below in the shared browser viewer using public demo boards).

![KiCad Online shared 3D viewer](https://raw.githubusercontent.com/wayri/KiCad-Online/main/docs/images/0.12.85/04-3d.jpg)

![Saved local review with severity and state](https://raw.githubusercontent.com/wayri/KiCad-Online/main/docs/images/0.12.85/06-comments.jpg)

![Local comment composer](https://raw.githubusercontent.com/wayri/KiCad-Online/main/docs/images/0.12.85/08-comment-composer.jpg)

## What's New in 0.20.8

- **Instanced Analytic-SDF + Stencil WebGL2 2D Engine & `O(1)` Cross-Selection:** Hardware-accelerated WebGL2 rendering (`60–120 FPS`, `0.5–3 ms` GPU draw, `0.00%` jank on KERO, `21.45 MB` JS heap vs `38.37 MB` KiCanvas on ESP32-P4, `2.08 s` local load on 42 MB / 205k-primitive Marble) and `0.27–5.10 ms` `O(1)` GPU-masked cross-probing.
- **Scoped `✨ Highlight change` Comment Deltas:** 1-click before/after geometry diff, movement/rotation callout pill, and 3D focus on resolved or cross-revision review comments.
- **Major UI & Chrome Overhaul:** Balanced toolbars, unified single `42px` icon rail, `420px` slide-over View & Page Setup drawer, upgraded Comments catalog & composer, custom thin scrollbars, and full Dark / Light / VS Code theme parity.

## Compatibility, Limits & Companion Editions

- **KiCad versions:** Supports KiCad **8, 9, and 10** `.kicad_sch` and `.kicad_pcb` files (reference fixtures use KiCad 10; newer formats open with a preview warning). [Compatibility details](https://github.com/wayri/kiview-marketplace-assets/blob/main/COMPATIBILITY.md).
- **Read-only by default:** Drawings are read-only during inspection; conflict replacement is an explicit write. Saved ERC/DRC reports are displayed rather than recomputed by native KiCad engines. Validate sign-off decisions in native tools.
- **Browser companions:** Also available for [Chrome / Edge](https://github.com/wayri/kiview-marketplace-assets/blob/main/CHROME-HOME.md) and [Firefox](https://github.com/wayri/KiCad-Online/blob/main/docs/FIREFOX.md) (separate packages; this VSIX is for VS Code).
- **Guides & Support:** [Full VS Code Guide](https://github.com/wayri/kiview-marketplace-assets/blob/main/VSCODE-GUIDE.md) · [GitHub Project](https://github.com/wayri/KiCad-Online) · [Support](mailto:support.kivi@sigharmonic.com)

## Demo Board Acknowledgements & License

Thanks to the KiCad PIC Programmer, OLIMEX ESP32-PoE, Berkeley Lab Marble, and Ttl/FMCW3 authors for the public designs used in screenshots ([board credits](https://github.com/wayri/KiCad-Online/blob/main/docs/DEMO-BOARD-CREDITS.md); no endorsement implied).

Copyright © 2026 Yawar B (wayri). Source-available license; paid software distribution and monetized hosting require written permission. See packaged `LICENSE.txt`. Third-party licenses remain applicable.
