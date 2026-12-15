# Legacy KiCad and Cadence import checks

These checks use the KiCad Online development checkout based on 0.68.54. The files are external examples. The automated tests use small generated fixtures.

## Capture and Allegro

Load each pair together with local import. Build the design model and render the converted board, root schematic and each generated page. Compare unique board references against schematic references after folding case and excluding power symbols. Check that every drawing has primitives. Counts below describe recovered data. Reference coverage alone does not establish electrical or graphical equivalence.

| Project | Board references found in schematic | Numbered pads | Track segments and arcs | Vias |
| --- | ---: | ---: | ---: | ---: |
| [Bicycle taillight](https://github.com/Buzoz/Bicycle_LED_Taillight_PCB/tree/05eb27d9bf84cc05c0714e120c3087938ddb4bf5/Hardware_Design) | 12/12 | 26 | 60 | 0 |
| [Vibration sensor](https://github.com/adrian-necula/Vibration_Sensor/tree/4eb7b9843934a81e2eb86518701e2b24d5424009/Design_Files) | 11/11 | 37 | 53 | 8 |
| [LaunchPad CC1310](https://github.com/sangphanthanh/CP_SmartGarden/tree/032f605cc1d97f0b293c117c269594f6b710cd25/Document/Hardware/mcu/swrc319/Cadence) | 143/143 | 624 | 1,452 | 522 |
| [CutiePi schematic](https://github.com/cutiepi-io/cutiepi-board/tree/1c5492733812fe1ae23d3b046f65bc3c73a0dd2f) with the [KiCad QA board](https://github.com/KiCad/kicad-source-mirror/tree/master/qa/data/pcbnew/plugins/allegro/boards/CutiePi_V2_3_v166) | 296/296 | 1,064 | 4,251 | 1,146 |

The taillight references and values matched PROIECTCAD.BOM. The sensor uses Button-Cell and BUTTON-CELL. LaunchPad has 14 additional M references on the schematic. CutiePi has two recovered circuit pages and a text-only contents page that is skipped. The KiCad QA motor encoder and FPC interposer boards also produced drawings with 12 and 2 placements respectively.

The binary board view is a partial preview. Pad shapes and via diameters use saved bounds. Unsupported records, pours, board text, mask geometry, blind spans and stackup details can be missing. Use the schematic for component values when the board lacks them. Native BRD comparison was unavailable because the local KiCad CLI importer exited without producing a board.

## Legacy KiCad

| Project | Reachable schematic files | Board drawing primitives | Board CSV rows excluding header |
| --- | ---: | ---: | ---: |
| [VNA](https://github.com/Ttl/vna/tree/7f11b07) | 7 | 23,940 | 342 |
| [VNA2](https://github.com/Ttl/vna2/tree/2cf0efb) | 14 | 35,127 | 522 |

Check connector orientation, sheet fields and bus entries against native SVG exports. VNA has 12 reachable bus entries. VNA2 has a separate microcontroller page outside the active hierarchy. Custom worksheets and unfilled zones still require manual review.

Run the focused fixtures from the repository root with Node.

```sh
node --test extension/tests/legacy-geometry.test.cjs extension/tests/orcad-capture-binary.test.cjs extension/tests/orcad-allegro-pspice.test.cjs extension/tests/review-workspace.test.cjs
```
