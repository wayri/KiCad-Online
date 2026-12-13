# Flex and rigid-flex preview

Keep **Edge.Cuts** closed around the whole board, including the flex. Draw two parallel **User.2** graphic lines across the board where rigid material ends and resumes. Extend them just beyond both edges. The outline completes the sides of the amber region and preserves cutouts. Use separate lines for transitions, since rectangles and polygons designate stiffeners.

Place each **User.1** bend parallel to and between those lines. The nearest transition limits the bend radius and angle. Repeat the pair for each separate flex section. With no transition pair, the original User.1 preview remains available. Amber in Layout and 3D represents a Kapton-style coverlay for inspection only. It adds no material, thickness or length.

Draw a straight board-level line across the entire board on **User.1**. Snap both ends to the outer Edge.Cuts or extend them past the edge. In **3D → Flex**, hover or tap a dashed line and drag the slider. Use the arrow keys for 1° increments or Home and End for −180° and +180°. Zero resets the selected bend. Flatten resets all bends. Exit returns to the normal board. Fold settings live only in the current viewer.

Each bend has an angle and an inner radius measured to the surface of a virtual cylinder. Use the radius slider or enter millimetres in the Inner R field. The initial radius is a preview setting of up to 5 mm where space permits. The curved section uses existing board length equally on either side of the line. The mid-plane radius equals the inner radius plus half the board thickness. For a 0.20 mm board, a 90° turn around a 5 mm cylinder uses 8.01 mm of existing board. A smaller cylinder produces a tighter turn at the same angle. The remaining board follows the tangent. The preview keeps original materials and does not modify the PCB file.

The first line determines the stationary side. Up to eight noncrossing bends can be active. Available space is checked along the centre normal and against other active bends. Keep components outside the curved band. Models are moved rigidly. This preview does not check collisions or guarantee clearance at every point of an irregular outline.

**User.2** rectangles and polygons mark stiffener outlines only. No thickness or material is assigned. Only User.1 and User.2 are interpreted as flex guides.

## Bend check

Enter a copper strain limit in percent from the fabricator for the intended flex life. Leave it blank to skip the comparison. Inspect the stack thickness and the editable elastic moduli before interpreting results. The initial film and copper values are illustrative, based on [DuPont Kapton HN](https://www.dupont.com/content/dam/electronics/amer/us/en/electronics/public/documents/en/EI-10142_Kapton-Summary-of-Properties.pdf) and [C11000](https://alloys.copper.org/alloy/C11000). These values are not inferred material properties.

The viewer samples 65 sections over the developed bend arc (a 2 mm inspection band when flat), at 2048 samples across its span. It estimates local copper width fractions using routed copper, saved zone fills, approximate pads and vias. For each section it substitutes copper for film at each copper depth. It finds the elastic centroid weighted by modulus times area, then sums modulus times second moment about that centroid. The harmonic mean of section rigidities times hinge span gives effective EI in N·mm². Estimated rotational compliance is arc length divided by EI. The peak nominal copper strain at the entered radius is the largest copper surface distance from its local elastic centroid divided by the mid-plane radius.

The estimate assumes small elastic strains, constant curvature, perfect bonding and one board-wide stack. On rigid-flex designs the saved rigid stack can differ substantially from the flex region. Stiffness and strain are withheld if stack depths are unavailable. Stiffeners only trigger a proximity warning. Local laminate changes, artwork, cutouts, adhesive effects, copper temper, strain concentration, plasticity, fatigue and delamination are outside the model. Check the actual flex stack and bend specification with your fabricator.
