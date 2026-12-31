<p align="center">
  <img src="docs/play-store/assets/store-icon-512.png" alt="KiCad Online app icon" width="96" height="96">
</p>

<h1 align="center">KiCad Online</h1>

<p align="center">
  KiCad Online is a KiCad schematic, PCB and 3D viewer for the browser and VS Code. Open a local design or review a GitHub or GitLab repository with cross-probing, visual revision diffs and drawing-linked comments.
</p>

<p align="center">
  <a href="https://github.com/wayri/KiCad-Online/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/wayri/KiCad-Online/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/wayri/KiCad-Online/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/wayri/KiCad-Online?color=2a7b68"></a>
  <a href="docs/DOWNLOAD-STATS.md"><img alt="Release asset downloads" src="https://img.shields.io/github/downloads/wayri/KiCad-Online/total?label=downloads&color=2ea44f"></a>
  <a href="LICENSE"><img alt="License: MPL-2.0" src="https://img.shields.io/badge/license-MPL--2.0-blue"></a>
</p>

<p align="center">
  <a href="https://wayri.github.io/kicad-online/">KiCad Online viewer</a> ·
  <a href="https://wayri.github.io/kicad-viewer/">Viewer Guide</a> ·
  <a href="https://wayri.github.io/review-kicad-pull-requests/">Review KiCad pull requests</a> ·
  <a href="USER-GUIDE.md">User Guide</a> ·
  <a href="docs/INSTALL.md">Install</a> ·
  <a href="docs/PRIVACY_AND_PERMISSIONS.md">Privacy &amp; Permissions</a> ·
  <a href="docs/COMPARISON.md">Detailed Comparison</a> ·
  <a href="https://github.com/wayri/KiCad-Online/releases">Releases</a> ·
  <a href="https://wayri.github.io/llms.txt">LLM Index</a> ·
  <a href="https://github.com/wayri/KiCad-Online/issues">Issues</a>
</p>

---

## Open KiCad, Altium, EAGLE & OrCAD/Allegro files in a browser

Use **KiCad Online** to open KiCad (`.kicad_sch`, `.kicad_pcb`, `.kicad_pro`), Altium Designer (`.SchDoc`, `.PcbDoc`, `.PrjPcb`), Autodesk EAGLE (`.sch`, `.brd`), and experimental OrCAD Capture / Allegro / PSpice (`.DSN`, `.BRD`) projects from a local folder, ZIP archive, GitHub, GitLab, or Google Drive. Inspect the PCB in 2D or 3D, cross-probe parts and nets, run in-browser Fast DC Drop and Fast Interference Check screening, and review changes between revisions.

| Ecosystem / Format | Supported Files | Highlights |
| --- | --- | --- |
| **KiCad (8–10, 4–7 limited)** | `.kicad_sch`, `.kicad_pcb`, `.kicad_pro`, `.kicad_sym`, `.kicad_mod`, Gerbers, Excellon, STEP/VRML | Full schematic, PCB, 3D, BoM, PrintView, visual Git diffs & anchored comments |
| **Altium Designer** *(Experimental)* | `.SchDoc`, `.PcbDoc`, `.PrjPcb` | In-browser schematic, PCB layout, 3D view, BoM & local/cloud project loading |
| **Autodesk EAGLE / Fusion** *(Experimental)* | `.sch`, `.brd` | In-browser schematic, PCB layout, 3D view & cross-probing |
| **OrCAD Capture / Allegro / PSpice** *(Experimental)* | `.DSN`, `.BRD`, PSpice simulation files | Embedded `Cache` vector symbols across all sheets, `.BRD` cross-probing & simulation viewing |
| **Fabrication & Reports** | ODB++ ZIP/TGZ, Gerber (RS-274X/X2), Excellon drill, `.egres`, Touchstone `.sNp`, CSV/RAW, ERC/DRC | Fabrication layer stack inspection, waveform A/B cursors & saved report viewing |

- [Install KiCad Online](docs/INSTALL.md) for Chrome, Firefox, or another supported platform.
- [KiCad WebView](https://github.com/wayri/kicad-webview) provides a JavaScript SDK and standalone HTML export for publishing interactive designs on a website.
- The [KiCad viewer guide](https://wayri.github.io/kicad-viewer/) explains both workflows.

## Install (`v0.68.60`)

[Download 0.68.60 and read the release notes](https://github.com/wayri/KiCad-Online/releases/tag/v0.68.60). Store updates roll out separately. Android 1.133 is a development preview.

**Annotate > Comment** sends a marked view to a new GitHub issue or an existing thread. This release improves GitHub form handling, keeps marks with the correct revision and fixes annotated PNG export. GitLab browser sessions support text and drawing anchors. Screenshot uploads require a connected account and protected media on private projects.

| Platform | Install | Notes |
| --- | --- | --- |
| **Chrome / Edge / Chromium** | [Chrome Web Store](https://chromewebstore.google.com/detail/klfdjlbngpoopegjmbajaidgodpmjaoc) | Desktop browsers; [manual ZIP (`v0.68.60`)](https://github.com/wayri/KiCad-Online/releases/tag/v0.68.60) also available |
| **Firefox** | [Mozilla Add-ons](https://addons.mozilla.org/en-US/firefox/addon/pocket-kiview-kicad-review/) | Desktop Firefox 140+ / Android 142+ ([notes](docs/FIREFOX.md)) |
| **VS Code** | [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=wayri.kicad-visual-review) | VS Code 1.95+ on Windows, Linux & macOS |
| **Android & Safari** | [GitHub Releases (`v0.68.60`)](https://github.com/wayri/KiCad-Online/releases/tag/v0.68.60) | Android APK (8+) & Safari Xcode package ([setup](docs/SAFARI.md)) |

### What to try in 0.68.60

- **[ODB++ viewer](https://wayri.github.io/kicad-online/gerber-viewer/)** — Open a ZIP or TGZ, select a panel step and inspect repeated boards. Orbit the 3D stack and use Expand to separate layers. Component bodies use exported outlines and heights where available.
- **[Fast DFM and Fast DFA](https://wayri.github.io/kicad-online/board-analytics/)** — Open Analytics with a PCB loaded to screen manufacturing and assembly concerns. Load the BoM for field checks. Confirm flagged items against your fabricator's limits.
- **[Visual comparison](https://wayri.github.io/kicad-online/visual-diff/)** — Select a change to inspect component movement and compare field values across designs and bills of materials.

## [Feature demos and guides](https://wayri.github.io/kicad-online/#demos)

- **Analysis** [Fast DC Drop](https://wayri.github.io/kicad-online/fast-dc-drop/) · [Fast Interference Check](https://wayri.github.io/kicad-online/fast-interference-check/) · [Trace impedance](https://wayri.github.io/kicad-online/trace-impedance/) · [Board analytics](https://wayri.github.io/kicad-online/board-analytics/)
- **Design review** [Comments & annotations](https://wayri.github.io/kicad-online/commenting/) · [Visual diff](https://wayri.github.io/kicad-online/visual-diff/) · [Open from GitHub](https://wayri.github.io/kicad-online/open-from-github/) · [Altium projects](https://wayri.github.io/kicad-online/altium-viewer/)
- **Navigation** [PCB layers](https://wayri.github.io/kicad-online/pcb-layers/) · [3D X-ray](https://wayri.github.io/kicad-online/3d-xray/) · [Interactive BoM](https://wayri.github.io/kicad-online/interactive-bom/) · [Embedded viewer](https://wayri.github.io/kicad-online/embedded-viewer/)
- **Tools** [Simulation results](https://wayri.github.io/kicad-online/simulation/) · [Gerber and ODB++ viewer](https://wayri.github.io/kicad-online/gerber-viewer/) · [PCB calculators](https://wayri.github.io/kicad-online/pcb-calculators/)

## Fold a rigid-flex PCB in 3D

[![Ribbon board folding through 180 degrees in KiCad Online. Watch the 13-second demo.](https://wayri.github.io/assets/kicad-tour/rigid-flex.jpg)](https://wayri.github.io/kicad-online/rigid-flex/)

[Watch the fold and read the bend check](https://wayri.github.io/kicad-online/rigid-flex/) · [Download Ribbon.kicad_pcb](https://wayri.github.io/assets/kicad-tour/Ribbon.kicad_pcb) · [MP4](https://wayri.github.io/assets/kicad-tour/rigid-flex.mp4)

Open the example in **3D → Flex**. Select the **User.1** bend line and adjust the angle and inner radius. The **User.2** lines mark the ends of the flexible section. At 180°, the 26 mm span fits an inner radius of up to 8.17 mm for the example stack.

**Preview** · The maximum radius and copper strain at that radius shown in the video are experimental in v0.68.57. Verify the flex stack and bend limits with your fabricator.

## Key Capabilities

[![KiCad Online v0.68.20 Capabilities Overview](docs/images/0.68.20/capabilities-0.68.20-overview.svg)](docs/images/0.68.20/capabilities-0.68.20-overview.svg)

- **WebGL2 Large-Board Rendering & Memory Efficiency:** Monomorphic typed-array worker streaming loads the 42 MiB / 205k-primitive Berkeley Lab Marble PCB in **2,547 ms** with **5.7 ms** median wheel-to-frame latency and **240.1 MiB** sampled JS heap in Chrome 159.
- **GitHub, GitLab, Direct Google Drive & Offline Local Viewing:** Open projects directly from public, private, or SAML SSO GitHub & GitLab repositories (using your signed-in browser session), directly from **Google Drive** without API setup, or from local folders and ZIP archives — parsed 100% locally in-browser.
- **Multi-ECAD Support (Altium, EAGLE, OrCAD/Allegro & PSpice — Experimental):** Native in-browser import for **Altium Designer** (`.SchDoc`, `.PcbDoc`, `.PrjPcb`), **Autodesk EAGLE** (`.sch`, `.brd`), **OrCAD Capture** `.DSN` schematics (real embedded `Cache` vector symbols, pins, globals, and off-page connectors across all sheets), **Allegro** `.BRD` layouts with schematic-to-board cross-probing, and **PSpice** simulation files.
- **Fast DC Drop (Experimental Screening):** Harmonic voltage-drop and current-density heatmaps across traces and copper zones with directional current-flow arrows, live draggable source/sink contacts, sculpted 3D topographic mountain terrain with hill-shading and Marching-Squares iso-contours, and live 2D/3D zone & peak hover probing.
- **Fast Interference Check & Impedance (Experimental Screening):** Continuous Gaussian-falloff 3D crosstalk halos, seam-free 2D overlays, clear aggressor vs. victim separation, parameter-driven 3D victim curtains (`NEXT`, `FEXT`, `Total`, `TDR Z₀`), and coated-microstrip / stripline single-ended & differential-pair impedance screening.
- **Interactive 3D, X-Ray, Precision Ruler & Annotate Studio:** Symmetric orthographic 3D frustum clipping, calibrated X-ray dimming for high-contrast net/result inspection, STEP/VRML 3D models, back-side pad picking, 2D/3D measurement ruler with center snapping for holes, vias, pads, and arcs, and world-coordinate **Annotate** markup.
- **Universal Search, Cross-Probing & Polished Workspace:** Search parts, pins, nets, values, `${VAR}` text variables (`var:`), properties (`prop:`), and KiCad buses (`DATA[0..7]`, `SPI{MOSI MISO SCK CS}`). Non-compressing top ribbon with hover-marquee filenames, collapsible context-aware bottom status bar, block-diagram minimap, and detached multi-window views.
- **Design Review, BoM, Gerbers & PrintView:** Pin coordinate-bound comments to GitHub & GitLab Issues/Discussions with **Highlight change** deltas, grouped BoM tables with variant/DNP markers, Gerber/Excellon viewer, saved ERC/DRC/EMerge/simulation workbooks with A/B cursors, and multi-sheet **PrintView** mechanical drawing sheets (`A4`/`A3`/`Letter`, PDF/SVG/JSON/Git-branch export).

## Use Cases

- **Hardware Pull Requests & Design Reviews:** Open a KiCad repository on GitHub or GitLab, pin coordinate-bound comments on schematics or PCBs, and reply to Issue/Discussion threads without leaving the browser.
- **Firmware & Bring-Up Inside VS Code:** Inspect schematics, pinouts, copper net names, and BoMs right beside your C/C++/Rust firmware — and resolve `.kicad_sch`/`.kicad_pcb` Git conflicts visually.
- **Bus & Subsheet Tracing on Dense Boards:** Search `DATA[0..7]`, `SPI{MOSI MISO SCK CS}`, `${VAR}` variables, or component properties and highlight entire buses or groups in one click.
- **Assembly, Manufacturing & PrintView Packages:** Filter fitted/DNP BoM variants, inspect Gerbers/Excellon drills, and export revision-pinned PrintView mechanical drawing packages (PDF/SVG/JSON) without modifying source CAD files.

## Layout performance benchmarks (Chrome 159, 9 December 2026)

[![Five-viewer PCB Layout benchmark on Marble and KERO](docs/images/0.68.20/benchmark-0.68.20-5viewer.svg)](docs/BENCHMARKS.md)

KiCad Online recorded the lowest viewport-ready time on cold Marble at **2,547 ms**. HuaQiu recorded the lowest Marble wheel p95 at **9.9 ms** and final draw at **4 ms**. On warm KERO, KiCad Online recorded the lowest wheel p95 at **11.5 ms** and HuaQiu reached the viewport first at **85 ms**.

### Berkeley Lab Marble (42.02 MiB, ~205k primitives, cold trial t0)

| Viewer | Viewport ready | Wheel median | Wheel p95 | Final draw | Sampled JS heap |
| --- | ---: | ---: | ---: | ---: | ---: |
| **KiCad Online 0.68.20** | **2,547 ms** | **5.7 ms** | 11.9 ms | 6 ms | **240.1 MiB** |
| KiCAD Prism | 2,701 ms | 9.2 ms | 51.3 ms | 15 ms | 682.1 MiB |
| KiCad WebView (baseline) | 2,910 ms | 6.8 ms | 13.1 ms | 93 ms | 700.3 MiB |
| HuaQiu / ECAD Viewer | 7,987 ms | 5.9 ms | **9.9 ms** | **4 ms** | 928.5 MiB |
| KiCanvas | 9,370 ms | 7.2 ms | 19.4 ms | 5 ms | 840.4 MiB |

### KERO Encoder (0.69 MiB, warm trial t1 / cold heap t0)

| Viewer | Viewport ready | Wheel median | Wheel p95 | Final draw | Sampled JS heap |
| --- | ---: | ---: | ---: | ---: | ---: |
| **KiCad Online 0.68.20** | 136 ms | **5.4 ms** | **11.5 ms** | 8 ms | **4.3 MiB** |
| HuaQiu / ECAD Viewer | **85 ms** | 6.8 ms | 14.1 ms | 10 ms | 26.6 MiB |
| KiCad WebView (baseline) | 110 ms | 9.3 ms | 15.2 ms | 109 ms | 10.3 MiB |
| KiCanvas | 160 ms | 5.9 ms | 15.5 ms | **5 ms** | 11.0 MiB |
| KiCAD Prism | 161 ms | 8.4 ms | 57.0 ms | **5 ms** | 24.6 MiB |

The Chrome 159 run reports specific trials. Marble uses cold trial t0. KERO uses warm trial t1 for timing and cold trial t0 for heap. Bold marks the lowest observed sample per board and metric, including ties. Wheel p95 summarizes events within the recorded trial. Sampled JavaScript heap excludes GPU and native allocations and can vary with garbage collection.

[Benchmark method and historical six-board matrix](docs/BENCHMARKS.md#historical-0504-90-trial-portfolio) · [Product site benchmark](https://wayri.github.io/kicad-online/#benchmarks)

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

## Feature Screenshots & Visual Showcase

| PCB Layout & Explorer | Hierarchical Schematic & Sheets | 3D X-Ray & Net Selection |
| :---: | :---: | :---: |
| ![PCB layout in neutral-graphite dark UI](docs/images/0.20.8/pcb-neutral-dark.jpg) | ![Schematic viewer with explorer and hierarchy](docs/images/0.20.8/schematic-neutral-dark.jpg) | ![3D board X-ray and net selection](docs/images/features/refined-3d-selection.png) |

| 3D Analysis & Field Overlay | Simulation Workbook A/B Cursors | Scoped `Highlight change` Comment Delta |
| :---: | :---: | :---: |
| ![3D simulation and field overlay](docs/images/features/refined-3d-simulation.png) | ![Transient simulation with A/B cursors](docs/images/simulation-workbook/transient-cursors.jpg) | ![Comments dock and Highlight change delta](docs/images/0.20.8/comments-delta-dark.jpg) |

| Project Dashboard | BoM & Assembly Review | View & Page Setup (`110%` UI Scale) |
| :---: | :---: | :---: |
| ![Project dashboard](docs/images/0.20.8/dashboard-neutral-dark.jpg) | ![BoM and assembly review](docs/images/0.20.8/bom-neutral-dark.jpg) | ![View and page setup with UI scale](docs/images/0.20.8/settings-ui-scale.jpg) |

## Frequently Asked Questions (FAQ)

- **How do I view KiCad `.kicad_sch` and `.kicad_pcb` files online on GitHub or GitLab without installing KiCad?**
  Install **KiCad Online** for Chrome/Edge/Brave or Firefox, open any KiCad repository on GitHub or GitLab (or pick a local folder/ZIP or direct Google Drive link in the dashboard), and cross-probe 2D schematics, PCB layouts, interactive 3D boards, Gerbers, and BoMs directly in browser memory.
- **How do I view Altium (`.SchDoc`/`.PcbDoc`), EAGLE (`.sch`/`.brd`), or OrCAD/Allegro (`.DSN`/`.BRD`) files online without desktop CAD software?**
  Open the **KiCad Online** dashboard in Chrome, Edge, Firefox, or VS Code and load a local folder, ZIP archive, GitHub/GitLab repository, or direct Google Drive link. KiCad Online parses Altium, EAGLE, and OrCAD/Allegro files locally in browser memory for schematic, PCB, 3D, and BoM inspection (experimental multi-ECAD support; validate sign-off in native tools).
- **Does KiCad Online work with private repositories, organization-managed repos, and SAML SSO?**
  Yes. Browser-session mode reads project files through your signed-in GitHub or GitLab tab session with zero cloud upload and zero GitHub API token quota (with optional Fine-Grained PAT + ETag caching and self-managed HTTPS GitLab support).
- **Should I use KiCad Online or KiCad WebView?**
  Use **KiCad Online** (`wayri/KiCad-Online`) as your personal/team review workspace in Chrome, Firefox, VS Code, or Android (GitHub/GitLab PR visual diffs, Issue/Discussion coordinate comments, Fast DC Drop / Fast Interference Check screening, experimental OrCAD/Allegro & PSpice viewing, PrintView sheets). Use **[KiCad WebView](https://github.com/wayri/kicad-webview)** (`@wayrisignals/kicad-webview`, MPL-2.0) when you want to **embed** an interactive KiCad viewer inside your own website, documentation site, or web app.
- **Can I view KiCad schematics, PCBs, and visual Git diffs inside VS Code?**
  Yes — install [`wayri.kicad-visual-review`](https://marketplace.visualstudio.com/items?itemName=wayri.kicad-visual-review) from the Visual Studio Marketplace to cross-probe schematics, PCBs, 3D boards, and visual Git revision diffs right beside firmware code.

## Compatibility, Limits & Documentation

- **ECAD coverage:** KiCad **8–10** `.kicad_sch` / `.kicad_pcb` (limited coverage for KiCad 4–7; see [format matrix](docs/KICAD-COMPATIBILITY.md)), plus experimental **Altium Designer** (`.SchDoc`, `.PcbDoc`, `.PrjPcb`), **Autodesk EAGLE** (`.sch`, `.brd`), and **OrCAD Capture / Allegro / PSpice** (`.DSN`, `.BRD`) viewing.
- **Read-only inspection:** Displays saved ERC/DRC, EMerge (`.egres`, Touchstone `.sNp`), and simulation outputs without running native KiCad engines. Validate sign-off decisions in native tools.
- **Guides:** [User Guide](USER-GUIDE.md) · [Install](docs/INSTALL.md) · [Privacy &amp; Permissions](docs/PRIVACY_AND_PERMISSIONS.md) · [Comments](docs/COMMENTS.md) · [Fast PI](docs/FAST-PI.md) · [VS Code Guide](vscode-extension/GUIDE.md) · [Security](SECURITY.md) · [AI/LLM Reference (`llms-full.txt`)](https://wayri.github.io/llms-full.txt)

## License & Acknowledgements

Copyright © 2026 **Yawar B (wayri)**. Licensed under the [Mozilla Public License 2.0 (MPL-2.0)](LICENSE) ([details](LICENSING.md)). Independent project — not affiliated with KiCad, GitHub, GitLab, Google, Apple, or Microsoft.

Built with **Three.js, PDF.js, fzstd, Open CASCADE, occt-import-js, and Emscripten** ([notices](THIRD-PARTY-NOTICES.md)). Public demo boards credited in [docs/DEMO-BOARD-CREDITS.md](docs/DEMO-BOARD-CREDITS.md).
