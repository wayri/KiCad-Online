/* Interactive projection of the physical stackup saved in a KiCad board. */
((root) => {
  'use strict';

  const initialView = { azimuth: 0.59, elevation: 0.59 };
  const defaultGap = 52;
  const halfWidth = 2.25;
  const halfDepth = 1.5;
  const faces = [
    { points: [0, 3, 2, 1], normal: [0, 0, -1], shade: 0.72 },
    { points: [4, 5, 6, 7], normal: [0, 0, 1], shade: 1.10 },
    { points: [0, 1, 5, 4], normal: [0, -1, 0], shade: 0.87 },
    { points: [1, 2, 6, 5], normal: [1, 0, 0], shade: 0.71 },
    { points: [2, 3, 7, 6], normal: [0, 1, 0], shade: 0.87 },
    { points: [3, 0, 4, 7], normal: [-1, 0, 0], shade: 0.71 },
  ];

  function savedThickness(layer) {
    const value = layer.thicknessMm;
    return Number.isFinite(value) && value > 0 ? value : 0;
  }

  function layoutLayers(layers, spacing) {
    const thicknesses = layers.map(savedThickness);
    const largest = thicknesses.reduce((max, value) => Math.max(max, value), 0);
    const weights = thicknesses.map((value) => largest ? value / largest : 0);
    const sum = weights.reduce((total, value) => total + value, 0);
    const gap = layers.length > 1 ? spacing * 4.9 / (layers.length - 1) : 0;
    let top = ((sum ? 1.65 : 0) + gap * Math.max(0, layers.length - 1)) / 2;
    return weights.map((weight, index) => {
      const bottom = top - (sum ? 1.65 * weight / sum : 0);
      const slab = { index, top, bottom, surface: thicknesses[index] === 0 };
      top = bottom - gap;
      return slab;
    });
  }

  function plane(z) {
    return [
      [-halfWidth, -halfDepth, z], [halfWidth, -halfDepth, z],
      [halfWidth, halfDepth, z], [-halfWidth, halfDepth, z],
    ];
  }

  function dot(left, right) {
    return left[0] * right[0] + left[1] * right[1] + left[2] * right[2];
  }

  function projectLayers(slabs, view) {
    const cosAzimuth = Math.cos(view.azimuth);
    const sinAzimuth = Math.sin(view.azimuth);
    const cosElevation = Math.cos(view.elevation);
    const sinElevation = Math.sin(view.elevation);
    const right = [cosAzimuth, sinAzimuth, 0];
    const up = [-sinAzimuth * sinElevation, cosAzimuth * sinElevation, cosElevation];
    const camera = [sinAzimuth * cosElevation, -cosAzimuth * cosElevation, sinElevation];
    const projected = [];
    const ordered = sinElevation >= 0 ? slabs.slice().reverse() : slabs;
    for (const slab of ordered) {
      const vertices = [...plane(slab.bottom), ...plane(slab.top)];
      const visible = slab.surface
        ? [faces[sinElevation >= 0 ? 1 : 0]]
        : faces.filter((face) => dot(face.normal, camera) > 1e-8);
      for (const face of visible) {
        projected.push({
          index: slab.index,
          shade: face.shade,
          surface: slab.surface,
          points: face.points.map((index) => [dot(vertices[index], right), -dot(vertices[index], up)]),
        });
      }
    }
    return projected;
  }

  function containsPoint(points, x, y) {
    let positive = false;
    let negative = false;
    for (let index = 0; index < points.length; index++) {
      const [ax, ay] = points[index];
      const [bx, by] = points[(index + 1) % points.length];
      const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
      positive ||= cross > 0.01;
      negative ||= cross < -0.01;
      if (positive && negative) return false;
    }
    return positive || negative;
  }

  function displayColor(layer) {
    const color = [layer.displayColor, layer.color].find((value) => /^#[0-9a-f]{6}$/i.test(value));
    if (color) return color;
    const type = String(layer.type ?? '').toLowerCase().replace(/[^a-z]/g, '').replace(/^(top|bottom)/, '');
    switch (type) {
      case 'copper': return '#d99159';
      case 'soldermask': return '#328b78';
      case 'silkscreen': return '#bacad4';
      case 'solderpaste': return '#8196a4';
      case 'prepreg': return '#c9a66b';
      case 'core': return '#9a7850';
      default: return '#8a9dab';
    }
  }

  function shadeColor(hex, amount) {
    const channel = (offset) => Math.min(255, Math.round(parseInt(hex.slice(offset, offset + 2), 16) * amount));
    return `rgb(${channel(1)}, ${channel(3)}, ${channel(5)})`;
  }

  function layerAnchors(faces) {
    const bounds = new Map();
    for (const { index, points } of faces) {
      if (!bounds.has(index)) bounds.set(index, {});
      const edges = bounds.get(index);
      for (const [x, y] of points) {
        for (const side of ['left', 'right']) {
          const edge = edges[side];
          const distance = edge ? (x - edge.x) * (side === 'left' ? -1 : 1) : Infinity;
          if (distance > 1e-6) {
            edges[side] = { x, minY: y, maxY: y };
          } else if (Math.abs(distance) <= 1e-6) {
            edge.minY = Math.min(edge.minY, y);
            edge.maxY = Math.max(edge.maxY, y);
          }
        }
      }
    }
    const anchors = new Map();
    for (const [index, { left, right }] of bounds) {
      anchors.set(index, {
        left: [left.x, (left.minY + left.maxY) / 2],
        right: [right.x, (right.minY + right.maxY) / 2],
      });
    }
    return anchors;
  }

  function mount(host, { layers, onSelect, onProjection }) {
    const doc = host.ownerDocument;
    const win = doc.defaultView;
    const controller = new win.AbortController();
    const signal = controller.signal;
    const shell = doc.createElement('div');
    shell.className = 'analytics-stackup';
    shell.innerHTML = `
      <div class="analytics-stackup-controls">
        <label>Layer spacing <input type="range" min="0" max="100" value="${defaultGap}" aria-valuetext="${defaultGap}%"></label>
        <button type="button">Reset view</button>
      </div>
      <div class="analytics-stackup-stage">
        <canvas tabindex="0" aria-label="3D stackup. Arrow keys rotate the view. Page Up and Page Down select layers. Home resets the view."></canvas>
      </div>
      <div class="analytics-stackup-caption">
        <span>Drag to rotate · Illustrative footprint and exaggerated vertical scale</span>
        <span role="status" class="analytics-stackup-selection" hidden></span>
      </div>
      <p class="analytics-stackup-surface-note" ${layers.some((layer) => !savedThickness(layer)) ? '' : 'hidden'}>Layers without a positive saved thickness are shown as surfaces.</p>`;
    const canvas = shell.querySelector('canvas');
    const stage = shell.querySelector('.analytics-stackup-stage');
    const context = canvas.getContext('2d');
    if (!context) {
      shell.textContent = 'The 3D stackup viewer is unavailable in this browser.';
      host.append(shell);
      return { select() {}, dispose() { shell.remove(); } };
    }
    host.append(shell);

    const spacingInput = shell.querySelector('input');
    const selectionStatus = shell.querySelector('[role="status"]');
    const colors = layers.map(displayColor);
    let view = { ...initialView };
    let selected = -1;
    let frame = 0;
    let drawnFaces = [];
    let gesture = null;

    function draw() {
      frame = 0;
      const { width, height } = canvas.getBoundingClientRect();
      if (width <= 26 || height <= 27) {
        onProjection?.(canvas, new Map());
        return;
      }
      const pixelRatio = Math.min(win.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      context.lineJoin = 'round';

      const style = win.getComputedStyle(shell);
      const outline = style.getPropertyValue('--stackup-outline').trim() || '#162324';
      const accent = style.getPropertyValue('--accent').trim() || '#007c7b';
      const highlight = style.getPropertyValue('--stackup-highlight').trim() || '#fff';
      const slabs = layoutLayers(layers, Number(spacingInput.value) / 100);
      // Fit the maximum orbit width, with extra height reserved for the current spacing.
      const span = slabs.length ? slabs[0].top - slabs.at(-1).bottom : 0;
      const horizontalSpan = 2 * Math.hypot(halfWidth, halfDepth);
      const verticalSpan = horizontalSpan * Math.abs(Math.sin(view.elevation))
        + span * Math.cos(view.elevation);
      const scale = Math.min((width - 26) / horizontalSpan, (height - 27) / Math.max(verticalSpan, 0.2));
      drawnFaces = projectLayers(slabs, view).map((face) => ({
        ...face,
        points: face.points.map(([x, y]) => [width / 2 + x * scale, height / 2 + y * scale]),
      }));

      for (const face of drawnFaces) {
        const active = face.index === selected;
        const [start, ...rest] = face.points;
        context.beginPath();
        context.moveTo(...start);
        for (const point of rest) context.lineTo(...point);
        context.closePath();
        context.fillStyle = shadeColor(colors[face.index], face.shade);
        context.fill();
        context.strokeStyle = active ? accent : outline;
        context.lineWidth = active ? 3 : 0.95;
        context.setLineDash(face.surface && !active ? [4, 2] : []);
        context.stroke();
        if (active) {
          context.strokeStyle = highlight;
          context.lineWidth = 1;
          context.stroke();
        }
      }
      onProjection?.(canvas, layerAnchors(drawnFaces));
    }

    function requestDraw() {
      if (!frame) frame = win.requestAnimationFrame(draw);
    }

    function select(index) {
      selected = Number.isInteger(index) && index >= 0 && index < layers.length ? index : -1;
      selectionStatus.hidden = selected < 0;
      selectionStatus.textContent = selected < 0 ? '' : layers[selected].name || `Layer ${selected + 1}`;
      requestDraw();
    }

    function choose(index) {
      if (index === selected) return;
      select(index);
      onSelect?.(index);
    }

    function rotate(dx, dy) {
      // Follow screen-space input at the front of the stack.
      view.azimuth = (view.azimuth - dx) % (2 * Math.PI);
      view.elevation = Math.max(-1.46, Math.min(1.46, view.elevation + dy));
      requestDraw();
    }

    function resetView() {
      view = { ...initialView };
      requestDraw();
    }

    spacingInput.addEventListener('input', () => {
      spacingInput.setAttribute('aria-valuetext', `${spacingInput.value}%`);
      requestDraw();
    }, { signal });
    shell.querySelector('button').addEventListener('click', resetView, { signal });
    canvas.addEventListener('keydown', (event) => {
      switch (event.key) {
        case 'ArrowLeft': rotate(-0.12, 0); break;
        case 'ArrowRight': rotate(0.12, 0); break;
        case 'ArrowUp': rotate(0, -0.12); break;
        case 'ArrowDown': rotate(0, 0.12); break;
        case 'PageUp': if (layers.length) choose(selected < 0 ? layers.length - 1 : Math.max(0, selected - 1)); break;
        case 'PageDown': if (layers.length) choose(Math.min(layers.length - 1, selected + 1)); break;
        case 'Home': resetView(); break;
        default: return;
      }
      event.preventDefault();
    }, { signal });

    canvas.addEventListener('pointerdown', (event) => {
      if (gesture || event.button !== 0) return;
      gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, dragged: false };
      canvas.setPointerCapture(event.pointerId);
    }, { signal });
    canvas.addEventListener('pointermove', (event) => {
      if (gesture?.id !== event.pointerId) return;
      const dx = event.clientX - gesture.x;
      const dy = event.clientY - gesture.y;
      if (!gesture.dragged && Math.hypot(dx, dy) < 4) return;
      Object.assign(gesture, { x: event.clientX, y: event.clientY, dragged: true });
      stage.classList.add('is-orbiting');
      rotate(dx * 0.008, dy * 0.008);
    }, { signal });
    function endGesture(event) {
      if (gesture?.id !== event.pointerId) return;
      const { dragged } = gesture;
      gesture = null;
      stage.classList.remove('is-orbiting');
      if (event.type !== 'pointerup' || dragged) return;
      const rect = canvas.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const hit = drawnFaces.findLast((face) => containsPoint(face.points, x, y));
      if (hit) choose(hit.index);
    }
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(type, endGesture, { signal });
    }

    const resizeObserver = new win.ResizeObserver(requestDraw);
    resizeObserver.observe(stage);
    const themeObserver = new win.MutationObserver(requestDraw);
    for (const target of [doc.documentElement, doc.body]) {
      themeObserver.observe(target, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
    }
    win.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', requestDraw, { signal });
    requestDraw();
    return {
      select,
      dispose() {
        controller.abort();
        resizeObserver.disconnect();
        themeObserver.disconnect();
        if (frame) win.cancelAnimationFrame(frame);
        shell.remove();
      },
    };
  }

  const api = { mount, layoutLayers, projectLayers, containsPoint };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.KiCadAnalyticsStackup = api;
})(globalThis);
