/** Read-only bridge from the live board scene to saved copper coordinates. */
export function dcBoardLayerZ(byLayer, explode, layer) {
  const saved = byLayer.get(layer);
  return saved && Number.isFinite(saved.z) ? saved.z + explode.offset(layer) : NaN;
}

/** An opt-in result is flat in its saved copper layer's local plane. */
export function dcBoardLayerOverlay(surface, byLayer, explode, centerX, centerY) {
  const layer = surface?.layer, saved = byLayer.get(layer);
  if (!saved || !Number.isFinite(saved.z) || !Array.isArray(surface.points) || surface.points.some(point => !Array.isArray(point) || point[2] !== 0)) return null;
  return {
    transform: ([x, y]) => [x - centerX, centerY - y, saved.z],
    update: group => { group.position.z = explode.offset(layer); group.updateMatrixWorld(); },
    layer
  };
}

export function createDCCopperViewport(THREE, { canvas, getCamera, getCopperMeshes, getLayerZ, centerX, centerY, isActive }) {
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const visible = mesh => { for (let node = mesh; node; node = node.parent) if (!node.visible) return false; return true; };
  const rect = () => canvas.getBoundingClientRect();

  function pick(clientX, clientY) {
    if (!isActive() || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return [];
    const bounds = rect();
    if (!(bounds.width > 0 && bounds.height > 0) || clientX < bounds.left || clientX > bounds.right || clientY < bounds.top || clientY > bounds.bottom) return [];
    const candidates = getCopperMeshes().filter(({ mesh, layer }) => mesh?.isMesh && typeof layer === 'string' && visible(mesh));
    if (!candidates.length) return [];
    const layers = new Map(candidates.map(({ mesh, layer }) => [mesh, layer]));
    const camera = getCamera();
    camera.updateMatrixWorld();
    for (const { mesh } of candidates) mesh.updateWorldMatrix(true, false);
    pointer.set((clientX - bounds.left) / bounds.width * 2 - 1, 1 - (clientY - bounds.top) / bounds.height * 2);
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(candidates.map(({ mesh }) => mesh), false);
    const result = [];
    for (const hit of hits) {
      const record = hit.object.userData.records?.[hit.instanceId] || hit.object.userData.record;
      const layer = layers.get(hit.object);
      if (!record || !layer) continue;
      const item = { x: hit.point.x + centerX, y: centerY - hit.point.y, layer, record };
      if (typeof record.net === 'string') item.netName = record.net;
      if (Number.isSafeInteger(record.netId)) item.netId = record.netId;
      result.push(item);
      if (result.length === 16) break;
    }
    return result;
  }

  function project(position) {
    if (!isActive() || !position || ![position.x, position.y].every(Number.isFinite)) return null;
    const z = getLayerZ(position.layer), bounds = rect();
    if (!Number.isFinite(z) || !(bounds.width > 0 && bounds.height > 0)) return null;
    const camera = getCamera();
    camera.updateMatrixWorld();
    const world = new THREE.Vector3(position.x - centerX, centerY - position.y, z);
    const cameraPoint = world.clone().applyMatrix4(camera.matrixWorldInverse);
    if (camera.isPerspectiveCamera && cameraPoint.z >= 0) return null;
    const clip = world.project(camera);
    if (![clip.x, clip.y, clip.z].every(Number.isFinite) || Math.abs(clip.x) > 1 || Math.abs(clip.y) > 1 || Math.abs(clip.z) > 1) return null;
    return { x: (clip.x + 1) * bounds.width / 2, y: (1 - clip.y) * bounds.height / 2 };
  }

  return { canvas, pick, project };
}

/** Show only actual route transitions, leaving the quantitative colour scale intact. */
export function createRouteBarrels(THREE, scene, vias, layers, explode, world, visible) {
  const spans = [], seen = new Set();
  for (const via of vias) {
    const { at, fromLayer, toLayer } = via;
    if (!Number.isFinite(at?.[0]) || !Number.isFinite(at?.[1]) || fromLayer === toLayer ||
        !layers.has(fromLayer) || !layers.has(toLayer)) continue;
    const radius = (via.drillMm || via.sizeMm * 0.5) / 2;
    if (!Number.isFinite(radius) || radius <= 0) continue;
    // A stitched pair can list the same barrel in both directions.
    const key = [at[0], at[1], ...[fromLayer, toLayer].sort()].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    const [x, y] = world(at);
    spans.push({ x, y, radius, fromLayer, toLayer });
  }
  if (!spans.length) return null;

  // One translucent bore and two outlined mouths per via, batched across all layers.
  function batch(geometry, color, opacity, count, order) {
    const material = new THREE.MeshBasicMaterial({
      color, opacity, transparent: true, side: THREE.DoubleSide, depthWrite: false,
      depthTest: false, toneMapped: false
    });
    material.forceSinglePass = true;
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  }
  const bore = batch(new THREE.CylinderGeometry(1, 1, 1, 24, 1, true).rotateX(Math.PI / 2), 0x162639, .32, spans.length, 126);
  const edge = batch(new THREE.RingGeometry(.75, 1.22, 24), 0x0b1420, .85, spans.length * 2, 127);
  const rim = batch(new THREE.RingGeometry(.9, 1.08, 24), 0xf3fbff, .95, spans.length * 2, 128);
  const meshes = [bore, edge, rim];
  const matrix = new THREE.Matrix4();
  return {
    sync() {
      let i = 0;
      for (const { x, y, radius, fromLayer, toLayer } of spans) {
        if (!visible(fromLayer) || !visible(toLayer)) continue;
        const a = dcBoardLayerZ(layers, explode, fromLayer);
        const b = dcBoardLayerZ(layers, explode, toLayer);
        if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) continue;
        bore.setMatrixAt(i, matrix.makeScale(radius, radius, Math.abs(a-b)).setPosition(x, y, (a+b)/2));
        matrix.makeScale(radius, radius, 1);
        for (const ring of [edge, rim]) {
          ring.setMatrixAt(i*2, matrix.setPosition(x, y, a));
          ring.setMatrixAt(i*2+1, matrix.setPosition(x, y, b));
        }
        i++;
      }
      bore.count = i;
      edge.count = rim.count = i*2;
      for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      for (const mesh of meshes) {
        scene.remove(mesh);
        mesh.dispose();
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    }
  };
}
