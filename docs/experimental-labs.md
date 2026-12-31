# Viewer experiments

Production uses Fast Interference Check and Fast DC drop. Development harnesses can pass `experimentalSI: true` to KiCadFastSIPanel.open for the Fast EMI screen or `experimentalPI: true` to KiCadFastPIWorkspace.mount for the return path and thermal controls. Neither option is enabled by the viewer.

## Copper heating and cooldown

Run Fast DC Drop for a selected copper network. Expand **Thermal transient**. Supply the effective thermal resistance to ambient in K/W and heat capacity in J/K for the same region. Set the heating and cooling durations. Move over the chart or use the arrow keys on the slider to read the temperature.

The solved copper loss P is constant while heating and zero during cooldown. The initial temperature equals ambient. With a single lumped thermal mass the time constant is R times C in seconds. The rise at time t while heating is P times R times (1 minus exp(-t/RC)). After switch-off the rise decays exponentially with the same time constant. The continuous result assumes the load remains on forever. R and C are deliberately blank until supplied.

For 2 W, 10 K/W, 3 J/K and 25 C ambient, the temperature reaches 37.6424 C after 30 seconds and falls to 29.6509 C after 30 seconds off. The continuous result is 45 C. This estimates a region average with no spatial resolution, neighboring devices, airflow model or dynamic electrical feedback. The existing copper feedback estimate and this temperature are separate.

## In-place part drafts

Select a symbol or footprint. In **Properties**, expand **Edit metadata** and enable local editing. The flag starts off for each workspace. Save updates in the existing BoM draft for that project, revision and variant. Selection changes discard unsaved inputs. Use the BoM manager for grouped editing, JSON backup and reset. Symbols and footprints retain independent identities. Check the scope before sharing CSVs. When enabled the drawing download includes local management fields including notes. Disabling editing leaves saved drafts intact.

The source drawing, library, geometry and Git history stay unchanged. A future source editor should present a field-only diff against the exact source revision, reject conflicting changes, and offer a downloadable patch before any remote write.

## Suggested follow-up experiments

| Tool | Data to reuse | First validation |
|---|---|---|
| Board temperature map | Copper occupancy by layer, via spans, stackup, explicit heat sources and boundary conditions | Check energy balance, mesh convergence and measured board temperatures |
| Return path inspection | Reference planes, cutouts, layer changes and return vias | Compare a route over continuous copper with a known plane crossing |
| Power budget by variant | Populated parts and dissipation fields with units | Reconcile totals with hand calculations and report missing values separately |
| Review impact of metadata edits | Saved local drafts and revision comparisons | Confirm an MPN change affects only the intended part and variant |
