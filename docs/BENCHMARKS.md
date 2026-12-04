# KiCad Online benchmark portfolio

Measured on 5 December 2026 with Chrome 158.0.8127.107, ANGLE D3D11, and an Intel Arc 140T GPU on Windows. All viewers used the same six saved public PCB files at 1280 × 760 CSS pixels and DPR 1.

## Layout benchmark matrix

Each cell shows median [min–max] across three trials. A green check marks the lowest median for that PCB and metric, including ties. The text table uses bold for the same winners. Ranges show observed trial variation. The wheel values summarize the within-trial p95 of 12 wheel events.

[![Benchmark matrix grouped by PCB, with green checkmarks on the lowest medians](images/0.50.3/layout-benchmark-matrix.svg)](images/0.50.3/layout-benchmark-matrix.svg)

<details>
<summary>Read the matrix as a text table</summary>

| PCB | Metric | KiCad Online 0.50.3 | KiCad WebView 1.2.7 | KiCanvas | HuaQiu ECAD | KiCad Prism |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| **KERO Encoder** | First drawing (ms) | 848 [542–1,069] | 439 [328–592] | 366 [338–604] | **361 [327–404]** | 623 [546–846] |
| | Wheel p95 (ms) | 16.10 [15.90–18.20] | **15.00 [14.20–16.60]** | 16.50 [14.80–17.20] | 17.30 [16.20–19.40] | 26.50 [26.10–26.90] |
| | Final draw (ms) | 142 [141–147] | 136 [131–144] | 9 [8–9] | **8 [7–17]** | 13 [12–22] |
| | JS heap (MiB) | 100.2 [14.8–120.2] | 75.7 [25.1–78.8] | 72.7 [27.2–76.0] | **70.5 [51.3–75.9]** | 97.4 [59.1–100.9] |
| **CM5 Minima** | First drawing (ms) | 1,293 [870–1,424] | **651 [480–701]** | 1,773 [1,759–1,788] | 1,057 [963–1,273] | 1,424 [1,085–1,430] |
| | Wheel p95 (ms) | **16.20 [13.10–16.20]** | 16.60 [9.70–33.10] | 21.80 [18.30–31.90] | 26.00 [23.50–28.30] | 116.50 [109.50–123.60] |
| | Final draw (ms) | 146 [142–149] | 144 [123–145] | 9 [5–17] | **8 [7–9]** | 13 [11–13] |
| | JS heap (MiB) | 249.7 [14.5–282.5] | 155.2 [48.9–294.2] | **134.2 [65.7–179.2]** | 179.5 [141.7–214.7] | 236.7 [135.8–256.6] |
| **OLIMEX ESP32-P4** | First drawing (ms) | 717 [673–1,207] | **473 [435–665]** | 737 [736–902] | 504 [503–518] | 635 [626–945] |
| | Wheel p95 (ms) | 16.50 [15.90–17.10] | **16.10 [15.60–17.20]** | 16.60 [16.40–16.90] | 27.90 [25.40–37.20] | 72.30 [64.30–76.70] |
| | Final draw (ms) | 142 [141–147] | 134 [129–135] | **8 [6–9]** | **8 [7–9]** | 9 [9–11] |
| | JS heap (MiB) | 196.9 [16.5–284.2] | 187.1 [46.5–238.9] | **167.1 [88.4–330.7]** | 191.3 [90.8–201.2] | 179.3 [150.2–265.9] |
| **IcePi SBC** | First drawing (ms) | 2,250 [1,239–2,268] | **722 [718–1,196]** | 10,919 [10,679–11,053] | 4,581 [4,493–4,701] | 1,950 [1,786–2,323] |
| | Wheel p95 (ms) | **15.90 [15.80–16.00]** | 16.60 [15.70–16.60] | 16.80 [10.70–22.00] | 26.30 [24.20–28.00] | 113.10 [105.20–126.10] |
| | Final draw (ms) | 142 [142–147] | 303 [300–308] | **8 [6–9]** | **8 [8–9]** | 20 [17–22] |
| | JS heap (MiB) | 291.9 [29.1–306.2] | 246.6 [81.1–356.5] | 362.3 [191.5–390.4] | **221.2 [208.5–321.8]** | 267.9 [253.5–400.2] |
| **Jumperless V5** | First drawing (ms) | 3,025 [2,432–3,481] | **2,718 [2,122–3,653]** | 7,058 [4,822–7,765] | 7,362 [4,991–7,941] | 3,033 [2,905–5,333] |
| | Wheel p95 (ms) | 16.70 [15.80–16.90] | 16.60 [16.60–34.50] | **9.50 [8.70–13.30]** | 31.80 [27.80–162.70] | 56.20 [52.50–78.10] |
| | Final draw (ms) | 142 [141–144] | 298 [296–299] | **10 [8–12]** | 11 [3–16] | 13 [10–21] |
| | JS heap (MiB) | 1,121.1 [240.1–2,094.3] | 1,340.2 [514.8–1,493.7] | 1,045.2 [746.2–2,536.4] | **646.5 [621.9–1,598.0]** | 987.7 [929.5–1,903.9] |
| **Marble** | First drawing (ms) | 4,481 [4,432–4,810] | **2,526 [2,507–2,967]** | 9,531 [9,155–9,788] | 8,142 [8,011–8,280] | 3,621 [3,484–3,712] |
| | Wheel p95 (ms) | 22.00 [16.40–33.10] | 106.50 [16.10–109.20] | **10.10 [10.10–12.70]** | 19.70 [16.10–27.10] | 28.60 [21.00–180.10] |
| | Final draw (ms) | 146 [144–153] | 305 [302–306] | 9 [8–11] | **8 [5–9]** | 13 [9–19] |
| | JS heap (MiB) | 1,244.2 [325.9–2,794.2] | 1,455.1 [587.8–1,690.7] | 1,718.6 [930.7–1,943.0] | 2,172.7 [1,378.0–2,386.8] | **1,010.6 [982.1–2,528.9]** |

</details>

KiCad Online’s median wheel-to-frame p95 ranged from 15.9 to 22.0 ms across the six boards. The slowest individual KiCad Online trial reached 33.1 ms p95 on Marble. WebView had the shortest median time to first drawing on five boards, while HuaQiu had the shortest on KERO. KiCanvas had the lowest median wheel-to-frame p95 on Jumperless and Marble.

[Per-trial measurements](benchmarks/0.50.3-layout-trials.csv) · [PNG plot](images/0.50.3/layout-benchmark.png)

## What the benchmark measures

- **Ready** measures from viewer initialization and local fixture fetch to a loaded drawing, an observed draw call, and two animation frames. KiCad Online uses its drawing worker and Layout renderer. WebView, KiCanvas, Prism, and HuaQiu use their embed or interactive rendering APIs.
- **Wheel p95** measures the time from a trusted wheel event timestamp to the next animation-frame callback. Twelve wheel events were sent at the same viewport position. Eight zoomed in and four zoomed back out.
- **Final draw** measures the time from the last wheel event to the final instrumented WebGL or Canvas draw call observed during a 650 ms window. It is a redraw proxy. A dash indicates an unavailable value.
- **JS heap** is the browser’s used JavaScript heap after the gesture. It excludes GPU and native allocations. A single sample can vary with garbage collection.
- Each board used a fresh isolated Chrome profile. Viewer order rotated across three trials. Assets and PCB files were served from loopback with HTTP caching disabled. Repository fetch time, browser-extension chrome, schematic loading, 3D, and native Desktop KiCad are outside this Layout comparison.

## Saved fixture revisions

| Board | PCB revision | Size | SHA-256 |
| --- | --- | ---: | --- |
| KERO Encoder | [7be8fef589bc](https://github.com/wayri/KERO/blob/7be8fef589bc28eee149323e3790ef95b0873032/encoder/Encoder.kicad_pcb) | 0.69 MiB | `08437dcfd8f304786d4f3444a26bd56c443661ea22bd25d69c3900906c6ef109` |
| CM5 Minima | [e9dbac2df2d8](https://github.com/piecol/CM5_MINIMA_REV2/blob/e9dbac2df2d8a7606cb91eae80b1b3b740250910/CM5_MINIMA_2.kicad_pcb) | 2.57 MiB | `51a82083ae90fdad8a84d64ec343c1f323b0f9525f6e9be65018e052b5708a0f` |
| OLIMEX ESP32-P4 | [26705d36407a](https://github.com/OLIMEX/ESP32-P4-DevKit/blob/26705d36407a07324348927dfd30fbf4ffc1d94c/HARDWARE/ESP32-P4-DevKit-Rev.D1/ESP32-P4-DevKit_Rev_D1.kicad_pcb) | 3.02 MiB | `f9c94ac394b475413bf41cf178d2ffb74632bc30449fb0b7bf0892c488cc8081` |
| IcePi SBC | [45037f8522e6](https://github.com/cheyao/icepi-sbc/blob/45037f8522e6b95649ab43772b08fe223cb87f01/cm0.kicad_pcb) | 5.45 MiB | `430a3b232c9b6e8219fbd726fc47128079de88286b93ab543ed676d9634188c1` |
| Jumperless V5 | [743e2af7b3ee](https://github.com/Architeuthis-Flux/JumperlessV5/blob/743e2af7b3ee332aaa7ebcf9ba2af20f62c32568/Jumperless23V50/MainBoard/JumperlessV5r7/JumperlessV5r7.kicad_pcb) | 32.90 MiB | `86aee0dd91ba71f2ce653cd6ff314fbdae97e199e5a6a3c811ae283a63e6e578` |
| Marble | [a426777d92c0](https://github.com/BerkeleyLab/Marble/blob/a426777d92c0f22a546d4740b419a3937e0c1f90/design/Marble.kicad_pcb) | 42.02 MiB | `482850dbaaef9157e2e98af765a3c0d4d9c9f800daae224a54bf10e0621f52b0` |

![Six saved PCBs rendered by KiCad Online during the benchmark](images/0.50.3/layout-benchmark-fixtures.png)

## Prior Schematic and 3D motion measurements

The 0.50.2 release runs used a 1100 × 750 viewport and percentile animation-frame gaps during gestures. These measurements use a different protocol from wheel-to-frame latency above.

| View | Board(s) | Gesture | Worst trial p95 | Largest observed gap |
| --- | --- | --- | ---: | ---: |
| Layout | CM5 Minima, IcePi SBC, Jumperless V5 | Zoom | 17.0 ms | 17.4 ms |
| Layout | CM5 Minima, IcePi SBC, Jumperless V5 | Pan | 16.9 ms | 17.1 ms |
| Schematic | CM5 Minima, IcePi SBC | Zoom | 16.8 ms | 16.8 ms |
| Schematic | CM5 Minima, IcePi SBC | Pan | 16.8 ms | 16.9 ms |
| 3D X-ray, GND selected | Jumperless V5 | Zoom | 16.9 ms | 366.6 ms |
| 3D X-ray, GND selected | Jumperless V5 | Pan | 16.9 ms | 17.6 ms |
| 3D X-ray, GND selected | Jumperless V5 | Orbit | 16.8 ms | 17.0 ms |

[0.50.2 validation notes](release-intelligence/2026-12-04-v0.50.2.md) · [Layout and Schematic data](benchmarks/0.50.2-release-viewport.csv) · [Final selected-net 3D data](benchmarks/0.50.2-selected-net-3d.csv)

## Viewer artifacts

- KiCad Online 0.50.3 uses source `ba444521edb918d75203f68b718de228c5c34a34`. [Release](https://github.com/wayri/KiCad-Online/releases/tag/v0.50.3)
- KiCad WebView 1.2.7 uses its published browser bundle. [WebView](https://wayri.github.io/kicad-webview/)
- KiCad Prism uses browser-engine revision `d262236964c3f754d17494213ddfc7f04654c45d`. [Source revision](https://github.com/krishna-swaroop/KiCAD-Prism/tree/d262236964c3f754d17494213ddfc7f04654c45d)
- KiCanvas and HuaQiu ECAD Viewer use the pinned bundles from the corresponding WebView comparison. [KiCanvas embed documentation](https://kicanvas.org/embedding/) · [HuaQiu ECAD Viewer](https://github.com/Huaqiu-Electronics/ecad-viewer)

| Browser bundle | SHA-256 |
| --- | --- |
| `kivi-viewer.js` | `e75aa0461d9f498d005b09c2c198ede916e50be164c1e49d6e67b61d6d019243` |
| `kicanvas.js` | `ca910f25276c3efb9aacb3a5d6341d4d9af4736d4c875fb0440d2cc856865ab7` |
| `prism.js` | `679cf37da9a742ea36449f53c644a4e9e1aa0dd50a90f94ac00dfd3e1e8b44da` |
| `prism-kicad-analytic.wasm` | `8fcc4ad15c6f41bc1358b9d739faf9264a06758edf7e587afc11db6b38a3b85d` |
| `parser.worker.js` | `4db7d8e5ef8d705bc9d2fe19fd6619d8e0fc27a833027dd08b1bdc76e22a7f1f` |
| `ecad-renderer.js` | `28841d9f5769d98edf1251326cf1080046ad21d2c960295d79d4a87540328089` |
| `huaqiu.js` | `7b8495d658cd22ba609a2de72615650184c3b51de2fa468c93d33bbb473d963e` |
| `huaqiu-parser.js` | `5d1c2ab056add38d939ea7a9f88381259773efedf4e70d8eb4ab898fc9fa6963` |

## Re-run the comparison

Run the [benchmark harness](../scripts/benchmark_layout_portfolio.mjs) with Node.js 24 and Chrome. Set the variables below to local paths. Keep all Chrome profile and scratch data on a drive with adequate free space.

- KICAD_ONLINE_BENCH_SOURCE points to the 0.50.3 checkout.
- KICAD_ONLINE_BENCH_STAGE points to an empty writable staging directory.
- KICAD_ONLINE_BENCH_BOARD points to the pinned board file for the run.
- KICAD_ONLINE_BENCH_WEBVIEW points to the pinned kivi-viewer.js bundle.
- KICAD_ONLINE_BENCH_ADAPTERS points to the directory containing the other hashed browser artifacts listed above.
- KICAD_ONLINE_BENCH_CHROME optionally overrides the default Chrome executable.

Run once per board with each matching fixture identifier (kero, cm5, olimex, icepi, jumperless, or marble).

```text
node scripts/benchmark_layout_portfolio.mjs kero online,candidate,kicanvas,huaqiu,prism 1280 3
```
