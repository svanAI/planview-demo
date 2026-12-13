// Project tower scene: floor plates, flat footprints, the active floor's
// interiors, the six view modes and orientation-true light. Procedural only —
// no GLB downloads; nothing renders until the buyer opens 3D.

import * as THREE from 'three';
import { mmToMeters } from '@planview/spec';
import { buildFlatGroup } from './scene.js';
import { clamp } from './util.js';

const FOV = 38;
const DAY = {
  sunColor: 0xfff1d8,
  sunIntensity: 2.6,
  bearing: 140,
  radius: 34,
  height: 28,
  hemiSky: 0xe6eef7,
  hemiGround: 0xf2e5cf,
  hemiIntensity: 1.15,
  background: 0xf1eee7,
  exposure: 1.05,
};
const EVENING = {
  sunColor: 0xff9b55,
  sunIntensity: 3.0,
  bearing: 255,
  radius: 26,
  height: 8,
  hemiSky: 0xd3dcec,
  hemiGround: 0xf0d6b8,
  hemiIntensity: 0.8,
  background: 0xf6e4d1,
  exposure: 1.04,
};

const TYPE_COLORS = [0xdcd2c0, 0xe6dbc7, 0xd6cdbb, 0xe9ded0];

export function createProjectScene({ container, project, state, onFlatPick }) {
  const tower = project.tower;
  const floorH = mmToMeters(tower.floorHeightMm);
  const plateW = mmToMeters(tower.plate.widthMm);
  const plateD = mmToMeters(tower.plate.depthMm);
  const northDeg = project.focus?.northDeg ?? 0;
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, matchMedia('(pointer: coarse)').matches ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = DAY.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.touchAction = 'none';
  renderer.domElement.setAttribute('aria-label', '3D tour of the project. Drag to look around, pinch to zoom.');
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(DAY.background);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 500);

  const hemi = new THREE.HemisphereLight(DAY.hemiSky, DAY.hemiGround, DAY.hemiIntensity);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(DAY.sunColor, DAY.sunIntensity);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -40;
  sun.shadow.camera.right = 40;
  sun.shadow.camera.top = 40;
  sun.shadow.camera.bottom = -40;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 160;
  sun.shadow.normalBias = 0.04;
  scene.add(sun);

  const mat = (() => {
    const cache = new Map();
    return (color, extra = {}) => {
      const key = `${color}:${JSON.stringify(extra)}`;
      if (!cache.has(key)) cache.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.95, metalness: 0, ...extra }));
      return cache.get(key);
    };
  })();

  // Ground + context
  const ground = new THREE.Mesh(
    new THREE.BoxGeometry(plateW + 14, 0.2, plateD + 14),
    mat(0xe7e0d2, { roughness: 1 }),
  );
  ground.position.set(plateW / 2, -0.2, plateD / 2);
  ground.receiveShadow = true;
  scene.add(ground);

  const context = new THREE.Group();
  const contexts = [
    [1.6, 0.4, 9, 0xded6c6],
    [1.9, 0.7, 14, 0xdad2c2],
    [2.3, 0.2, 7, 0xe2d9c9],
    [1.2, 0.85, 11, 0xd8d0c0],
    [2.6, 0.55, 16, 0xdcd3c3],
    [1.4, 0.15, 8, 0xe0d8c8],
    [1.8, 0.95, 12, 0xd6cebe],
    [2.1, 0.35, 10, 0xe4dbcb],
  ];
  contexts.forEach(([angle, offset, height, color], index) => {
    const radius = Math.max(plateW, plateD) * (1.1 + offset * 0.3);
    const block = new THREE.Mesh(
      new THREE.BoxGeometry(4 + (index % 3) * 2, height, 4 + ((index + 1) % 3) * 2),
      mat(color, { roughness: 1 }),
    );
    block.position.set(
      plateW / 2 + Math.cos(angle * Math.PI) * radius,
      height / 2,
      plateD / 2 + Math.sin(angle * Math.PI) * radius,
    );
    block.castShadow = true;
    block.receiveShadow = true;
    context.add(block);
  });
  context.visible = false;
  scene.add(context);

  // Tower: slabs, core, columns, roof, flat footprints
  const towerGroup = new THREE.Group();
  scene.add(towerGroup);
  const floors = tower.floors;
  const totalH = floors * floorH;
  const footprintMeshes = [];
  const floorGroups = [];

  for (let f = 0; f < floors; f += 1) {
    const y = f * floorH;
    const floorGroup = new THREE.Group();
    floorGroup.userData.floor = f;
    floorGroup.position.y = 0;
    towerGroup.add(floorGroup);
    floorGroups.push(floorGroup);
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(plateW, 0.14, plateD),
      mat(0xece4d5, { roughness: 1 }),
    );
    slab.position.set(plateW / 2, y - 0.07, plateD / 2);
    slab.receiveShadow = true;
    floorGroup.add(slab);

    for (const flat of project.flats) {
      const layout = flat.layout;
      if (!layout) continue;
      const footprint = new THREE.Mesh(
        new THREE.BoxGeometry(mmToMeters(layout.width) - 0.08, 0.05, mmToMeters(layout.depth) - 0.08),
        mat(TYPE_COLORS[f % TYPE_COLORS.length], { roughness: 1 }),
      );
      footprint.position.set(
        mmToMeters(layout.x + layout.width / 2),
        y + 0.03,
        mmToMeters(layout.y + layout.depth / 2),
      );
      footprint.receiveShadow = true;
      footprint.userData.flatId = flat.id;
      footprint.userData.floor = f;
      footprintMeshes.push(footprint);
      floorGroup.add(footprint);

      // Simple perimeter walls so the Building/Explode views read as a tower,
      // not a stack of empty plates. Full interiors load only for the active
      // floor.
      const lx = mmToMeters(layout.x);
      const lz = mmToMeters(layout.y);
      const lw = mmToMeters(layout.width);
      const ld = mmToMeters(layout.depth);
      const wallH = floorH * 0.96;
      const t = 0.09;
      const sides = [
        [lx + lw / 2, y + wallH / 2, lz, lw, wallH, t],
        [lx + lw / 2, y + wallH / 2, lz + ld, lw, wallH, t],
        [lx, y + wallH / 2, lz + ld / 2, t, wallH, ld],
        [lx + lw, y + wallH / 2, lz + ld / 2, t, wallH, ld],
      ];
      for (const [wx, wy, wz, sx, sy, sz] of sides) {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat(0xf6f1e8, { roughness: 0.95 }));
        wall.position.set(wx, wy, wz);
        wall.castShadow = true;
        wall.receiveShadow = true;
        wall.userData.shell = true;
        floorGroup.add(wall);
      }
    }
  }
  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(plateW + 0.4, 0.2, plateD + 0.4),
    mat(0xe4dccb, { roughness: 1 }),
  );
  roof.position.set(plateW / 2, totalH + 0.1, plateD / 2);
  roof.castShadow = true;
  roof.visible = false; // cutaway: the reference shows floors, not a sealed roof
  towerGroup.add(roof);

  let coreMesh = null;
  if (tower.core && tower.core.width > 0 && tower.core.depth > 0) {
    const core = new THREE.Mesh(
      new THREE.BoxGeometry(mmToMeters(tower.core.width), totalH, mmToMeters(tower.core.depth)),
      mat(0xd8cfbe, { roughness: 1 }),
    );
    core.position.set(
      mmToMeters(tower.core.x + tower.core.width / 2),
      totalH / 2,
      mmToMeters(tower.core.y + tower.core.depth / 2),
    );
    core.castShadow = true;
    core.userData.shell = true;
    coreMesh = core;
    towerGroup.add(core);
  }
  const columns = [];
  for (const [cx, cz] of [[0, 0], [plateW, 0], [0, plateD], [plateW, plateD]]) {
    const column = new THREE.Mesh(new THREE.BoxGeometry(0.35, totalH, 0.35), mat(0xe8dfcf, { roughness: 1 }));
    column.position.set(cx, totalH / 2, cz);
    column.castShadow = true;
    column.userData.shell = true;
    columns.push(column);
    towerGroup.add(column);
  }

  // Active floor interiors
  const activeGroup = new THREE.Group();
  scene.add(activeGroup);
  let activeFloor = state.floor ?? 0;
  let activeFlatId = state.flatId ?? tower.flatsPerFloor[0];
  const highlight = new THREE.Mesh(
    new THREE.BoxGeometry(1, 0.06, 1),
    new THREE.MeshStandardMaterial({ color: 0xd9762a, transparent: true, opacity: 0.28, roughness: 1 }),
  );
  highlight.visible = false;
  scene.add(highlight);

  function rebuildActiveFloor(onlyFlatId = null) {
    for (const child of [...activeGroup.children]) {
      activeGroup.remove(child);
      child.traverse?.((node) => {
        node.geometry?.dispose?.();
      });
    }
    for (const flat of project.flats) {
      if (!tower.flatsPerFloor.includes(flat.id)) continue;
      if (onlyFlatId && flat.id !== onlyFlatId) continue;
      // Room payloads stream in per flat; until one arrives the floor shows
      // its footprint only (already part of the tower group).
      if (!Array.isArray(flat.rooms) || flat.rooms.length === 0) continue;
      const group = buildFlatGroup(flat, { ceilingMm: project.defaultCeilingHeightMm ?? 3000, furnishing: true });
      group.position.set(mmToMeters(flat.layout.x), 0, mmToMeters(flat.layout.y));
      activeGroup.add(group);
    }
    activeGroup.position.y = activeFloor * floorH;
    updateHighlight();
    requestRender();
  }

  function updateHighlight() {
    const flat = project.flats.find((item) => item.id === activeFlatId);
    if (!flat?.layout) {
      highlight.visible = false;
      return;
    }
    const l = flat.layout;
    highlight.scale.set(mmToMeters(l.width), 1, mmToMeters(l.depth));
    highlight.position.set(
      mmToMeters(l.x + l.width / 2),
      activeFloor * floorH + 0.09,
      mmToMeters(l.y + l.depth / 2),
    );
    highlight.visible = state.mode === 'flat' || state.mode === 'walk';
  }

  // Camera
  const towerCenter = new THREE.Vector3(plateW / 2, totalH / 2, plateD / 2);
  const cam = { target: towerCenter.clone(), az: -0.6, el: 0.85, dist: 40 };
  const tween = { active: false, start: 0, duration: 0, from: null, to: null };
  let walk = null;

  function applyCamera() {
    if (walk) {
      camera.position.copy(walk.position);
      camera.lookAt(walk.position.clone().add(walk.look));
      return;
    }
    camera.position.set(
      cam.target.x + Math.sin(cam.az) * Math.cos(cam.el) * cam.dist,
      cam.target.y + Math.sin(cam.el) * cam.dist,
      cam.target.z + Math.cos(cam.az) * Math.cos(cam.el) * cam.dist,
    );
    camera.lookAt(cam.target);
  }

  function fitDistance(spanX, spanZ, margin = 1.15) {
    const vFov = (FOV * Math.PI) / 180;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * (camera.aspect || 1));
    const horizontal = spanX / (2 * Math.tan(hFov / 2));
    const vertical = spanZ / (2 * Math.tan(vFov / 2));
    return Math.max(4, Math.max(horizontal, vertical) * margin);
  }

  function framing(spanX, spanZ, az, el, margin, extra) {
    const vFov = (FOV * Math.PI) / 180;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * (camera.aspect || 1));
    const width = Math.abs(Math.cos(az)) * spanX + Math.abs(Math.sin(az)) * spanZ;
    const depth = (Math.abs(Math.sin(az)) * spanX + Math.abs(Math.cos(az)) * spanZ) * Math.sin(el) + extra;
    return Math.max(4, Math.max(width / (2 * Math.tan(hFov / 2)), depth / (2 * Math.tan(vFov / 2))) * margin);
  }

  /**
   * Frame an axis-aligned box exactly: project its eight corners onto the
   * camera's right/up axes, then choose the distance that keeps every corner
   * inside the frustum. The old span approximation under-estimated tall,
   * rotated towers and clipped their base on a phone.
   */
  function fitBoxView(box, az, el, margin = 1.08) {
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const dir = new THREE.Vector3(
      Math.sin(az) * Math.cos(el),
      Math.sin(el),
      Math.cos(az) * Math.cos(el),
    );
    const forward = dir.clone().negate();
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0));
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    else right.normalize();
    const up = new THREE.Vector3().crossVectors(right, forward).normalize();
    const vFov = (FOV * Math.PI) / 180;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * (camera.aspect || 1));
    let maxX = 0;
    let maxY = 0;
    let maxZ = 0;
    for (const sx of [-0.5, 0.5]) {
      for (const sy of [-0.5, 0.5]) {
        for (const sz of [-0.5, 0.5]) {
          const corner = new THREE.Vector3(size.x * sx, size.y * sy, size.z * sz);
          maxX = Math.max(maxX, Math.abs(corner.dot(right)));
          maxY = Math.max(maxY, Math.abs(corner.dot(up)));
          maxZ = Math.max(maxZ, corner.dot(dir));
        }
      }
    }
    const dist = Math.max(maxX / Math.tan(hFov / 2), maxY / Math.tan(vFov / 2)) + maxZ;
    return { target: center, az, el, dist: Math.max(4, dist * margin) };
  }

  function buildingView() {
    return fitBoxView(
      new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(plateW, totalH, plateD)),
      -0.8,
      0.4,
      1.08,
    );
  }
  function floorView(floor) {
    const y = floor * floorH;
    return fitBoxView(
      new THREE.Box3(new THREE.Vector3(0, y, 0), new THREE.Vector3(plateW, y + floorH, plateD)),
      -0.45,
      1.2,
      1.06,
    );
  }
  function flatView(flat, floor) {
    const l = flat.layout;
    const y = floor * floorH;
    return fitBoxView(
      new THREE.Box3(
        new THREE.Vector3(mmToMeters(l.x), y, mmToMeters(l.y)),
        new THREE.Vector3(mmToMeters(l.x + l.width), y + floorH, mmToMeters(l.y + l.depth)),
      ),
      -0.5,
      1.0,
      1.1,
    );
  }
  function roomView(room, flat, floor) {
    const l = flat.layout;
    return fitBoxView(
      new THREE.Box3(
        new THREE.Vector3(mmToMeters(l.x + room.rect.x), floor * floorH, mmToMeters(l.y + room.rect.y)),
        new THREE.Vector3(
          mmToMeters(l.x + room.rect.x + room.rect.width),
          floor * floorH + 2.4,
          mmToMeters(l.y + room.rect.y + room.rect.height),
        ),
      ),
      -0.45,
      1.05,
      1.12,
    );
  }

  function flyTo(view, duration = 650) {
    if (reduceMotion) duration = 0;
    if (duration === 0) {
      cam.target.copy(view.target);
      cam.az = view.az;
      cam.el = view.el;
      cam.dist = view.dist;
      applyCamera();
      requestRender();
      return;
    }
    tween.from = { target: cam.target.clone(), az: cam.az, el: cam.el, dist: cam.dist };
    tween.to = { target: view.target.clone(), az: view.az, el: view.el, dist: view.dist };
    tween.start = performance.now();
    tween.duration = duration;
    tween.active = true;
  }

  // Sizing + loop
  let needsRender = true;
  let raf = 0;
  function requestRender() {
    needsRender = true;
  }
  function resize() {
    const width = container.clientWidth || 1;
    const height = container.clientHeight || 1;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    requestRender();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  function loop(now) {
    raf = requestAnimationFrame(loop);
    if (tween.active) {
      const t = Math.min(1, (now - tween.start) / tween.duration);
      const k = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      cam.target.lerpVectors(tween.from.target, tween.to.target, k);
      cam.az = tween.from.az + (tween.to.az - tween.from.az) * k;
      cam.el = tween.from.el + (tween.to.el - tween.from.el) * k;
      cam.dist = tween.from.dist + (tween.to.dist - tween.from.dist) * k;
      applyCamera();
      needsRender = true;
      if (t >= 1) tween.active = false;
    }
    if (!needsRender) return;
    needsRender = false;
    renderer.render(scene, camera);
  }
  raf = requestAnimationFrame(loop);
  applyCamera();

  // Sun
  const current = { ...DAY, sunColor: new THREE.Color(DAY.sunColor), hemiSky: new THREE.Color(DAY.hemiSky), hemiGround: new THREE.Color(DAY.hemiGround), background: new THREE.Color(DAY.background), sunPosition: new THREE.Vector3() };
  function sunPosition(preset) {
    const angle = ((preset.bearing - northDeg) * Math.PI) / 180;
    return new THREE.Vector3(Math.sin(angle) * preset.radius, preset.height, -Math.cos(angle) * preset.radius);
  }
  function applySun(preset) {
    current.sunPosition = sunPosition(preset);
    sun.position.copy(current.sunPosition);
    sun.color.set(preset.sunColor);
    sun.intensity = preset.sunIntensity;
    hemi.color.set(preset.hemiSky);
    hemi.groundColor.set(preset.hemiGround);
    hemi.intensity = preset.hemiIntensity;
    scene.background.set(preset.background);
    renderer.toneMappingExposure = preset.exposure;
    requestRender();
  }
  applySun(DAY);
  function setSun(value) {
    applySun(value === 'evening' ? EVENING : DAY);
  }

  // Pointer orbit
  const canvas = renderer.domElement;
  let drag = null;
  const pointers = new Map();
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  canvas.addEventListener('pointerdown', (event) => {
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    drag = { moved: 0, lastX: event.clientX, lastY: event.clientY, pinch: 0 };
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 2) {
      // Two fingers pinch to zoom, matching the hint and the canvas label.
      const [a, b] = [...pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (drag?.pinch) {
        cam.dist = clamp(cam.dist * (drag.pinch / Math.max(1, distance)), 3, 200);
        applyCamera();
        requestRender();
      }
      if (drag) drag.pinch = distance;
      return;
    }
    if (!drag) return;
    if (walk) {
      const dx = event.clientX - drag.lastX;
      const dy = event.clientY - drag.lastY;
      drag.lastX = event.clientX;
      drag.lastY = event.clientY;
      const yaw = (walk.yaw ?? 0) - dx * 0.005;
      const pitch = clamp((walk.pitch ?? 0) - dy * 0.004, -1.1, 1.1);
      walk.yaw = yaw;
      walk.pitch = pitch;
      walk.look.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
      drag.moved += Math.abs(dx) + Math.abs(dy);
      applyCamera();
      requestRender();
      return;
    }
    const dx = event.clientX - drag.lastX;
    const dy = event.clientY - drag.lastY;
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    cam.az -= dx * 0.006;
    cam.el = clamp(cam.el + dy * 0.005, 0.3, 1.35);
    applyCamera();
    requestRender();
  });
  function endPointer(event) {
    pointers.delete(event.pointerId);
    if (pointers.size === 0 && drag && !drag.pinch && drag.moved < 8) {
      const rect = canvas.getBoundingClientRect();
      ndc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects(footprintMeshes, false);
      if (hits.length) {
        const { flatId, floor } = hits[0].object.userData;
        onFlatPick?.(flatId, floor);
      }
    }
    if (pointers.size === 0) drag = null;
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    cam.dist = clamp(cam.dist * Math.exp(event.deltaY * 0.0011), 3, 200);
    applyCamera();
    requestRender();
  }, { passive: false });

  // Walk controls
  const keys = new Set();
  function onKeyDown(event) {
    if (state.mode !== 'walk') return;
    keys.add(event.key.toLowerCase());
  }
  function onKeyUp(event) {
    keys.delete(event.key.toLowerCase());
  }
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  const walkTick = setInterval(() => {
    if (state.mode !== 'walk' || !walk) return;
    const speed = 0.035;
    const forward = new THREE.Vector3(Math.sin(walk.yaw), 0, Math.cos(walk.yaw));
    // Screen-right for this heading (plan z is south): forward × up.
    const right = new THREE.Vector3(-forward.z, 0, forward.x);
    let moved = false;
    if (keys.has('w') || keys.has('arrowup')) { walk.position.addScaledVector(forward, speed); moved = true; }
    if (keys.has('s') || keys.has('arrowdown')) { walk.position.addScaledVector(forward, -speed); moved = true; }
    if (keys.has('a') || keys.has('arrowleft')) { walk.position.addScaledVector(right, -speed); moved = true; }
    if (keys.has('d') || keys.has('arrowright')) { walk.position.addScaledVector(right, speed); moved = true; }
    if (moved) {
      const flat = project.flats.find((item) => item.id === state.flatId);
      if (flat?.layout) {
        const l = flat.layout;
        walk.position.x = clamp(walk.position.x, mmToMeters(l.x + 400), mmToMeters(l.x + l.width - 400));
        walk.position.z = clamp(walk.position.z, mmToMeters(l.y + 400), mmToMeters(l.y + l.depth - 400));
      }
      applyCamera();
      requestRender();
    }
  }, 33);

  // Modes
  function setMode(mode) {
    walk = null;
    const flat = project.flats.find((item) => item.id === activeFlatId);
    const oneFloor = mode === 'one-floor' || mode === 'flat' || mode === 'walk';

    floorGroups.forEach((group, index) => {
      group.visible = mode === 'building' || mode === 'explode' || mode === 'nearby' || index === activeFloor;
      group.position.y = mode === 'explode' ? index * 1.1 : 0;
      group.traverse((node) => {
        if (node.userData?.shell) node.visible = !oneFloor;
      });
    });
    if (coreMesh) coreMesh.visible = !oneFloor && mode !== 'explode';
    for (const column of columns) column.visible = !oneFloor && mode !== 'explode';
    // Footprints are the tower's floor plates. When interiors are showing they
    // would sit just above the room floors and hide finishes and rugs; the
    // meshes stay raycastable for flat picking even while hidden.
    for (const footprint of footprintMeshes) footprint.visible = !oneFloor;
    activeGroup.visible = oneFloor;
    activeGroup.position.y = activeFloor * floorH;
    context.visible = mode === 'nearby';
    highlight.visible = mode === 'flat' || mode === 'walk';

    if (mode === 'walk' && flat) {
      const l = flat.layout;
      walk = {
        position: new THREE.Vector3(
          mmToMeters(l.x + l.width / 2),
          activeFloor * floorH + 1.6,
          mmToMeters(l.y + l.depth / 2),
        ),
        yaw: 0,
        pitch: 0,
        look: new THREE.Vector3(0, 0, 1),
      };
      applyCamera();
      requestRender();
      return;
    }
    if (mode === 'building') flyTo(buildingView());
    else if (mode === 'explode') {
      flyTo({
        target: new THREE.Vector3(plateW / 2, (floors * (floorH + 1.1)) / 2, plateD / 2),
        az: -1.25,
        el: 0.28,
        dist: framing(plateW, plateD, -1.25, 0.28, 1.2, floors * (floorH + 1.1)),
      });
    } else if (mode === 'nearby') {
      context.visible = true;
      flyTo({
        target: new THREE.Vector3(plateW / 2, totalH * 0.35, plateD / 2),
        az: -0.7,
        el: 0.65,
        dist: fitDistance(plateW * 1.9, plateD * 1.9, 1.5),
      });
    } else if (mode === 'flat' && flat) flyTo(flatView(flat, activeFloor));
    else flyTo(floorView(activeFloor));
    requestRender();
  }

  function showFloor(floor) {
    activeFloor = floor;
    activeGroup.position.y = floor * floorH;
    const oneFloor = state.mode === 'one-floor' || state.mode === 'flat' || state.mode === 'walk';
    floorGroups.forEach((group, index) => {
      if (oneFloor) group.visible = index === floor;
      group.traverse((node) => {
        if (node.userData?.shell) node.visible = !oneFloor;
      });
    });
    if (coreMesh) coreMesh.visible = !oneFloor && state.mode !== 'explode';
    for (const column of columns) column.visible = !oneFloor && state.mode !== 'explode';
    for (const footprint of footprintMeshes) footprint.visible = !oneFloor;
    rebuildActiveFloor();
    updateHighlight();
    if (state.mode !== 'walk') flyTo(floorView(floor));
  }

  // initial
  rebuildActiveFloor();
  applyCamera();
  window.__projectScene = { scene, camera, renderer, towerGroup, activeGroup };

  return {
    element: canvas,
    setMode,
    showFloor,
    /** Rebuild interiors after a flat payload has streamed in. */
    refresh() {
      rebuildActiveFloor();
      updateHighlight();
      requestRender();
    },
    /** First interior frame: build only the flat the buyer is looking at. */
    refreshActiveOnly(flatId = activeFlatId) {
      rebuildActiveFloor(flatId);
      updateHighlight();
      requestRender();
    },
    setFlat(flatId) {
      activeFlatId = flatId;
      const flat = project.flats.find((item) => item.id === flatId);
      if (flat) flyTo(flatView(flat, activeFloor));
      updateHighlight();
      requestRender();
    },
    setRoom(roomId) {
      const flat = project.flats.find((item) => item.id === activeFlatId);
      const room = flat?.rooms?.find((item) => item.id === roomId);
      if (room) flyTo(roomView(room, flat, activeFloor));
    },
    buildingView() {
      walk = null;
      applyCamera();
      flyTo(buildingView());
    },
    setSun,
    resize,
    requestRender,
    dispose() {
      cancelAnimationFrame(raf);
      clearInterval(walkTick);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      ro.disconnect();
      renderer.dispose();
      renderer.domElement.remove();
      scene.clear();
    },
    // exposed for the orchestrator
    get floor() { return activeFloor; },
    get flatId() { return activeFlatId; },
  };
}
