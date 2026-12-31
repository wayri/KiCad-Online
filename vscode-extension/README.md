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

## Performance benchmarks

This comparison measures KiCad Online's browser Layout viewer on Chrome 159. KiCad Online recorded the lowest viewport-ready time on cold Marble at **2,547 ms**. HuaQiu recorded the lowest Marble wheel p95 at **9.9 ms** and final draw at **4 ms**. On warm KERO, KiCad Online recorded the lowest wheel p95 at **11.5 ms** and HuaQiu reached the viewport first at **85 ms**. VS Code host performance remains unmeasured by this comparison.

[Benchmark chart](https://raw.githubusercontent.com/wayri/KiCad-Online/main/docs/images/0.68.20/benchmark-0.68.20-5viewer.svg) · [Full results and trial conditions](https://github.com/wayri/KiCad-Online/blob/main/docs/BENCHMARKS.md)

## BoM Manager & Assembly

Inspect grouped parts, filter fitted/DNP footprints, cross-select directly with schematics or boards, and export visible CSV tables without modifying source design files.

![BoM table with linked schematic preview in neutral-graphite UI](https://raw.githubusercontent.com/wayri/KiCad-Online/main/vscode-extension/images/assembly-bom.jpg)

## Visual Git Conflict Resolution

Compare **Current** and **Incoming** drawing states side-by-side with property diffs and placement callouts, and choose a resolution explicitly (requires a trusted workspace; never commits or pushes automatically).

![Current and Incoming visual Git conflict comparison](https://raw.githubusercontent.com/wayri/KiCad-Online/main/vscode-extension/images/visual-merge-conflict.jpg)

## Review Comments, `Highlight change` Deltas & 3D

Inspect 3D board assemblies (STEP/VRML) and pinned review threads across Dark and Light themes, including 1-click **Highlight change** actions on resolved comments.

![Pinned review comments and scoped Highlight change delta on Encoder PCB in VS Code dark theme](https://raw.githubusercontent.com/wayri/KiCad-Online/main/vscode-extension/images/comments-review-dark.jpg)

![Pinned review comments and scoped Highlight change delta on Encoder PCB in VS Code light theme](https://raw.githubusercontent.com/wayri/KiCad-Online/main/vscode-extension/images/comments-review-light.jpg)

![Interactive 3D board assembly with STEP and VRML models in VS Code](https://raw.githubusercontent.com/wayri/KiCad-Online/main/vscode-extension/images/board-3d.jpg)

## What's New in 0.68.60

- **First-Open Interactive UI Tour:** Guided spotlight overlay introducing workspace views, universal search (`Ctrl+K` / `/`), canvas & measurement tools, sheet/block-diagram navigation, and right-dock inspection & commenting — skippable anytime (`Skip tour` / `Esc`) and re-launchable from the **Help (`?`)** menu.
- **VS Code `1.143+` CSP, 3D STEP Assembly & `Highlight change` Upgrades:** Fixed Windows desktop Webview `connect-src` worker fetches, added main-thread OCCT WebAssembly transfer for full 3D STEP/VRML board assemblies (up to 256 distinct models / 32 MiB per session), and enabled local cross-commit Git `Highlight change` deltas on resolved `.kicad-review.json` comments.
- **International Data Fidelity & Localized Marketplace Metadata:** Added UTF-8 BOM (`\uFEFF`) to CSV exports for Windows Excel (`µF`, `Ω`, Cyrillic, CJK), resilient non-UTF-8 legacy CAD text decoding (`Windows-1251`, `Windows-1252`, `GB18030`, `Shift_JIS`, `UTF-16`), and localized extension metadata (`en`, `ru`, `zh-cn`, `de`, `pt-br`, `es`, `ja`).
- **MPL-2.0 Licensing & Privacy Audit:** Confirmed **MPL-2.0** licensing, linked the source-verified [Privacy & Permissions](https://github.com/wayri/KiCad-Online/blob/main/docs/PRIVACY_AND_PERMISSIONS.md) disclosure, cleaned legacy naming in `GUIDE.md`, and refreshed all VS Code review & 3D captures.

## Compatibility, Limits & Companion Editions

- **KiCad versions:** Supports KiCad **8, 9, and 10** `.kicad_sch` and `.kicad_pcb` files (reference fixtures use KiCad 10; newer formats open with a preview warning). [Compatibility details](https://github.com/wayri/kiview-marketplace-assets/blob/main/COMPATIBILITY.md).
- **Read-only by default:** Drawings are read-only during inspection; conflict replacement is an explicit write. Saved ERC/DRC reports are displayed rather than recomputed by native KiCad engines. Validate sign-off decisions in native tools.
- **Browser companions:** Also available for [Chrome / Edge](https://github.com/wayri/kiview-marketplace-assets/blob/main/CHROME-HOME.md) and [Firefox](https://github.com/wayri/KiCad-Online/blob/main/docs/FIREFOX.md) (separate packages; this VSIX is for VS Code).
- **Guides:** [Full VS Code Guide](https://github.com/wayri/KiCad-Online/blob/main/vscode-extension/GUIDE.md) · [Privacy &amp; Permissions](https://github.com/wayri/KiCad-Online/blob/main/docs/PRIVACY_AND_PERMISSIONS.md) · [GitHub Project](https://github.com/wayri/KiCad-Online)

## Demo Board Acknowledgements & License

Thanks to the wayri/KERO, KiCad PIC Programmer, OLIMEX ESP32-P4 / ESP32-PoE, Berkeley Lab Marble, and Ttl/FMCW3 authors for the public designs used in benchmarks and screenshots ([board credits](https://github.com/wayri/KiCad-Online/blob/main/docs/DEMO-BOARD-CREDITS.md); no endorsement implied).

Copyright © 2026 Yawar B (wayri). Licensed under the Mozilla Public License 2.0 (MPL-2.0). See packaged LICENSE.txt. Third-party components retain their own licenses. Your designs and outputs remain yours.
