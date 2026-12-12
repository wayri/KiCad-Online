# KiCad Online benchmark portfolio

The current desktop comparison and the historical 90-trial portfolio use different workloads and browser versions. The separate [WebView 45-trial comparison](https://wayri.github.io/kicad-webview/docs/performance/#layout-comparison) and selected-net 3D figures use their own protocols.

## Latest 0.68.20 5-viewer Chrome 159 comparison

[![KiCad Online v0.68.20 5-Viewer Chrome 159 Benchmark](images/0.68.20/benchmark-0.68.20-5viewer.svg)](images/0.68.20/benchmark-0.68.20-5viewer.svg)

Measured on 9 December 2026 using Chrome 159 (ANGLE D3D11, Intel Arc 140T on Windows, 1280 × 760 viewport at DPR 1) comparing KiCad Online `0.68.20` (`c47b6f5`) against KiCAD Prism, KiCad WebView, HuaQiu ECAD Viewer, and KiCanvas on the pinned public fixtures.

### Berkeley Lab Marble (42.02 MiB, ~205k primitives, cold trial t0)

| Viewer | Viewport Ready | Wheel Median | Wheel p95 | Final Draw | JS Heap |
| --- | ---: | ---: | ---: | ---: | ---: |
| **KiCad Online 0.68.20** | **2,547 ms** | **5.7 ms** | 11.9 ms | 6 ms | **240.1 MiB** |
| KiCAD Prism | 2,701 ms | 9.2 ms | 51.3 ms | 15 ms | 682.1 MiB |
| KiCad WebView (baseline) | 2,910 ms | 6.8 ms | 13.1 ms | 93 ms | 700.3 MiB |
| HuaQiu / ECAD Viewer | 7,987 ms | 5.9 ms | **9.9 ms** | **4 ms** | 928.5 MiB |
| KiCanvas | 9,370 ms | 7.2 ms | 19.4 ms | 5 ms | 840.4 MiB |

### KERO Encoder (0.69 MiB, warm trial t1 / cold heap t0)

| Viewer | Viewport Ready | Wheel Median | Wheel p95 | Final Draw | Cold JS Heap |
| --- | ---: | ---: | ---: | ---: | ---: |
| **KiCad Online 0.68.20** | 136 ms | **5.4 ms** | **11.5 ms** | 8 ms | **4.3 MiB** |
| HuaQiu / ECAD Viewer | **85 ms** | 6.8 ms | 14.1 ms | 10 ms | 26.6 MiB |
| KiCad WebView (baseline) | 110 ms | 9.3 ms | 15.2 ms | 109 ms | 10.3 MiB |
| KiCanvas | 160 ms | 5.9 ms | 15.5 ms | **5 ms** | 11.0 MiB |
| KiCAD Prism | 161 ms | 8.4 ms | 57.0 ms | **5 ms** | 24.6 MiB |

The Chrome 159 run reports specific trials. Marble uses cold trial t0. KERO uses warm trial t1 for timing and cold trial t0 for heap. Bold marks the lowest observed sample per board and metric, including ties. Wheel p95 summarizes events within the recorded trial. Sampled JavaScript heap excludes GPU and native allocations and can vary with garbage collection. The comparison used the 0.68.20 release candidate at commit c47b6f5. The subsequent release tag changed documentation and version metadata.

## Historical 0.50.4 90-trial portfolio

The 0.50.4 run compared five browser rendering surfaces on six pinned public PCB files. Ninety trials were collected on 5 December 2026 using Chrome 158.0.8127.107, ANGLE D3D11 and an Intel Arc 140T on Windows. All boards used a 1280 × 760 viewport at DPR 1.

### Layout benchmark matrix

Each cell shows median [min–max] across three trials in milliseconds. The green marker and bold values identify the lowest median for each board and metric, including ties.

[![Layout timing matrix grouped by board, with the lowest medians marked](images/0.50.4/layout-benchmark-matrix.svg)](images/0.50.4/layout-benchmark-matrix.svg)

<details>
<summary>Read the full matrix as a text table</summary>

| Board | Metric | KiCad Online 0.50.4 | KiCad WebView 1.2.7 | KiCanvas | HuaQiu ECAD Viewer | KiCAD Prism |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| **KERO Encoder** | Viewport ready | 533 [330–541] | 266 [172–281] | 271 [220–301] | **208 [151–236]** | 307 [262–335] |
|  | Wheel p95 | 35 [31.5–37.8] | **21.6 [21.2–31.3]** | 302 [22.5–324.2] | 22.1 [20.8–22.4] | 35.2 [26.2–328.3] |
|  | Final draw | 103 [102–109] | 159 [145–167] | **12 [10–15]** | **12 [11–17]** | 16 [15–26] |
| **CM5 Minima** | Viewport ready | 437 [407–488] | **265 [264–573]** | 922 [820–1,557] | 895 [501–972] | 427 [380–460] |
|  | Wheel p95 | 36.9 [34.1–468.7] | 30.2 [23.9–319.1] | **24.1 [23.7–314.2]** | 24.7 [23.5–37.3] | 109.4 [88.9–306.9] |
|  | Final draw | 102 [100–103] | 147 [141–149] | 24 [15–25] | 14 [7–18] | **13 [12–25]** |
| **OLIMEX ESP32-P4** | Viewport ready | 556 [464–567] | **337 [327–459]** | 675 [627–951] | 468 [410–1,118] | 731 [574–747] |
|  | Wheel p95 | **36.5 [34.3–37.5]** | 383.1 [29.3–383.8] | 330.7 [23.2–409.8] | 38.8 [23.7–293.1] | 307.1 [287.2–371.2] |
|  | Final draw | 100 [97–111] | 155 [153–159] | **19 [19–22]** | 21 [18–22] | 20 [17–28] |
| **IcePi SBC** | Viewport ready | 683 [653–1,175] | **657 [401–857]** | 7,011 [5,140–7,535] | 2,820 [2,723–3,757] | 834 [626–871] |
|  | Wheel p95 | 34.9 [33.1–35] | 23.9 [20.5–24] | **22.9 [19.4–23.6]** | 27.8 [24.3–323] | 95.2 [81.9–442.2] |
|  | Final draw | 144 [143–145] | 309 [307–313] | **13 [10–14]** | 17 [12–22] | 29 [25–35] |
| **Jumperless V5** | Viewport ready | 2,443 [1,614–2,605] | **1,650 [1,518–1,783]** | 5,320 [4,335–6,256] | 4,518 [4,423–5,224] | 2,416 [2,312–2,461] |
|  | Wheel p95 | 34.1 [32.8–35.1] | 25.9 [24.1–338.2] | **21.9 [20.3–25.1]** | 40.5 [32.9–56.1] | 328.1 [57.1–403.9] |
|  | Final draw | 142 [142–154] | 312 [310–315] | **14 [12–17]** | 21 [17–22] | 27 [21–30] |
| **Marble** | Viewport ready | 4,605 [2,614–4,926] | **2,417 [2,383–3,685]** | 11,123 [10,224–12,490] | 8,183 [6,307–10,012] | 3,466 [3,268–3,658] |
|  | Wheel p95 | 256.8 [34–266.6] | 268.2 [20.6–340] | **23.5 [23.4–23.8]** | **23.5 [23.3–24.9]** | 116.6 [39.3–271.8] |
|  | Final draw | 146 [141–158] | 315 [306–316] | 24 [17–24] | 22 [19–24] | **17 [16–18]** |

</details>

KiCad Online’s median wheel-to-frame p95 was **34.1–256.8 ms** across six boards. Its median viewport readiness was **437–4,605 ms**, and its median final draw was **100–146 ms**.

Lowest medians by board in this run were distributed as follows. Ties count for both viewers.

| Metric | Viewer and number of boards |
| --- | --- |
| Viewport ready | KiCad WebView 1.2.7 (5), HuaQiu ECAD Viewer (1) |
| Wheel p95 | KiCanvas (4), KiCad WebView 1.2.7 (1), KiCad Online 0.50.4 (1), HuaQiu ECAD Viewer (1) |
| Final draw | KiCanvas (4), KiCAD Prism (2), HuaQiu ECAD Viewer (1) |

[Download all 90 Layout trials](benchmarks/0.50.4-layout-trials.csv) · [Historical 0.50.3 matrix and 0.50.2 motion results](https://github.com/wayri/KiCad-Online/blob/v0.50.4/docs/BENCHMARKS.md) · [Archived 0.20.8 README benchmark](https://github.com/wayri/KiCad-Online/blob/acab83a280e053c3b9396c0d95ecc1e04bc7aec5/README.md)

Separate Online-only trials on the same fixtures before release recorded median wheel p95 of **16.3–16.9 ms**. The five-viewer rerun had wider latency ranges across viewers. The matrix uses the five-viewer rerun to determine winners. [Download the 18 Online-only trials](benchmarks/0.50.4-online-only-layout-trials.csv)

## Measurement scope

- **Viewport ready** starts at viewer initialization and includes the local fixture fetch, loading the drawing, an observed draw call and two animation frames. KiCad Online uses its drawing worker and verified WebGL2 renderer. Peers use their pinned browser embed or interactive rendering surfaces.
- **Wheel p95** is input-to-next-animation-frame latency for 12 trusted wheel events in each trial. Eight zoom in and four zoom out at the same viewport position.
- **Final draw** runs from the final wheel event to the last instrumented WebGL or Canvas draw observed in a 650 ms window. This proxy includes each implementation’s settling behavior. It does not establish equivalent visual completeness across renderers.
- **JavaScript heap samples** are retained in the CSV for inspection. Garbage collection at the shared browser sampling point varies, and the sample omits GPU and native allocations, so memory has no benchmark winner.
- Each board used an isolated Chrome profile. Viewer order rotated over the three trials, and the same loopback server supplied the pinned files with HTTP caching disabled. Network repository loading, signed-in review, native desktop applications and entire self-hosted product stacks were outside the timed Layout task.
- KiRI and ECAD Forge appear in the [feature comparison](../README.md#feature-comparison). This run has no measurements for them. KiRI generates revision reports before browser viewing, which is a separate workflow.

## Selected-net 3D on 0.50.4

The balanced-quality test used three GND-selected trials per board at 1100 × 750 and DPR 1. These measurements use animation-frame gaps during viewport gestures. The first number is the median trial p95 and brackets contain the largest observed gap in milliseconds.

| Board | Selected primitives | Zoom p95 [max] | Pan p95 [max] | Orbit p95 [max] |
| --- | ---: | ---: | ---: | ---: |
| Jumperless V5 | 4,423 | 8.6 [608.1] | 8.6 [17.7] | 8.6 [16.4] |
| Marble | 6,052 | 16.8 [33.5] | 8.6 [18.1] | 16.4 [16.8] |

[Download the 3D gesture results](benchmarks/0.50.4-selected-net-3d.csv)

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

## Viewer artifacts and reproduction

- KiCad Online source was `3a292553ff4437b1ac11e0d12ca5bdde5593825c`. KiCAD Prism used browser-engine revision `d262236964c3f754d17494213ddfc7f04654c45d`. [KiCad Online release](https://github.com/wayri/KiCad-Online/releases/tag/v0.50.4) · [KiCAD Prism revision](https://github.com/krishna-swaroop/KiCAD-Prism/tree/d262236964c3f754d17494213ddfc7f04654c45d)
- KiCad WebView used its 1.2.7 bundle. KiCanvas and HuaQiu used the pinned bundles from the original WebView comparison. [KiCad WebView](https://wayri.github.io/kicad-webview/) · [KiCanvas embedding](https://kicanvas.org/embedding/) · [HuaQiu ECAD Viewer](https://github.com/Huaqiu-Electronics/ecad-viewer)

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

Use the tagged [benchmark harness](https://github.com/wayri/KiCad-Online/blob/v0.50.4/scripts/benchmark_layout_portfolio.mjs) with Node.js 24 and Chrome. Set `KICAD_ONLINE_BENCH_SOURCE` to the 0.50.4 checkout, `KICAD_ONLINE_BENCH_STAGE` to an empty writable directory, and `KICAD_ONLINE_BENCH_BOARD` to the selected PCB. Set `KICAD_ONLINE_BENCH_WEBVIEW` to the pinned WebView bundle and `KICAD_ONLINE_BENCH_ADAPTERS` to the directory of the other hashed browser artifacts.

Run once per fixture (`kero`, `cm5`, `olimex`, `icepi`, `jumperless`, or `marble`).

```text
node scripts/benchmark_layout_portfolio.mjs kero online,candidate,kicanvas,huaqiu,prism 1280 3
```
