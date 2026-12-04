<p align="center">
  <img src="docs/play-store/assets/store-icon-512.png" alt="KiCad Online app icon" width="96" height="96">
</p>

<h1 align="center">KiCad Online</h1>

<p align="center">
  Inspect KiCad schematics, PCB layouts, 3D boards, Gerbers, Bills of Materials, and PrintView mechanical drawing sheets directly in your browser, VS Code, or Android — no KiCad installation or rendering server required.
</p>

<p align="center">
  <a href="https://github.com/wayri/KiCad-Online/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/wayri/KiCad-Online/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/wayri/KiCad-Online/releases/tag/v0.30.0"><img alt="Release v0.30.0" src="https://img.shields.io/badge/version-0.30.0-2a7b68"></a>
  <a href="docs/DOWNLOAD-STATS.md"><img alt="Release asset downloads" src="https://img.shields.io/github/downloads/wayri/KiCad-Online/total?label=downloads&color=2ea44f"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-source--available-slate"></a>
</p>

<p align="center">
  <a href="https://wayri.github.io/kicad-online/">Website</a> ·
  <a href="USER-GUIDE.md">User Guide</a> ·
  <a href="docs/INSTALL.md">Install</a> ·
  <a href="docs/COMPARISON.md">Detailed Comparison</a> ·
  <a href="https://github.com/wayri/KiCad-Online/releases">Releases</a> ·
  <a href="https://github.com/wayri/KiCad-Online/issues">Issues</a>
</p>

---

## Open KiCad files in a browser

Use **KiCad Online** to open a saved `.kicad_sch` schematic, `.kicad_pcb` board, or complete KiCad project from a local folder, GitHub, or GitLab. Inspect the PCB in 2D or 3D, cross-probe parts and nets, and review changes between revisions.

- [Install KiCad Online](docs/INSTALL.md) for Chrome, Firefox, or another supported platform.
- [KiCad WebView](https://github.com/wayri/kicad-webview) provides a JavaScript SDK and standalone HTML export for publishing interactive designs on a website.
- The [KiCad viewer guide](https://wayri.github.io/kicad-viewer/) explains both workflows.

## Install (`v0.30.0`)

| Platform | Install | Notes |
| --- | --- | --- |
| **Chrome / Edge / Chromium** | [Chrome Web Store](https://chromewebstore.google.com/detail/klfdjlbngpoopegjmbajaidgodpmjaoc) | Desktop browsers; [manual ZIP](https://github.com/wayri/KiCad-Online/releases/tag/v0.30.0) also available |
| **Firefox** | [Mozilla Add-ons](https://addons.mozilla.org/en-US/firefox/addon/pocket-kiview-kicad-review/) | Desktop Firefox 140+ / Android 142+ ([notes](docs/FIREFOX.md)) |
| **VS Code** | [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=wayri.kicad-visual-review) | VS Code 1.95+ on Windows, Linux & macOS |
| **Android & Safari** | [GitHub Releases (`v0.30.0`)](https://github.com/wayri/KiCad-Online/releases/tag/v0.30.0) | Android APK (8+) & Safari Xcode package ([setup](docs/SAFARI.md)) |

## Key Capabilities

- **GitHub, GitLab & Local Offline Viewing:** Open projects directly from repository pages (using your signed-in browser session), local folders, or ZIP archives — parsed locally in-browser.
- **WebGL2 Instanced SDF + Stencil 2D Engine (`60–120 FPS`):** Hardware-accelerated WebGL2 renderer (`0.5–3 ms` GPU draw, `0.00%` jank on KERO/ESP32-P4 at 120 Hz, `O(1)` `R8` GPU selection mask) in a calm neutral-graphite & mineral-sage dark/light workspace with proportional `90%–125%` UI scaling.
- **Universal Search, Buses & Group Highlighting:** Search across components, pins, nets, values, `${VAR}` text variables (`var:`), and properties (`prop:`). Expand KiCad bus notations (`DATA[0..7]`, `SPI{MOSI MISO SCK CS}`) and highlight entire buses, subsheets, or groups in one click.
- **O(1) Cross-Probing, 3D & Layer Control:** Sub-millisecond to single-digit-ms linked schematic-to-PCB cross-probing (`0.27–5.1 ms` up to 205k primitives), layer focus/isolation, upright copper net labels, 3D board inspection (STEP/VRML), and 2D/3D measurements.
- **Design Review, Scoped Change Deltas & Visual Git Diffs:** Pin point/area comments with coordinates and revision metadata, inspect **Highlight change** before/after deltas on resolved comments, browse/reply to GitHub & GitLab Issues/Discussions, compare revisions, and resolve Git conflicts visually in VS Code.
- **BoM, Gerbers & Saved Analysis:** Grouped BoM tables with variant/DNP tracking and CSV export, Gerber/Excellon viewer, saved ERC/DRC/EMerge/simulation viewers, and experimental Fast PI DC screening.
- **PrintView Mechanical Drawing Sheets:** Compose multi-sheet engineering drawings (`A4`/`A3`/`Letter`, Modern or KiCad title block) with orthographic mechanical 3D views (copper hidden), automatic `Edge.Cuts` & geometry-snapped dimensions, callout notes, auto-paginated BoM tables, direct browser print (`Ctrl+P`), and PDF/SVG/JSON/Git-branch export.

## Use Cases

- **Hardware Pull Requests & Design Reviews:** Open a KiCad repository on GitHub or GitLab, pin coordinate-bound comments on schematics or PCBs, and reply to Issue/Discussion threads without leaving the browser.
- **Firmware & Bring-Up Inside VS Code:** Inspect schematics, pinouts, copper net names, and BoMs right beside your C/C++/Rust firmware — and resolve `.kicad_sch`/`.kicad_pcb` Git conflicts visually.
- **Bus & Subsheet Tracing on Dense Boards:** Search `DATA[0..7]`, `SPI{MOSI MISO SCK CS}`, `${VAR}` variables, or component properties and highlight entire buses or groups in one click at 60 FPS.
- **Assembly, Manufacturing & PrintView Packages:** Filter fitted/DNP BoM variants, inspect Gerbers/Excellon drills, and export revision-pinned PrintView mechanical drawing packages (PDF/SVG/JSON) without modifying source CAD files.

## Layout performance benchmarks

KiCad Online 0.50.3, KiCad WebView 1.2.7, KiCanvas, HuaQiu ECAD Viewer, and KiCad Prism ran on six public PCBs in the same hardware-accelerated Chrome workload.

[![Layout benchmark matrix grouped by PCB, with winners marked](docs/images/0.50.3/layout-benchmark-matrix.svg)](docs/BENCHMARKS.md#layout-benchmark-matrix)

The [benchmark matrix](docs/BENCHMARKS.md#layout-benchmark-matrix) lists every viewer’s median and observed range for first drawing, wheel response, final redraw, and JavaScript heap. The report includes all 90 trials, board screenshots, and the separately measured Schematic and selected-net 3D results.

## Feature Comparison

| Capability | KiCad Online | KiCanvas | InteractiveHtmlBom | KiRI / KiDiff | Desktop KiCad |
| --- | :---: | :---: | :---: | :---: | :---: |
| Zero-install browser viewing | ✅ | ✅ | ✅ (pre-generated) | ⚠️ (CI / local gen) | ❌ |
| Native GitHub / GitLab repo extension | ✅ | ⚠️ (URL load) | ❌ | ⚠️ (CI report) | ❌ |
| VS Code extension & visual Git conflicts | ✅ | ❌ | ❌ | ❌ | ❌ |
| Schematic + PCB + Cross-probing | ✅ | ✅ | ⚠️ (PCB + BoM) | ✅ (rendered diff) | ✅ |
| Interactive 3D board view | ✅ | ❌ | ❌ | ❌ | ✅ |
| Universal search, bus expansion & group highlight | ✅ | ⚠️ (basic search) | ⚠️ (BoM filter) | ❌ | ✅ |
| Pinned review comments & Issue/PR threads | ✅ | ❌ | ❌ | ❌ | ❌ |
| Interactive BoM & assembly tracking | ✅ | ❌ | ✅ | ❌ | ⚠️ (plugin/export) |
| PrintView mechanical drawing sheets (PDF/SVG) | ✅ | ❌ | ❌ | ❌ | ⚠️ (plot/plugin) |
| Gerber / Excellon fabrication viewer | ✅ | ❌ | ❌ | ❌ | ✅ (GerbView) |
| Visual revision / commit comparison | ✅ | ❌ | ❌ | ✅ | ❌ |
| Native CAD editing & sign-off ERC/DRC | ❌ | ❌ | ❌ | ❌ | ✅ |

*See [docs/COMPARISON.md](docs/COMPARISON.md) for detailed criteria. Each tool targets a different workflow: KiCanvas is a lightweight open-source MIT web viewer; InteractiveHtmlBom excels at shop-floor assembly HTML; Desktop KiCad remains the authoritative CAD and sign-off tool.*

## Screenshots (`v0.20.9` Neutral-Graphite Workspace)

| PCB Layout & Explorer | Hierarchical Schematic & Sheets | Scoped `Highlight change` Comment Delta |
| :---: | :---: | :---: |
| ![PCB layout in neutral-graphite dark UI](docs/images/0.20.8/pcb-neutral-dark.jpg) | ![Schematic viewer with explorer and hierarchy](docs/images/0.20.8/schematic-neutral-dark.jpg) | ![Comments dock and Highlight change delta](docs/images/0.20.8/comments-delta-dark.jpg) |

| Project Dashboard | BoM & Linked Schematic | View & Page Setup (`110%` UI Scale) |
| :---: | :---: | :---: |
| ![Project dashboard](docs/images/0.20.8/dashboard-neutral-dark.jpg) | ![BoM and assembly review](docs/images/0.20.8/bom-neutral-dark.jpg) | ![View and page setup with UI scale](docs/images/0.20.8/settings-ui-scale.jpg) |

## Compatibility, Limits & Documentation

- **KiCad coverage:** KiCad **8–10** `.kicad_sch` / `.kicad_pcb` (limited coverage for KiCad 4–7; see [format matrix](docs/KICAD-COMPATIBILITY.md)).
- **Read-only inspection:** Displays saved ERC/DRC, EMerge (`.egres`, Touchstone `.sNp`), and simulation outputs without running native KiCad engines. Validate sign-off decisions in native tools.
- **Guides:** [User Guide](USER-GUIDE.md) · [Install](docs/INSTALL.md) · [Comments](docs/COMMENTS.md) · [Fast PI](docs/FAST-PI.md) · [VS Code Guide](vscode-extension/GUIDE.md) · [Security](SECURITY.md)

## License & Acknowledgements

Copyright © 2026 **Yawar B (wayri)**. Licensed under the [KiCad Online Source-Available License 1.0](LICENSE) (personal and internal professional use permitted; paid distribution and monetized hosting require written permission; [details](LICENSING.md)). Independent project — not affiliated with KiCad, GitHub, GitLab, Google, Apple, or Microsoft.

Built with **Three.js, PDF.js, fzstd, Open CASCADE, occt-import-js, and Emscripten** ([notices](THIRD-PARTY-NOTICES.md)). Public demo boards credited in [docs/DEMO-BOARD-CREDITS.md](docs/DEMO-BOARD-CREDITS.md). Support & commercial inquiries: **support.kivi@sigharmonic.com**.
