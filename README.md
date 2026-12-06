<p align="center">
  <img src="docs/play-store/assets/store-icon-512.png" alt="KiCad Online app icon" width="96" height="96">
</p>

<h1 align="center">KiCad Online</h1>

<p align="center">
  Inspect KiCad schematics, PCB layouts, 3D boards, Gerbers, Bills of Materials, and PrintView mechanical drawing sheets directly in your browser, VS Code, or Android — no KiCad installation or rendering server required.
</p>

<p align="center">
  <a href="https://github.com/wayri/KiCad-Online/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/wayri/KiCad-Online/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/wayri/KiCad-Online/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/wayri/KiCad-Online?color=2a7b68"></a>
  <a href="docs/DOWNLOAD-STATS.md"><img alt="Release asset downloads" src="https://img.shields.io/github/downloads/wayri/KiCad-Online/total?label=downloads&color=2ea44f"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-source--available-slate"></a>
</p>

<p align="center">
  <a href="https://wayri.github.io/kicad-online/">Website</a> ·
  <a href="https://wayri.github.io/kicad-viewer/">Viewer Guide</a> ·
  <a href="USER-GUIDE.md">User Guide</a> ·
  <a href="docs/INSTALL.md">Install</a> ·
  <a href="docs/COMPARISON.md">Detailed Comparison</a> ·
  <a href="https://github.com/wayri/KiCad-Online/releases">Releases</a> ·
  <a href="https://wayri.github.io/llms.txt">LLM Index</a> ·
  <a href="https://github.com/wayri/KiCad-Online/issues">Issues</a>
</p>

---

## Open KiCad files in a browser

Use **KiCad Online** to open a saved `.kicad_sch` schematic, `.kicad_pcb` board, or complete KiCad project from a local folder, GitHub, or GitLab. Inspect the PCB in 2D or 3D, cross-probe parts and nets, and review changes between revisions.

- [Install KiCad Online](docs/INSTALL.md) for Chrome, Firefox, or another supported platform.
- [KiCad WebView](https://github.com/wayri/kicad-webview) provides a JavaScript SDK and standalone HTML export for publishing interactive designs on a website.
- The [KiCad viewer guide](https://wayri.github.io/kicad-viewer/) explains both workflows.

## Install (`v0.50.5`)

| Platform | Install | Notes |
| --- | --- | --- |
| **Chrome / Edge / Chromium** | [Chrome Web Store](https://chromewebstore.google.com/detail/klfdjlbngpoopegjmbajaidgodpmjaoc) | Desktop browsers; [manual ZIP](https://github.com/wayri/KiCad-Online/releases/tag/v0.50.5) also available |
| **Firefox** | [Mozilla Add-ons](https://addons.mozilla.org/en-US/firefox/addon/pocket-kiview-kicad-review/) | Desktop Firefox 140+ / Android 142+ ([notes](docs/FIREFOX.md)) |
| **VS Code** | [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=wayri.kicad-visual-review) | VS Code 1.95+ on Windows, Linux & macOS |
| **Android & Safari** | [GitHub Releases (`v0.50.5`)](https://github.com/wayri/KiCad-Online/releases/tag/v0.50.5) | Android APK (8+) & Safari Xcode package ([setup](docs/SAFARI.md)) |

## Key Capabilities

- **GitHub, GitLab & Local Offline Viewing:** Open projects directly from repository pages (using your signed-in browser session), local folders, or ZIP archives — parsed locally in-browser.
- **Hardware-accelerated 2D rendering** with WebGL2, a light or dark workspace, and adjustable UI scaling.
- **Universal Search, Buses & Group Highlighting:** Search across components, pins, nets, values, `${VAR}` text variables (`var:`), and properties (`prop:`). Expand KiCad bus notations (`DATA[0..7]`, `SPI{MOSI MISO SCK CS}`) and highlight entire buses, subsheets, or groups in one click.
- **Cross-probing, 3D and layer control:** Follow linked selections between schematic and PCB, focus or isolate layers, inspect STEP/VRML-linked 3D boards, and measure distances in 2D and 3D.
- **Design Review, Scoped Change Deltas & Visual Git Diffs:** Pin point/area comments with coordinates and revision metadata, inspect **Highlight change** before/after deltas on resolved comments, browse/reply to GitHub & GitLab Issues/Discussions, compare revisions, and resolve Git conflicts visually in VS Code.
- **BoM, Gerbers & Saved Analysis:** Grouped BoM tables with variant/DNP tracking and CSV export, Gerber/Excellon viewer, saved ERC/DRC/EMerge/simulation viewers, and experimental Fast PI DC screening.
- **PrintView Mechanical Drawing Sheets:** Compose multi-sheet engineering drawings (`A4`/`A3`/`Letter`, Modern or KiCad title block) with orthographic mechanical 3D views (copper hidden), automatic `Edge.Cuts` & geometry-snapped dimensions, callout notes, auto-paginated BoM tables, direct browser print (`Ctrl+P`), and PDF/SVG/JSON/Git-branch export.

## Annotate a view · Next release

Use **Annotate** in Schematic, Layout, or 3D to mark up the current view with a pen, arrows, or text. Choose a color and use **Undo** as needed. **Done** returns to the live drawing, and **Save PNG** exports a copy you can share. Editable markup stays in the viewer session.

## Use Cases

- **Hardware Pull Requests & Design Reviews:** Open a KiCad repository on GitHub or GitLab, pin coordinate-bound comments on schematics or PCBs, and reply to Issue/Discussion threads without leaving the browser.
- **Firmware & Bring-Up Inside VS Code:** Inspect schematics, pinouts, copper net names, and BoMs right beside your C/C++/Rust firmware — and resolve `.kicad_sch`/`.kicad_pcb` Git conflicts visually.
- **Bus & Subsheet Tracing on Dense Boards:** Search `DATA[0..7]`, `SPI{MOSI MISO SCK CS}`, `${VAR}` variables, or component properties and highlight entire buses or groups in one click.
- **Assembly, Manufacturing & PrintView Packages:** Filter fitted/DNP BoM variants, inspect Gerbers/Excellon drills, and export revision-pinned PrintView mechanical drawing packages (PDF/SVG/JSON) without modifying source CAD files.

## Layout performance benchmarks

KiCad Online 0.50.4, KiCad WebView, KiCanvas, HuaQiu ECAD Viewer and KiCAD Prism ran on the same six saved PCBs in hardware-accelerated Chrome. The matrix highlights the lowest median per board and metric, with observed min–max ranges. The report also shows the separate Online-only runs for context.

[![0.50.4 Layout benchmark matrix grouped by PCB](docs/images/0.50.4/layout-benchmark-matrix.svg)](docs/BENCHMARKS.md#layout-benchmark-matrix)

The [benchmark report](docs/BENCHMARKS.md) includes all 90 trials and separate selected-net 3D results. KiRI and ECAD Forge are listed for workflow comparison and have no timings in this run.

## Feature comparison

| Tool | Project viewing | Revision review and collaboration | Engineering and handoff |
| --- | --- | --- | --- |
| **KiCad Online** | Browser extension and local preview for schematic, PCB and interactive 3D, with linked part and net selection | GitHub and GitLab project access, visual revision comparison, and drawing-anchored issue comments | Native KiCad BoM fields and variants, Gerber and drills, copper and stackup analytics, trace impedance, Fast DC drop, saved waveforms and exports |
| **KiCAD Prism** | Self-hosted schematic, PCB, 3D, BoM and stackup views with cross-probing | Git-backed revisions, visual comparison and anchored review threads. Can publish review items to GitHub or GitLab issues | Release packages, fabrication outputs and component governance |
| **HuaQiu ECAD Viewer** | Embeddable schematic and PCB views, local files and project ZIPs | Interactive design inspection | BoM extraction and display of supplied GLB models. PCB-to-GLB generation uses its KiCad CLI service |
| **KiCanvas** | Standalone or embeddable schematic and PCB viewer for local files and GitHub sources | Interactive inspection and sharing by URL | Part, net and layer inspection |
| **KiRI** | Browser review of generated schematic and PCB layer SVGs | Visual comparison across Git revisions | Local or CI report generation, with portable archives for reviewers |
| **KiCad WebView** | Embeddable SDK and standalone HTML export for linked schematic, PCB and 3D views | Shareable, read-only design review | BoM, Gerber and drill viewing, and saved analysis overlays |
| **ECAD Forge** | Browser viewing for KiCad, Altium and fabrication files, with schematic, PCB and 3D views | Local, archive and supported GitHub URL intake | BoM and Gerber/Excellon inspection |

Primary sources for the feature descriptions are the [KiCAD Prism project](https://github.com/krishna-swaroop/KiCAD-Prism), [HuaQiu ECAD Viewer project](https://github.com/Huaqiu-Electronics/ecad-viewer), [KiCanvas docs](https://kicanvas.org/home/), [KiRI project](https://github.com/leoheck/kiri), [KiCad WebView docs](https://wayri.github.io/kicad-webview/docs/), and [ECAD Forge project](https://github.com/SunboX/ecadforge_app). For steps and examples, see the [KiCad Online comparison guide](docs/COMPARISON.md).

## Screenshots (`v0.20.9` Neutral-Graphite Workspace)

| PCB Layout & Explorer | Hierarchical Schematic & Sheets | Scoped `Highlight change` Comment Delta |
| :---: | :---: | :---: |
| ![PCB layout in neutral-graphite dark UI](docs/images/0.20.8/pcb-neutral-dark.jpg) | ![Schematic viewer with explorer and hierarchy](docs/images/0.20.8/schematic-neutral-dark.jpg) | ![Comments dock and Highlight change delta](docs/images/0.20.8/comments-delta-dark.jpg) |

| Project Dashboard | BoM & Linked Schematic | View & Page Setup (`110%` UI Scale) |
| :---: | :---: | :---: |
| ![Project dashboard](docs/images/0.20.8/dashboard-neutral-dark.jpg) | ![BoM and assembly review](docs/images/0.20.8/bom-neutral-dark.jpg) | ![View and page setup with UI scale](docs/images/0.20.8/settings-ui-scale.jpg) |

## Frequently Asked Questions (FAQ)

- **How do I view KiCad `.kicad_sch` and `.kicad_pcb` files online on GitHub or GitLab without installing KiCad?**
  Install **KiCad Online** for Chrome/Edge/Brave or Firefox, open any KiCad repository on GitHub or GitLab (or pick a local folder/ZIP in the dashboard), and cross-probe 2D schematics, PCB layouts, interactive 3D boards, Gerbers, and BoMs directly in browser memory.
- **Does KiCad Online work with private repositories, organization-managed repos, and SAML SSO?**
  Yes. Browser-session mode reads project files through your signed-in GitHub or GitLab tab session with zero cloud upload and zero GitHub API token quota (with optional Fine-Grained PAT + ETag caching and self-managed HTTPS GitLab support).
- **Should I use KiCad Online or KiCad WebView?**
  Use **KiCad Online** (`wayri/KiCad-Online`) as your personal/team review workspace in Chrome, Firefox, VS Code, or Android (GitHub/GitLab PR visual diffs, Issue/Discussion coordinate comments, PrintView sheets). Use **[KiCad WebView](https://github.com/wayri/kicad-webview)** (`@wayrisignals/kicad-webview`, MPL-2.0) when you want to **embed** an interactive KiCad viewer inside your own website, documentation site, or web app.
- **Can I view KiCad schematics, PCBs, and visual Git diffs inside VS Code?**
  Yes — install [`wayri.kicad-visual-review`](https://marketplace.visualstudio.com/items?itemName=wayri.kicad-visual-review) from the Visual Studio Marketplace to cross-probe schematics, PCBs, 3D boards, and visual Git revision diffs right beside firmware code.

## Compatibility, Limits & Documentation

- **KiCad coverage:** KiCad **8–10** `.kicad_sch` / `.kicad_pcb` (limited coverage for KiCad 4–7; see [format matrix](docs/KICAD-COMPATIBILITY.md)).
- **Read-only inspection:** Displays saved ERC/DRC, EMerge (`.egres`, Touchstone `.sNp`), and simulation outputs without running native KiCad engines. Validate sign-off decisions in native tools.
- **Guides:** [User Guide](USER-GUIDE.md) · [Install](docs/INSTALL.md) · [Comments](docs/COMMENTS.md) · [Fast PI](docs/FAST-PI.md) · [VS Code Guide](vscode-extension/GUIDE.md) · [Security](SECURITY.md) · [AI/LLM Reference (`llms-full.txt`)](https://wayri.github.io/llms-full.txt)

## License & Acknowledgements

Copyright © 2026 **Yawar B (wayri)**. Licensed under the [KiCad Online Source-Available License 1.0](LICENSE) (personal and internal professional use permitted; paid distribution and monetized hosting require written permission; [details](LICENSING.md)). Independent project — not affiliated with KiCad, GitHub, GitLab, Google, Apple, or Microsoft.

Built with **Three.js, PDF.js, fzstd, Open CASCADE, occt-import-js, and Emscripten** ([notices](THIRD-PARTY-NOTICES.md)). Public demo boards credited in [docs/DEMO-BOARD-CREDITS.md](docs/DEMO-BOARD-CREDITS.md). Support & commercial inquiries: **support.kivi@sigharmonic.com**.
