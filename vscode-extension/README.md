# KiCad Online

Inspect KiCad schematics, PCB layouts, 3D boards, and Bills of Materials directly beside your code in VS Code — no KiCad installation required. Cross-probe nets in sub-milliseconds, search buses and properties, track assembly fields, inspect before/after comment deltas, and resolve Git conflicts visually.

![Hierarchical schematic review and sheet explorer](https://raw.githubusercontent.com/wayri/KiCad-Online/main/vscode-extension/images/schematic-review.jpg)

## Key Features

- **Instanced WebGL2 2D Engine (`60–120 FPS`) & `O(1)` Cross-Selection:** Hardware-accelerated WebGL2 pan/zoom (`0.5–3 ms` GPU draw, `0.00%` jank on KERO), `0.27–5.10 ms` `O(1)` GPU-masked cross-probing up to `205,702` primitives, board flip, layer isolation, upright copper net labels, and 2D/3D measurement tools (`M`).
- **Universal Search, Buses & Group Highlighting:** Search across components, pins, nets, values, `${VAR}` text variables (`var:`), and fields (`prop:`). Expand KiCad bus notations (`DATA[0..7]`, `SPI{MOSI MISO SCK CS}`) and highlight entire buses, subsheets, or component groups in one click.
- **Paired Cross-Probing:** Run **KiCad: Open Paired Schematic and PCB Review** to inspect schematic and PCB side-by-side with linked selection.
- **BoM & Assembly Review:** Grouped BoM & drawing-parts table with sticky headers, variant/DNP filtering, linked schematic/PCB preview, CSV export, and testpoint/net inspection.
- **PrintView Mechanical Drawing Sheets:** Multi-sheet mechanical/assembly drawings (`A4`/`A3`/`Letter`, Modern or KiCad title block) with orthographic views (copper hidden), auto/snapped dimensions, callout notes, auto-paginated BoM tables, direct Print (`Ctrl+P`), and PDF/SVG/JSON export.
- **Git History & Visual Conflict Resolution:** Browse commit history and pinned read-only snapshots, or run **KiCad: Resolve Git Conflict Visually** to compare **Current** vs **Incoming** side-by-side with field and placement diffs before saving.
- **Design Review & Scoped `Highlight change` Deltas:** Keep local review notes in `.kicad-review.json` or connect GitHub/GitLab to read, reply to, and publish Issue/Discussion threads — and click **Highlight change** on resolved comments to inspect scoped before/after footprint and copper deltas.

## Quick Start & Universal Search

1. Open a folder containing `.kicad_sch` or `.kicad_pcb` files in VS Code.
2. Click any schematic or PCB file (or right-click → **Open With → KiCad Online**).
3. Press `Ctrl+Shift+P` for **KiCad: Open Visual Viewer**, or press `Ctrl+K` inside the viewer to search across sheets, parts, nets, and buses.

![Universal search across sheets, nets, buses, and components](https://raw.githubusercontent.com/wayri/KiCad-Online/main/vscode-extension/images/open-viewer-command.jpg)

## PCB Inspection, Copper Net Labels & UI Scaling

Pan, zoom, flip the board, focus individual copper layers, enable **Pin / pad numbers** and **Net names (2D / 3D)**, and adjust **UI scale (`90%–125%`)** in **View and page setup**.

![PCB layout inspection and project explorer in neutral-graphite UI](https://raw.githubusercontent.com/wayri/KiCad-Online/main/vscode-extension/images/pcb-inspection.jpg)

![View and page setup with copper net names, pad numbers, and proportional UI scale](https://raw.githubusercontent.com/wayri/KiCad-Online/main/vscode-extension/images/copper-net-names.jpg)

## Performance Benchmarks (WebGL2 vs. KiCanvas)

![KiCad Online WebGL2 vs KiCanvas Pan, Zoom, Memory and Cross-Selection Benchmarks](https://raw.githubusercontent.com/wayri/KiCad-Online/main/docs/images/0.20.8/benchmark-0.20.8-kicanvas.png)

## BoM Manager & Assembly

Inspect grouped parts, filter fitted/DNP footprints, cross-select directly with schematics or boards, and export visible CSV tables without modifying source design files.

![BoM table with linked schematic preview in neutral-graphite UI](https://raw.githubusercontent.com/wayri/KiCad-Online/main/vscode-extension/images/assembly-bom.jpg)

## Visual Git Conflict Resolution

Compare **Current** and **Incoming** drawing states side-by-side with property diffs and placement callouts, and choose a resolution explicitly (requires a trusted workspace; never commits or pushes automatically).

![Current and Incoming visual Git conflict comparison](https://raw.githubusercontent.com/wayri/KiCad-Online/main/vscode-extension/images/visual-merge-conflict.jpg)

## Review Comments, `Highlight change` Deltas & 3D

Inspect 3D board assemblies (STEP/VRML) and pinned review threads across Dark and Light neutral-graphite / mineral-sage themes, including 1-click **Highlight change** before/after footprint and copper deltas.

![Scoped Highlight change comment delta in neutral-graphite dark theme](https://raw.githubusercontent.com/wayri/KiCad-Online/main/docs/images/0.20.8/comments-delta-dark.jpg)

![Scoped Highlight change comment delta in mineral-sage light theme](https://raw.githubusercontent.com/wayri/KiCad-Online/main/docs/images/0.20.8/comments-delta-light.jpg)

![Interactive 3D board inspection](https://raw.githubusercontent.com/wayri/KiCad-Online/main/docs/images/0.12.85/04-3d.jpg)

## What's New in 0.20.11

- **Instant First-Open 3D & Layout Responsiveness:** `5.6×` faster 3D first-frame on 12-layer `BerkeleyLab/Marble` (`13.3 s` → `2.39 s`) via `O(1)` spatial drill-bore indexing, direct `Earcut` substrate extrusion, and lazy hidden inner-plane loading; `11.2×` lower worst-case orbit frame while 3D STEP/VRML models stream in (`0` LongTasks); and faster Layout startup via deferred hidden BoM/ratsnest parsing and single-pass WebGL2 compilation.
- **Zero 3D Z-Fighting & Hollow Plated Drills:** Deterministic depth ordering across Normal, X-Ray, and Full-Net 3D modes, non-copper drawing-layer pad filtering, open hollow via/THT drill bores, and shaded 3D net-highlight overlays.
- **Workspace Chrome & Probe Callout Polish:** Flush edge-to-edge sidebars, non-clipping single-row toolbars, floating `Highlighted` HUD pill, isolated 3D split-view bounds, universal outside-click / `Escape` menu dismissal, and accurate 2D/3D Bezier probe callout anchors.

## Compatibility, Limits & Companion Editions

- **KiCad versions:** Supports KiCad **8, 9, and 10** `.kicad_sch` and `.kicad_pcb` files (reference fixtures use KiCad 10; newer formats open with a preview warning). [Compatibility details](https://github.com/wayri/kiview-marketplace-assets/blob/main/COMPATIBILITY.md).
- **Read-only by default:** Drawings are read-only during inspection; conflict replacement is an explicit write. Saved ERC/DRC reports are displayed rather than recomputed by native KiCad engines. Validate sign-off decisions in native tools.
- **Browser companions:** Also available for [Chrome / Edge](https://github.com/wayri/kiview-marketplace-assets/blob/main/CHROME-HOME.md) and [Firefox](https://github.com/wayri/KiCad-Online/blob/main/docs/FIREFOX.md) (separate packages; this VSIX is for VS Code).
- **Guides & Support:** [Full VS Code Guide](https://github.com/wayri/kiview-marketplace-assets/blob/main/VSCODE-GUIDE.md) · [GitHub Project](https://github.com/wayri/KiCad-Online) · [Support](mailto:support.kivi@sigharmonic.com)

## Demo Board Acknowledgements & License

Thanks to the wayri/KERO, KiCad PIC Programmer, OLIMEX ESP32-P4 / ESP32-PoE, Berkeley Lab Marble, and Ttl/FMCW3 authors for the public designs used in benchmarks and screenshots ([board credits](https://github.com/wayri/KiCad-Online/blob/main/docs/DEMO-BOARD-CREDITS.md); no endorsement implied).

Copyright © 2026 Yawar B (wayri). Source-available license; paid software distribution and monetized hosting require written permission. See packaged `LICENSE.txt`. Third-party licenses remain applicable.
