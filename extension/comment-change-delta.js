/* Scoped design-change delta computation and transient SVG overlay controller for review comments. */
((root) => {
  "use strict";

  const MAX_PRIMITIVES = 600;
  const AREA_MARGIN_MM = 1.5;
  const NEARBY_MARGIN_MM = 2.0;
  const POINT_RADIUS_MM = 4.0;
  const SVG_NS = "http://www.w3.org/2000/svg";
  const NEARBY_KINDS = new Set(["track", "via", "pad", "arc", "wire", "bus", "junction"]);
  const COMPONENT_KINDS = new Set(["footprint", "module", "symbol"]);

  const round3 = (n) => Math.round(Number(n) * 1000) / 1000;
  const fmtNum = (n) => {
    const r = Math.round(n * 10) / 10;
    return Object.is(r, -0) ? "0" : String(r);
  };
  const finite = (n) => typeof n === "number" && Number.isFinite(n);
  const validPoint = (p) => Boolean(p && finite(p.x) && finite(p.y));

  function shortRef(ref) {
    const text = String(ref || "").trim();
    if (!text) return "prev";
    return /^[0-9a-f]{12,}$/i.test(text) ? text.slice(0, 7) : text;
  }

  function normalizeAngleDelta(deg) {
    if (!Number.isFinite(deg)) return 0;
    let d = ((deg % 360) + 360) % 360;
    if (d > 180) d -= 360;
    return Math.round(d * 100) / 100;
  }

  function canHighlightChange(note, currentScope = {}) {
    const file = note?.anchor?.file;
    const ref = note?.anchor?.ref;
    if (typeof file !== "string" || !file.trim() || typeof ref !== "string" || !ref.trim()) {
      return false;
    }
    const state = String(note.effectiveState || note.state || "").toLowerCase();
    const ghState = String(note?.github?.state || "").toLowerCase();
    return (
      state === "resolved" ||
      state === "closed" ||
      ghState === "closed" ||
      ghState === "merged" ||
      Boolean(currentScope?.ref && ref !== currentScope.ref)
    );
  }

  function normalizeAreaBox(area) {
    if (!area || typeof area !== "object") return null;
    if (Array.isArray(area) || Array.isArray(area.points)) {
      const pts = (Array.isArray(area) ? area : area.points).filter(validPoint);
      if (pts.length < 2) return null;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of pts) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      const width = maxX - minX, height = maxY - minY;
      if (width <= 0 && height <= 0) return null;
      return {
        x: minX,
        y: minY,
        width: Math.max(width, 0.01),
        height: Math.max(height, 0.01),
        ...(pts.length >= 3 ? { points: pts.map((p) => ({ x: p.x, y: p.y })) } : {})
      };
    }
    if (finite(area.x) && finite(area.y) && finite(area.width) && finite(area.height) && area.width > 0 && area.height > 0) {
      return { x: area.x, y: area.y, width: area.width, height: area.height };
    }
    if (finite(area.x1) && finite(area.y1) && finite(area.x2) && finite(area.y2)) {
      const x = Math.min(area.x1, area.x2);
      const y = Math.min(area.y1, area.y2);
      const width = Math.abs(area.x2 - area.x1);
      const height = Math.abs(area.y2 - area.y1);
      if (width > 0 && height > 0) return { x, y, width, height };
    }
    return null;
  }

  function expandBox(box, margin) {
    if (!box) return null;
    return {
      minX: box.minX - margin,
      minY: box.minY - margin,
      maxX: box.maxX + margin,
      maxY: box.maxY + margin
    };
  }

  function boxFromArea(areaBox, margin = 0) {
    if (!areaBox) return null;
    return {
      minX: areaBox.x - margin,
      minY: areaBox.y - margin,
      maxX: areaBox.x + areaBox.width + margin,
      maxY: areaBox.y + areaBox.height + margin
    };
  }

  function boxFromPoint(pt, radius) {
    if (!validPoint(pt)) return null;
    return { minX: pt.x - radius, minY: pt.y - radius, maxX: pt.x + radius, maxY: pt.y + radius };
  }

  function mergeBoxes(boxes) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const b of boxes) {
      if (!b) continue;
      if (b.minX < minX) minX = b.minX;
      if (b.minY < minY) minY = b.minY;
      if (b.maxX > maxX) maxX = b.maxX;
      if (b.maxY > maxY) maxY = b.maxY;
    }
    return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
  }

  function pointInBox(p, box) {
    return Boolean(p && box && p.x >= box.minX && p.x <= box.maxX && p.y >= box.minY && p.y <= box.maxY);
  }

  function boxesIntersect(a, b) {
    return Boolean(a && b && a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY);
  }

  function segmentIntersectsBox(a, b, box) {
    if (!validPoint(a) || !validPoint(b) || !box) return false;
    if (pointInBox(a, box) || pointInBox(b, box)) return true;
    const dx = b.x - a.x, dy = b.y - a.y;
    let t0 = 0, t1 = 1;
    const checks = [
      [-dx, a.x - box.minX],
      [dx, box.maxX - a.x],
      [-dy, a.y - box.minY],
      [dy, box.maxY - a.y]
    ];
    for (const [p, q] of checks) {
      if (Math.abs(p) < 1e-12) {
        if (q < 0) return false;
      } else {
        const r = q / p;
        if (p < 0) {
          if (r > t1) return false;
          if (r > t0) t0 = r;
        } else {
          if (r < t0) return false;
          if (r < t1) t1 = r;
        }
      }
    }
    return t0 <= t1;
  }

  function primitiveBounds(p) {
    if (!p) return null;
    if (p.zoneBounds && finite(p.zoneBounds.x) && finite(p.zoneBounds.y)) {
      return {
        minX: p.zoneBounds.x,
        minY: p.zoneBounds.y,
        maxX: p.zoneBounds.x + (p.zoneBounds.w || 0),
        maxY: p.zoneBounds.y + (p.zoneBounds.h || 0)
      };
    }
    if (Array.isArray(p.points) && p.points.length) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const pt of p.points) {
        if (!validPoint(pt)) continue;
        if (pt.x < minX) minX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y > maxY) maxY = pt.y;
      }
      return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
    }
    if ((p.type === "circle" || p.type === "pad") && finite(p.x) && finite(p.y)) {
      const r = finite(p.r) ? Math.abs(p.r) : 0;
      return { minX: p.x - r, minY: p.y - r, maxX: p.x + r, maxY: p.y + r };
    }
    if (p.type === "arc" && validPoint(p.start) && validPoint(p.mid) && validPoint(p.end)) {
      return {
        minX: Math.min(p.start.x, p.mid.x, p.end.x),
        minY: Math.min(p.start.y, p.mid.y, p.end.y),
        maxX: Math.max(p.start.x, p.mid.x, p.end.x),
        maxY: Math.max(p.start.y, p.mid.y, p.end.y)
      };
    }
    if (finite(p.x) && finite(p.y)) {
      return { minX: p.x, minY: p.y, maxX: p.x, maxY: p.y };
    }
    return null;
  }

  function primitiveIntersectsBox(p, box) {
    if (!p || !box) return false;
    if (p.type === "line" && Array.isArray(p.points) && p.points.length >= 2) {
      return segmentIntersectsBox(p.points[0], p.points[1], box);
    }
    if (p.type === "polyline" && Array.isArray(p.points) && p.points.length >= 2) {
      for (let i = 0; i < p.points.length - 1; i++) {
        if (segmentIntersectsBox(p.points[i], p.points[i + 1], box)) return true;
      }
      return false;
    }
    return boxesIntersect(primitiveBounds(p), box);
  }

  function isRenderablePrimitive(p) {
    if (!p || p.frame || p.layer === "Worksheet" || p.hidden) return false;
    if (p.kind === "drill" || p.kind === "footprint-hit") return false;
    if (p.pick && p.stroke === false && !p.fill) return false;
    return true;
  }

  function primitiveSignature(p) {
    let coords = "";
    if (p.zoneCoordinates && p.zoneCoordinates.length) {
      const z = p.zoneCoordinates;
      const b = p.zoneBounds || { x: 0, y: 0, w: 0, h: 0 };
      coords = `z:${z.length}:${round3(b.x)},${round3(b.y)},${round3(b.w)},${round3(b.h)},${round3(z[0])},${round3(z[1])}`;
    } else if (Array.isArray(p.points) && p.points.length) {
      coords = p.points.map((pt) => `${round3(pt.x)},${round3(pt.y)}`).join(";");
    } else if ((p.type === "circle" || p.type === "pad") && finite(p.x) && finite(p.y)) {
      coords = `${round3(p.x)},${round3(p.y)},${round3(p.r || 0)}`;
    } else if (p.type === "arc" && p.start && p.mid && p.end) {
      coords = `${round3(p.start.x)},${round3(p.start.y)};${round3(p.mid.x)},${round3(p.mid.y)};${round3(p.end.x)},${round3(p.end.y)}`;
    } else if (finite(p.x) && finite(p.y)) {
      coords = `${round3(p.x)},${round3(p.y)},${round3(p.angle || 0)},${String(p.text ?? "")}`;
    }
    return [
      p.kind || "",
      p.layer || "",
      p.type || "",
      p.uuid || "",
      p.netName || "",
      round3(p.width || 0),
      coords
    ].join("|");
  }

  function diffScopedPrimitives(beforeList, afterList) {
    const afterCounts = new Map();
    for (const p of afterList) {
      const sig = primitiveSignature(p);
      afterCounts.set(sig, (afterCounts.get(sig) || 0) + 1);
    }
    const beforeCounts = new Map();
    const beforeDiff = [];
    for (const p of beforeList) {
      const sig = primitiveSignature(p);
      beforeCounts.set(sig, (beforeCounts.get(sig) || 0) + 1);
      const rem = afterCounts.get(sig) || 0;
      if (rem > 0) afterCounts.set(sig, rem - 1);
      else beforeDiff.push(p);
    }
    const afterDiff = [];
    const matchedBefore = new Map();
    for (const [sig, cnt] of beforeCounts) matchedBefore.set(sig, cnt);
    for (const p of afterList) {
      const sig = primitiveSignature(p);
      const rem = matchedBefore.get(sig) || 0;
      if (rem > 0) matchedBefore.set(sig, rem - 1);
      else afterDiff.push(p);
    }
    const priority = (p) => (p.kind === "zone" ? 2 : p.kind === "text" || p.kind === "property" ? 1 : 0);
    beforeDiff.sort((a, b) => priority(a) - priority(b));
    afterDiff.sort((a, b) => priority(a) - priority(b));
    return {
      beforePrimitives: beforeDiff.slice(0, MAX_PRIMITIVES),
      afterPrimitives: afterDiff.slice(0, MAX_PRIMITIVES)
    };
  }

  function changeMatchesTarget(change, { uuid, ownerUuid, reference }) {
    const bUuid = change.before?.uuid;
    const aUuid = change.after?.uuid;
    if (uuid && (bUuid === uuid || aUuid === uuid || change.id.includes(`uuid:${uuid}/`))) return true;
    if (ownerUuid && (bUuid === ownerUuid || aUuid === ownerUuid || change.id.includes(`uuid:${ownerUuid}/`))) return true;
    if (reference) {
      const bRef = change.before?.properties?.Reference;
      const aRef = change.after?.properties?.Reference;
      if (bRef === reference || aRef === reference) return true;
    }
    return false;
  }

  function buildSummary(scopedChanges, beforePrimitives, afterPrimitives, vector) {
    if (!beforePrimitives.length && !afterPrimitives.length && !scopedChanges.length) {
      return "No scoped changes in target region";
    }
    const parts = [];
    if (vector) {
      if (Math.abs(vector.dx) >= 0.01) parts.push(`${vector.dx > 0 ? "+" : ""}${fmtNum(vector.dx)} mm X`);
      if (Math.abs(vector.dy) >= 0.01) parts.push(`${vector.dy > 0 ? "+" : ""}${fmtNum(vector.dy)} mm Y`);
      if (Math.abs(vector.dAngle) >= 0.1) parts.push(`${vector.dAngle > 0 ? "+" : ""}${fmtNum(vector.dAngle)}°`);
    }

    const kindMap = {
      segment: ["track", "tracks"],
      track: ["track", "tracks"],
      via: ["via", "vias"],
      zone: ["zone", "zones"],
      "zone-outline": ["zone", "zones"],
      pad: ["pad", "pads"],
      wire: ["wire", "wires"],
      bus: ["bus", "buses"],
      arc: ["arc", "arcs"],
      junction: ["junction", "junctions"],
      label: ["label", "labels"],
      global_label: ["label", "labels"],
      hierarchical_label: ["label", "labels"],
      footprint: ["part", "parts"],
      module: ["part", "parts"],
      symbol: ["symbol", "symbols"]
    };

    const tally = new Map();
    const recordItem = (kind, status) => {
      if (vector && COMPONENT_KINDS.has(kind)) return;
      const names = kindMap[kind] || [kind.replace(/_/g, " "), `${kind.replace(/_/g, " ")}s`];
      const key = names[1];
      const entry = tally.get(key) || { singular: names[0], plural: names[1], added: 0, removed: 0, modified: 0 };
      entry[status] = (entry[status] || 0) + 1;
      tally.set(key, entry);
    };

    if (scopedChanges.length) {
      for (const c of scopedChanges) recordItem(c.kind || "object", c.status || "modified");
    } else {
      for (const p of afterPrimitives) recordItem(p.kind || p.type || "object", "added");
      for (const p of beforePrimitives) recordItem(p.kind || p.type || "object", "removed");
    }

    for (const entry of tally.values()) {
      const total = entry.added + entry.removed + entry.modified;
      if (!total) continue;
      const noun = total === 1 ? entry.singular : entry.plural;
      if (entry.added && !entry.removed && !entry.modified) parts.push(`+${entry.added} ${noun}`);
      else if (entry.removed && !entry.added && !entry.modified) parts.push(`-${entry.removed} ${noun}`);
      else parts.push(`${total} ${noun}`);
      if (parts.length >= 4) break;
    }

    if (!parts.length) {
      const total = Math.max(beforePrimitives.length, afterPrimitives.length);
      parts.push(`${total} ${total === 1 ? "change" : "changes"}`);
    }
    return `Δ ${parts.join(", ")}`;
  }

  function computeFocusBounds(anchor, areaBox, beforePrimitives, afterPrimitives, vector) {
    const boxes = [];
    if (areaBox) boxes.push(boxFromArea(areaBox, 0));
    for (const p of beforePrimitives) boxes.push(primitiveBounds(p));
    for (const p of afterPrimitives) boxes.push(primitiveBounds(p));
    if (vector?.from) boxes.push(boxFromPoint(vector.from, 0.5));
    if (vector?.to) boxes.push(boxFromPoint(vector.to, 0.5));
    let merged = mergeBoxes(boxes);
    if (!merged && validPoint(anchor?.position)) {
      merged = boxFromPoint(anchor.position, POINT_RADIUS_MM);
    }
    if (!merged) return null;
    return {
      x: round3(merged.minX),
      y: round3(merged.minY),
      w: round3(Math.max(merged.maxX - merged.minX, 0.1)),
      h: round3(Math.max(merged.maxY - merged.minY, 0.1))
    };
  }

  function resolveDependencies(options) {
    const req = typeof require === "function" ? require : null;
    const designDiff = options.designDiff || root.KiCadDesignDiff || (req ? req("./design-diff.js") : null);
    const pcbRenderer = options.pcbRenderer || root.KiCadPCBRenderer || (req ? req("./pcb-renderer.js") : null);
    const schematicRenderer = options.schematicRenderer || root.KiCadSchematicRenderer || (req ? req("./schematic-renderer.js") : null);
    if (!designDiff) throw new Error("KiCadDesignDiff is unavailable.");
    return { designDiff, pcbRenderer, schematicRenderer };
  }

  function computeScopedDelta(options = {}) {
    const { note, beforeSource, afterSource, afterDesign } = options;
    if (!note || !note.anchor || typeof note.anchor !== "object") {
      throw new Error("Invalid comment anchor for change delta.");
    }
    if (typeof beforeSource !== "string" || typeof afterSource !== "string") {
      throw new Error("Both beforeSource and afterSource strings are required.");
    }
    const anchor = note.anchor;
    const filePath = options.filePath || anchor.file || "design.kicad_pcb";
    const areaBox = normalizeAreaBox(anchor.area);

    if (beforeSource === afterSource) {
      return {
        unchanged: true,
        anchorRef: anchor.ref || "",
        changes: [],
        beforePrimitives: [],
        afterPrimitives: [],
        afterUuids: [],
        afterReferences: [],
        afterNetNames: [],
        areaBox,
        vector: null,
        summary: "No file changes between revisions",
        targetBounds: null,
        focusBounds: computeFocusBounds(anchor, areaBox, [], [], null)
      };
    }

    const { designDiff, pcbRenderer, schematicRenderer } = resolveDependencies(options);
    const isPcb = /\.kicad_pcb$/i.test(filePath);
    const renderer = isPcb ? pcbRenderer : schematicRenderer;
    if (!renderer?.build) {
      throw new Error(`Renderer unavailable for ${filePath}.`);
    }

    const diffResult = designDiff.compareProjects(
      [{ path: filePath, content: beforeSource }],
      [{ path: filePath, content: afterSource }]
    );
    const allChanges = diffResult?.changes || [];
    const parseOpts = isPcb ? { compactCopper: true } : {};
    const beforeDesign = renderer.build(designDiff.parse(beforeSource, parseOpts), filePath);
    const resolvedAfterDesign = afterDesign || renderer.build(designDiff.parse(afterSource, parseOpts), filePath);

    const beforeAll = (beforeDesign?.primitives || []).filter(isRenderablePrimitive);
    const afterAll = (resolvedAfterDesign?.primitives || []).filter(isRenderablePrimitive);

    let beforeScoped = [];
    let afterScoped = [];
    let scopedChanges = [];
    let vector = null;

    if (areaBox) {
      const box = boxFromArea(areaBox, AREA_MARGIN_MM);
      beforeScoped = beforeAll.filter((p) => primitiveIntersectsBox(p, box));
      afterScoped = afterAll.filter((p) => primitiveIntersectsBox(p, box));
      const scopedResult = diffScopedPrimitives(beforeScoped, afterScoped);
      const changedUuids = new Set();
      for (const p of [...scopedResult.beforePrimitives, ...scopedResult.afterPrimitives]) {
        if (p.uuid) changedUuids.add(p.uuid);
        if (p.ownerUuid) changedUuids.add(p.ownerUuid);
      }
      scopedChanges = allChanges.filter((c) => {
        if (pointInBox(c.before?.position, box) || pointInBox(c.after?.position, box)) return true;
        return Boolean(
          (c.before?.uuid && changedUuids.has(c.before.uuid)) ||
          (c.after?.uuid && changedUuids.has(c.after.uuid))
        );
      });
      return finalizeDelta({
        anchor,
        areaBox,
        scopedChanges,
        ...scopedResult,
        vector: null
      });
    }

    if (anchor.uuid || anchor.ownerUuid || anchor.reference) {
      const target = {
        uuid: anchor.uuid || null,
        ownerUuid: anchor.ownerUuid || null,
        reference: anchor.reference || null
      };
      const matchesTarget = (p) => Boolean(
        (target.uuid && (p.uuid === target.uuid || p.ownerUuid === target.uuid)) ||
        (target.ownerUuid && (p.uuid === target.ownerUuid || p.ownerUuid === target.ownerUuid)) ||
        (target.reference && p.reference === target.reference)
      );

      // Include footprint-hit / symbol pick boxes when computing component extents.
      const beforeTargetAny = (beforeDesign?.primitives || []).filter((p) => !p.frame && p.layer !== "Worksheet" && matchesTarget(p));
      const afterTargetAny = (resolvedAfterDesign?.primitives || []).filter((p) => !p.frame && p.layer !== "Worksheet" && matchesTarget(p));

      const compChange = allChanges.find((c) => COMPONENT_KINDS.has(c.kind) && changeMatchesTarget(c, target));
      if (compChange && validPoint(compChange.before?.position) && validPoint(compChange.after?.position)) {
        const dx = round3(compChange.after.position.x - compChange.before.position.x);
        const dy = round3(compChange.after.position.y - compChange.before.position.y);
        const bAngle = Number(compChange.before.properties?.Angle || 0);
        const aAngle = Number(compChange.after.properties?.Angle || 0);
        const dAngle = normalizeAngleDelta(aAngle - bAngle);
        if (Math.hypot(dx, dy) > 0.001 || Math.abs(dAngle) > 0.05) {
          vector = {
            from: { x: compChange.before.position.x, y: compChange.before.position.y },
            to: { x: compChange.after.position.x, y: compChange.after.position.y },
            dx,
            dy,
            dAngle
          };
        }
      }

      const beforeCompBox = mergeBoxes([
        ...beforeTargetAny.map(primitiveBounds),
        compChange?.before?.position ? boxFromPoint(compChange.before.position, 0.5) : null
      ]);
      const afterCompBox = mergeBoxes([
        ...afterTargetAny.map(primitiveBounds),
        compChange?.after?.position ? boxFromPoint(compChange.after.position, 0.5) : null
      ]);
      const searchBoxes = [
        expandBox(beforeCompBox, NEARBY_MARGIN_MM),
        expandBox(afterCompBox, NEARBY_MARGIN_MM)
      ].filter(Boolean);
      if (!searchBoxes.length && validPoint(anchor.position)) {
        searchBoxes.push(boxFromPoint(anchor.position, NEARBY_MARGIN_MM));
      }

      const inSearch = (p) => NEARBY_KINDS.has(p.kind) && searchBoxes.some((b) => primitiveIntersectsBox(p, b));
      beforeScoped = beforeAll.filter((p) => matchesTarget(p) || inSearch(p));
      afterScoped = afterAll.filter((p) => matchesTarget(p) || inSearch(p));

      const scopedResult = diffScopedPrimitives(beforeScoped, afterScoped);
      const changedUuids = new Set();
      for (const p of [...scopedResult.beforePrimitives, ...scopedResult.afterPrimitives]) {
        if (p.uuid) changedUuids.add(p.uuid);
        if (p.ownerUuid) changedUuids.add(p.ownerUuid);
      }

      scopedChanges = allChanges.filter((c) => {
        if (changeMatchesTarget(c, target)) return true;
        if ((c.before?.uuid && changedUuids.has(c.before.uuid)) || (c.after?.uuid && changedUuids.has(c.after.uuid))) return true;
        return searchBoxes.some((b) => pointInBox(c.before?.position, b) || pointInBox(c.after?.position, b));
      });

      return finalizeDelta({
        anchor,
        areaBox: null,
        scopedChanges,
        ...scopedResult,
        vector
      });
    }

    if (anchor.netName) {
      const netName = anchor.netName;
      const matchesNet = (p) =>
        p.netName === netName ||
        (["label", "global_label", "hierarchical_label"].includes(p.kind) && p.text === netName);
      beforeScoped = beforeAll.filter(matchesNet);
      afterScoped = afterAll.filter(matchesNet);

      const hasNamed = beforeScoped.length > 0 || afterScoped.length > 0;
      const fallbackBox = !hasNamed && validPoint(anchor.position) ? boxFromPoint(anchor.position, NEARBY_MARGIN_MM) : null;
      if (fallbackBox) {
        beforeScoped = beforeAll.filter((p) => primitiveIntersectsBox(p, fallbackBox));
        afterScoped = afterAll.filter((p) => primitiveIntersectsBox(p, fallbackBox));
      }

      const scopedResult = diffScopedPrimitives(beforeScoped, afterScoped);
      const changedUuids = new Set();
      for (const p of [...scopedResult.beforePrimitives, ...scopedResult.afterPrimitives]) {
        if (p.uuid) changedUuids.add(p.uuid);
      }
      scopedChanges = allChanges.filter((c) => {
        if (c.before?.properties?.Net === netName || c.after?.properties?.Net === netName || c.label === netName) return true;
        if ((c.before?.uuid && changedUuids.has(c.before.uuid)) || (c.after?.uuid && changedUuids.has(c.after.uuid))) return true;
        if (fallbackBox && (pointInBox(c.before?.position, fallbackBox) || pointInBox(c.after?.position, fallbackBox))) return true;
        return false;
      });

      return finalizeDelta({
        anchor,
        areaBox: null,
        scopedChanges,
        ...scopedResult,
        vector: null
      });
    }

    if (validPoint(anchor.position)) {
      const box = boxFromPoint(anchor.position, POINT_RADIUS_MM);
      beforeScoped = beforeAll.filter((p) => primitiveIntersectsBox(p, box));
      afterScoped = afterAll.filter((p) => primitiveIntersectsBox(p, box));
      const scopedResult = diffScopedPrimitives(beforeScoped, afterScoped);
      const changedUuids = new Set();
      for (const p of [...scopedResult.beforePrimitives, ...scopedResult.afterPrimitives]) {
        if (p.uuid) changedUuids.add(p.uuid);
        if (p.ownerUuid) changedUuids.add(p.ownerUuid);
      }
      scopedChanges = allChanges.filter((c) =>
        pointInBox(c.before?.position, box) ||
        pointInBox(c.after?.position, box) ||
        (c.before?.uuid && changedUuids.has(c.before.uuid)) ||
        (c.after?.uuid && changedUuids.has(c.after.uuid))
      );
      return finalizeDelta({
        anchor,
        areaBox: null,
        scopedChanges,
        ...scopedResult,
        vector: null
      });
    }

    return finalizeDelta({
      anchor,
      areaBox: null,
      scopedChanges: [],
      beforePrimitives: [],
      afterPrimitives: [],
      vector: null
    });
  }

  function finalizeDelta({ anchor, areaBox, scopedChanges, beforePrimitives, afterPrimitives, vector }) {
    const afterUuids = new Set();
    const afterReferences = new Set();
    const afterNetNames = new Set();
    const netCodeToName = new Map();
    for (const p of afterPrimitives) {
      if (p.uuid) afterUuids.add(p.uuid);
      if (p.ownerUuid) afterUuids.add(p.ownerUuid);
      if (p.reference) afterReferences.add(p.reference);
      if (p.netName) {
        afterNetNames.add(p.netName);
        if (p.netCode !== undefined) netCodeToName.set(String(p.netCode), p.netName);
      }
    }
    for (const c of scopedChanges) {
      if (c.status === "removed") continue;
      if (c.after?.uuid) afterUuids.add(c.after.uuid);
      if (c.after?.properties?.Reference) afterReferences.add(c.after.properties.Reference);
      const rawNet = c.after?.properties?.Net;
      if (rawNet) {
        const resolved = netCodeToName.get(String(rawNet)) || (!/^\d+$/.test(String(rawNet)) ? rawNet : null);
        if (resolved) afterNetNames.add(resolved);
      }
    }

    const focusBounds = computeFocusBounds(anchor, areaBox, beforePrimitives, afterPrimitives, vector);
    const summary = buildSummary(scopedChanges, beforePrimitives, afterPrimitives, vector);
    const unchanged = !beforePrimitives.length && !afterPrimitives.length && !scopedChanges.length;

    return {
      unchanged,
      anchorRef: anchor.ref || "",
      changes: scopedChanges,
      beforePrimitives,
      afterPrimitives,
      afterUuids: [...afterUuids],
      afterReferences: [...afterReferences],
      afterNetNames: [...afterNetNames],
      areaBox: areaBox || null,
      vector: vector || null,
      summary,
      focusBounds
    };
  }

  function mountDeltaController(options = {}) {
    const doc = options.document || root.document;
    const {
      host,
      overlay,
      getProjectPoint,
      onFocusBounds,
      on3DDelta,
      onRedraw,
      autoClearMs = 9000
    } = options;
    if (!doc) throw new Error("Delta controller requires a document.");

    const win = doc.defaultView || root;
    const setTimer = win.setTimeout || setTimeout;
    const cancelTimer = win.clearTimeout || clearTimeout;

    let activeDelta = null;
    let activeCurrentRef = null;
    let pinned = false;
    let remainingSeconds = 0;
    let tickTimer = null;
    let disposed = false;

    const banner = doc.createElement("div");
    banner.id = "commentDeltaBanner";
    banner.className = "comment-delta-banner";
    banner.setAttribute("role", "status");
    banner.hidden = true;

    const summaryEl = doc.createElement("span");
    summaryEl.className = "comment-delta-summary";

    const pinBtn = doc.createElement("button");
    pinBtn.type = "button";
    pinBtn.className = "comment-delta-pin";
    pinBtn.textContent = "Pin";
    pinBtn.setAttribute("aria-pressed", "false");

    const clearBtn = doc.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "comment-delta-clear";
    clearBtn.textContent = "× Clear";
    clearBtn.setAttribute("aria-label", "Clear change highlight");

    banner.append(summaryEl, pinBtn, clearBtn);
    if (host?.append) host.append(banner);

    function stopTimer() {
      if (tickTimer !== null) {
        cancelTimer(tickTimer);
        tickTimer = null;
      }
    }

    function updateBannerText() {
      if (!activeDelta) {
        summaryEl.textContent = "";
        return;
      }
      const fromText = shortRef(activeDelta.anchorRef);
      const toText = activeCurrentRef ? shortRef(activeCurrentRef) : "current";
      const suffix = pinned ? "Pinned" : `${Math.max(1, remainingSeconds)}s`;
      summaryEl.textContent = `Δ rev ${fromText} → ${toText} · ${activeDelta.summary || "Design delta"} (${suffix})`;
      pinBtn.setAttribute("aria-pressed", String(pinned));
    }

    function startCountdown() {
      stopTimer();
      if (disposed || !activeDelta || pinned || !(autoClearMs > 0)) return;
      remainingSeconds = Math.max(1, Math.ceil(autoClearMs / 1000));
      updateBannerText();
      const step = () => {
        tickTimer = null;
        if (disposed || !activeDelta || pinned) return;
        remainingSeconds -= 1;
        if (remainingSeconds <= 0) {
          clear();
          return;
        }
        updateBannerText();
        tickTimer = setTimer(step, 1000);
      };
      tickTimer = setTimer(step, 1000);
    }

    function clearOverlayGroup() {
      if (!overlay?.children) return;
      const existing = [...overlay.children].filter((node) => node.className === "comment-change-delta-group" || node.getAttribute?.("class") === "comment-change-delta-group");
      for (const node of existing) node.remove?.();
    }

    function svgEl(tag, attrs = {}) {
      const node = doc.createElementNS
        ? doc.createElementNS(SVG_NS, tag)
        : doc.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== undefined && v !== null) node.setAttribute(k, String(v));
      }
      return node;
    }

    function drawPrimitiveGroup(group, primitives, project, style) {
      const safeProj = (pt) => {
        const p = project(pt);
        return p && finite(p.x) && finite(p.y) && p.visible !== false ? p : null;
      };
      for (const prim of primitives) {
        if (!prim) continue;
        if (prim.type === "line" && Array.isArray(prim.points) && prim.points.length >= 2) {
          const a = safeProj(prim.points[0]), b = safeProj(prim.points[1]);
          if (a && b) {
            group.append(svgEl("line", {
              x1: round3(a.x), y1: round3(a.y), x2: round3(b.x), y2: round3(b.y),
              stroke: style.stroke, "stroke-width": style.strokeWidth,
              ...(style.dash ? { "stroke-dasharray": style.dash } : {}),
              "stroke-linecap": "round"
            }));
          }
        } else if (prim.type === "polyline" && Array.isArray(prim.points) && prim.points.length >= 2) {
          const pts = prim.points.map(safeProj);
          if (pts.every(Boolean)) {
            group.append(svgEl("polyline", {
              points: pts.map((p) => `${round3(p.x)},${round3(p.y)}`).join(" "),
              fill: "none",
              stroke: style.stroke, "stroke-width": style.strokeWidth,
              ...(style.dash ? { "stroke-dasharray": style.dash } : {}),
              "stroke-linejoin": "round", "stroke-linecap": "round"
            }));
          }
        } else if ((prim.type === "polygon" || prim.type === "pad") && Array.isArray(prim.points) && prim.points.length >= 3) {
          const pts = prim.points.map(safeProj);
          if (pts.every(Boolean)) {
            group.append(svgEl("polygon", {
              points: pts.map((p) => `${round3(p.x)},${round3(p.y)}`).join(" "),
              fill: style.fill,
              stroke: style.stroke, "stroke-width": style.strokeWidth,
              ...(style.dash ? { "stroke-dasharray": style.dash } : {}),
              "stroke-linejoin": "round"
            }));
          }
        } else if ((prim.type === "circle" || prim.type === "pad") && finite(prim.x) && finite(prim.y)) {
          const c = safeProj({ x: prim.x, y: prim.y });
          if (c) {
            const radiusMm = Math.max(0.05, finite(prim.r) ? prim.r : 0.25);
            const edge = safeProj({ x: prim.x + radiusMm, y: prim.y });
            const rPx = edge ? Math.max(2, Math.hypot(edge.x - c.x, edge.y - c.y)) : 4;
            group.append(svgEl("circle", {
              cx: round3(c.x), cy: round3(c.y), r: round3(rPx),
              fill: style.fill,
              stroke: style.stroke, "stroke-width": style.strokeWidth,
              ...(style.dash ? { "stroke-dasharray": style.dash } : {})
            }));
          }
        } else if (prim.type === "arc" && prim.start && prim.mid && prim.end) {
          const s = safeProj(prim.start), m = safeProj(prim.mid), e = safeProj(prim.end);
          if (s && m && e) {
            group.append(svgEl("polyline", {
              points: `${round3(s.x)},${round3(s.y)} ${round3(m.x)},${round3(m.y)} ${round3(e.x)},${round3(e.y)}`,
              fill: "none",
              stroke: style.stroke, "stroke-width": style.strokeWidth,
              ...(style.dash ? { "stroke-dasharray": style.dash } : {}),
              "stroke-linecap": "round"
            }));
          }
        } else if (prim.type === "text" && finite(prim.x) && finite(prim.y)) {
          const c = safeProj({ x: prim.x, y: prim.y });
          if (c) {
            group.append(svgEl("circle", {
              cx: round3(c.x), cy: round3(c.y), r: 3.5,
              fill: style.fill,
              stroke: style.stroke, "stroke-width": style.strokeWidth,
              ...(style.dash ? { "stroke-dasharray": style.dash } : {})
            }));
          }
        }
      }
    }

    function resolveProjector(explicit) {
      if (typeof explicit === "function") return explicit;
      if (typeof getProjectPoint !== "function") return null;
      if (getProjectPoint.length > 0) return getProjectPoint;
      const candidate = getProjectPoint();
      return typeof candidate === "function" ? candidate : null;
    }

    function renderOverlay(explicitProject) {
      clearOverlayGroup();
      const project = resolveProjector(explicitProject);
      if (disposed || !overlay || !activeDelta || typeof project !== "function") return null;

      const group = svgEl("g", { class: "comment-change-delta-group", "pointer-events": "none" });
      const safeProj = (pt) => {
        const p = project(pt);
        return p && finite(p.x) && finite(p.y) && p.visible !== false ? p : null;
      };

      if (activeDelta.areaBox) {
        const areaPts = Array.isArray(activeDelta.areaBox.points) && activeDelta.areaBox.points.length >= 3
          ? activeDelta.areaBox.points
          : [
            { x: activeDelta.areaBox.x, y: activeDelta.areaBox.y },
            { x: activeDelta.areaBox.x + activeDelta.areaBox.width, y: activeDelta.areaBox.y },
            { x: activeDelta.areaBox.x + activeDelta.areaBox.width, y: activeDelta.areaBox.y + activeDelta.areaBox.height },
            { x: activeDelta.areaBox.x, y: activeDelta.areaBox.y + activeDelta.areaBox.height }
          ];
        const projected = areaPts.map(safeProj);
        if (projected.every(Boolean)) {
          group.append(svgEl("polygon", {
            class: "comment-delta-area-box",
            points: projected.map((p) => `${round3(p.x)},${round3(p.y)}`).join(" "),
            fill: "rgba(56,189,248,0.06)",
            stroke: "#38bdf8",
            "stroke-width": "1.6",
            "stroke-dasharray": "6 4"
          }));
        }
      }

      drawPrimitiveGroup(group, activeDelta.beforePrimitives || [], project, {
        stroke: "#f87171",
        fill: "rgba(248,113,113,0.12)",
        dash: "4 3",
        strokeWidth: "1.8"
      });

      drawPrimitiveGroup(group, activeDelta.afterPrimitives || [], project, {
        stroke: "#34d399",
        fill: "rgba(52,211,153,0.22)",
        dash: "",
        strokeWidth: "2.2"
      });

      const vec = activeDelta.vector;
      if (vec && (Math.hypot(vec.dx || 0, vec.dy || 0) > 0.01 || Math.abs(vec.dAngle || 0) > 0.1)) {
        const fromPt = safeProj(vec.from);
        const toPt = safeProj(vec.to);
        if (fromPt && toPt) {
          const dist = Math.hypot(toPt.x - fromPt.x, toPt.y - fromPt.y);
          if (dist > 1) {
            group.append(svgEl("line", {
              class: "comment-delta-vector-line",
              x1: round3(fromPt.x), y1: round3(fromPt.y),
              x2: round3(toPt.x), y2: round3(toPt.y),
              stroke: "#fbbf24",
              "stroke-width": "2.2",
              "stroke-linecap": "round"
            }));
            const ux = (toPt.x - fromPt.x) / dist, uy = (toPt.y - fromPt.y) / dist;
            const headLen = 9, headW = 4.5;
            const bx = toPt.x - ux * headLen, by = toPt.y - uy * headLen;
            const p1 = { x: bx - uy * headW, y: by + ux * headW };
            const p2 = { x: bx + uy * headW, y: by - ux * headW };
            group.append(svgEl("polygon", {
              class: "comment-delta-vector-head",
              points: `${round3(toPt.x)},${round3(toPt.y)} ${round3(p1.x)},${round3(p1.y)} ${round3(p2.x)},${round3(p2.y)}`,
              fill: "#fbbf24"
            }));
          }
          const badgeParts = [];
          if (Math.hypot(vec.dx || 0, vec.dy || 0) > 0.01) {
            badgeParts.push(`${vec.dx >= 0 ? "+" : ""}${fmtNum(vec.dx)}, ${vec.dy >= 0 ? "+" : ""}${fmtNum(vec.dy)} mm`);
          }
          if (Math.abs(vec.dAngle || 0) >= 0.1) {
            badgeParts.push(`${vec.dAngle > 0 ? "+" : ""}${fmtNum(vec.dAngle)}°`);
          }
          const labelText = `Δ ${badgeParts.join(" · ")}`;
          const midX = (fromPt.x + toPt.x) / 2;
          const midY = (fromPt.y + toPt.y) / 2;
          const pillW = Math.max(58, Math.round(labelText.length * 6.8 + 16));
          const pillH = 22;
          const pillX = round3(midX + 10);
          const pillY = round3(midY - pillH - 8);
          const isLight = doc.body?.dataset?.uiTheme === "light" || doc.documentElement?.getAttribute?.("data-theme") === "light";
          group.append(svgEl("line", {
            class: "comment-delta-vector-leader",
            x1: round3(midX),
            y1: round3(midY),
            x2: pillX,
            y2: round3(Number(pillY) + pillH),
            stroke: isLight ? "#cfd5dc" : "#484f58",
            "stroke-width": "1.2",
            "stroke-dasharray": "2 2"
          }));
          group.append(svgEl("rect", {
            class: "comment-delta-vector-pill",
            x: pillX,
            y: pillY,
            width: pillW,
            height: pillH,
            rx: 6,
            ry: 6,
            fill: isLight ? "rgba(255, 255, 255, 0.95)" : "rgba(24, 26, 29, 0.92)",
            stroke: isLight ? "#cfd5dc" : "#484f58",
            "stroke-width": "1.25"
          }));
          const badge = svgEl("text", {
            class: "comment-delta-vector-label",
            x: round3(Number(pillX) + pillW / 2),
            y: round3(Number(pillY) + pillH / 2 + 4),
            "text-anchor": "middle",
            fill: isLight ? "#1b222c" : "#eaedf1",
            "font-family": "ui-monospace, SFMono-Regular, Consolas, monospace",
            "font-size": "11",
            "font-weight": "700"
          });
          badge.textContent = labelText;
          group.append(badge);
        }
      }

      overlay.append(group);
      return group;
    }

    function show(delta, opts = {}) {
      if (disposed || !delta || typeof delta !== "object") return false;
      stopTimer();
      activeDelta = delta;
      activeCurrentRef = opts?.currentRef || null;
      banner.hidden = false;
      if (pinned) {
        updateBannerText();
      } else if (autoClearMs > 0) {
        startCountdown();
      } else {
        remainingSeconds = 0;
        updateBannerText();
      }
      if (delta.focusBounds) onFocusBounds?.(delta.focusBounds);
      on3DDelta?.(delta);
      if (typeof onRedraw === "function") onRedraw();
      else renderOverlay();
      return true;
    }

    function clear() {
      if (disposed) return;
      const hadDelta = Boolean(activeDelta);
      stopTimer();
      activeDelta = null;
      activeCurrentRef = null;
      banner.hidden = true;
      updateBannerText();
      if (hadDelta) on3DDelta?.(null);
      if (typeof onRedraw === "function") onRedraw();
      else clearOverlayGroup();
    }

    pinBtn.onclick = (ev) => {
      ev?.stopPropagation?.();
      if (disposed || !activeDelta) return;
      pinned = !pinned;
      if (pinned) {
        stopTimer();
        updateBannerText();
      } else {
        startCountdown();
      }
    };

    clearBtn.onclick = (ev) => {
      ev?.stopPropagation?.();
      clear();
    };

    const onKeyDown = (ev) => {
      if (!disposed && activeDelta && ev?.key === "Escape") {
        clear();
      }
    };
    doc.addEventListener?.("keydown", onKeyDown);

    return {
      show,
      renderOverlay,
      clear,
      isActive: () => Boolean(activeDelta),
      getActive: () => activeDelta,
      dispose() {
        if (disposed) return;
        clear();
        disposed = true;
        doc.removeEventListener?.("keydown", onKeyDown);
        banner.remove?.();
      }
    };
  }

  const api = {
    canHighlightChange,
    computeScopedDelta,
    mountDeltaController
  };

  root.KiCadCommentChangeDelta = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis === "object" ? globalThis : this);
