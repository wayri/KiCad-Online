# Project search and highlights (0.9.5)

Open Explorer → Search. Search starts with loaded drawings; **Index entire project** discovers schematic and PCB files from the repository or workspace. GitHub discovery reads an immutable commit snapshot. The current viewer must have identical bytes to any already loaded source; reload if it changed. Results show their drawing path and object type. Same-kind results navigate within the viewer; the other drawing type opens a separate viewer, currently at its full drawing rather than the exact search result.

Combine literal field queries, quoted phrases, AND, OR and NOT, for example:

- `ref:R1 OR ref:R2`
- `type:footprint value:"10 k" -dnp:yes`
- `net:SENSE`, `type:net`, `type:netclass`, `netclass:Power`
- `manufacturer:Acme sheet:power`

Property names are searchable. Ordinary terms remain literal. Explicit patterns work in the same field/boolean queries:

- `ref:glob:R*` selects references starting with R; `?` matches one character and `*` any sequence. Globs match the whole field, so use `value:glob:*10k*` for contains.
- `ref:regex:^R[0-9]+$` selects resistor references containing only R and digits.
- `net:regex:"^USB_.*" OR net:glob:SPI_*` combines patterns without regex alternation.
- `regex:060[34]` and `glob:*SENSE*` search any indexed field.

Matching ignores case and uses Unicode NFKC normalization. The regex subset supports literal characters, `.`, character classes/ranges and negated classes, `\\d`, `\\w`, `\\s` and uppercase inverses, `^`/`$` anchors, and single-atom `*`, `+`, `?`. Escape literal punctuation with a backslash; quoted query values require doubled backslashes. Groups, alternation, lookarounds, backreferences, counted repetitions, lazy quantifiers and flags are rejected. Use query OR for alternatives. Parenthesized boolean queries remain unsupported.

Patterns run through a finite-state matcher, never the browser's backtracking RegExp engine. Patterns are limited to 128 characters and 64 atoms, and a search has a five-million-step pattern budget. Literal terms run first to narrow candidates. Malformed patterns or exhausted budgets show an actionable error and return no partial matches. Complex Unicode normalization can expand characters; use literal search for such values.

Enable **Multihighlight** to toggle multiple result rows, components, nets and net classes. Disable it to replace the highlight with each selection. **Highlight matches in this drawing** adds active-drawing matches when enabled, or selects the first active-drawing match when disabled. Different sheets remain separate identities. Highlights dim the surrounding drawing. Use **Fit highlights** to frame the selection. Previous/Next connection visits saved pad and pin locations. Clear or Escape removes highlights. These tools apply to 2D; SPIKE 3D retains its existing part inspection.

One discovered `.kicad_pro` applies net classes automatically; when several exist, import the desired settings file. Explorer → Nets also has a class selector and Highlight class button. Selected classes compose; removing one keeps shared nets selected by another. Saved explicit assignments and case-sensitive whole-name `*`/`?` wildcard patterns are supported. Native regex matching, buses, rule areas, derived assignments and cross-sheet schematic netlist resolution are not implemented; warnings remain visible.

Discovery is bounded to 32 drawings, 8 MiB per source and 24 MiB of source reads. Up to eight project settings files of 1 MiB each are retrieved separately. The index is bounded to 50,000 objects and 16 Mi characters; results list the first 200 matches. Highlights are limited to 200 nets and 200 objects, with at most 64 selected classes. Truncation and omitted sources are disclosed. Multiple unrelated projects in one repository may need separate review sessions.

Explorer → ERC / DRC imports saved KiCad JSON reports or reads a repository-relative JSON path. See [rule reports](rule-reports.md) for schema, association and provenance limits. Findings offer clickable location markers, arrows, severity filtering and previous/next finding and affected-item navigation. Reports are review evidence; the browser does not execute KiCad checks or verify that an imported report matches the current revision.


## Read-only navigation shortcuts (0.9.6)

Double-click a sheet symbol to enter its loaded subsheet, or select it and press Enter. Alt+Up returns to its unique loaded parent. If several parent files reference the same sheet, choose the parent in Explorer → Sheets. Missing subsheets show a diagnostic. Double-click navigation is disabled while measuring or placing an area/point comment.

E opens the property inspector for the object under the pointer, falling back to the selected object or net. H highlights a saved net under the pointer; a selected part with several connections opens its filtered net list. `/` opens and focuses global search. C opens a review comment for the pointed/selected object, or the pointed position. Space, while the canvas is focused, centers the pointed location. `?` toggles the visible keyboard guide. Existing F/Home/+/−/D/M/Escape shortcuts remain available.

Shortcuts ignore text inputs, select controls, editable content, modifier combinations and repeated keys. Alt+Up is the explicit navigation exception. Source files and geometry remain read-only: no routing, footprint movement, schematic editing or property changes. Comments, variants and page/view overrides remain review metadata. The property inspector displays saved settings; E does not open an editor.


## Interactive probe windows (development)

Select a saved component, pin/pad or net, then choose **Probe views**. Each miniature has its own camera: drag its header to move the window, drag the drawing to pan, scroll to zoom, and use the quarter-turn controls to rotate a 2D view. The selection filter chooses parts, nets or pins; selecting in a probe sends the same saved identity through cross-selection.

**Schematic**, **Layout** and **3D** switch the probe to the corresponding saved drawing. **Open probe** creates another independent window. All windows belong to the main workspace, so closing the originating popup leaves its children open. The **Links** toggle controls subtle curved provenance links. Cross-view matching uses saved identities and qualified net names; missing or ambiguous matches produce a diagnostic rather than guessing another sheet or unit.

Up to four probes can be open, including two interactive 3D probes alongside their parent 3D scene. The 3D probe shares loaded CPU geometry and model data, with its own camera and a bounded GPU context. It shows geometry visible in the parent scene; it does not generate new internal-copper geometry. Closing the main workspace releases all probes. The shared implementation passed integrated-browser checks on small saved fixtures: direct 2D pin picking, 3D part picking, independent windows, cross-view switching and popup-to-popup creation. Complex-board performance and packaged-platform checks remain pending. These changes are included in 0.12.78.

## Net highlight colors (development)

In the PCB highlight controls, choose **Net color → Layer colors** to keep each selected track, arc, pad and copper fill in its layer's color instead of the single accent. The surrounding drawing stays dimmed in either color mode. The choice is remembered and shared with other viewer windows on the same host. **Accent** restores the single highlight color. Schematic highlights retain their contrasting schematic accent.

The choice also applies to 2D and 3D probe windows and the full-net 3D overlay, including saved internal copper and via annuli. Via barrels use their saved entry-layer color. Switching colors reuses the existing 3D overlay geometry and does not fetch or parse the project again.

### Orthographic 3D inspection

Use **View → Top** (or **Z**) and enable **Ortho** beside the 3D view selector for a parallel projection without perspective distortion. The toggle preserves target-plane framing when switching back to perspective. Pad annotations, picking and comment/probe links follow the active camera. A 3D probe has its own **Orthographic projection** toggle in its view tools; changing it does not change the main camera.

### Layer focus

Open **Layers** and choose **Highlight layer**, then select a copper layer. The chosen layer remains prominent while other visible layers stay dimmed; hidden layers remain hidden. Scroll or use arrow keys over the selector to cycle layers with the same style. Choose **Isolate layer** to hide the other layers, or **Overview** to restore the saved visibility from before focusing. This is a layer-wide PCB layout focus, separate from the selected-net color preference.

PCB hover popups and highlighted-net chips show **DP** when a matching differential partner is detected. A saved KiCad 10+ tuning profile shows its impedance target or a profile badge. KiCad Online looks for the PCB's same-name project settings file at the opened revision. For a differently named project, load the matching project settings using **Net colors** or import it in **Project search**. A saved target describes the routing intent; it does not measure the trace or prove impedance compliance.

In Layout or 3D, open **Trace impedance** from the right ribbon, or use **Trace impedance…** on a routed trace. The estimate runs when the panel opens and updates when an input changes. It starts with the current net and any usable picked tracks, or the first routed net if none is selected. A detected partner is selected automatically. **Advanced inputs** contains reference-plane overrides, phase frequency and pair gap. Reference planes are prefilled only where the saved profiles agree with the supported stackup.
