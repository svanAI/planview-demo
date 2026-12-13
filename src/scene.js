// The 3D buyer tour. Everything here is generated from the validated Spec:
// walls and openings, room floors, furniture placeholders, lighting and the
// two sun states (orientation-derived). No scene data lives outside the Spec.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mmToMeters, OPENING_DEFAULTS, wallSpanFor } from '@planview/spec';
import { FLOOR_COLOR_3D } from './room-kinds.js';
import { clamp } from './util.js';

const WALL_T = 0.1;
const RAIL_H = 1.1;
const FOV = 34;

// Geographic compass bearings for the two light states. The world position is
// derived from the Spec's verified north angle at run time, so west-facing
// rooms receive the evening light for any plan orientation (flag F4).
const DAY_BEARING = 140;
const EVENING_BEARING = 255;

const DAY = {
  sunColor: 0xfff1d8,
  sunIntensity: 2.7,
  bearing: DAY_BEARING,
  radius: 22,
  height: 17,
  hemiSky: 0xe6eef7,
  hemiGround: 0xf2e5cf,
  hemiIntensity: 1.2,
  background: 0xf1eee7,
  exposure: 1.05,
};

const EVENING = {
  sunColor: 0xff9b55,
  sunIntensity: 3.1,
  bearing: EVENING_BEARING,
  radius: 16,
  height: 5.5,
  hemiSky: 0xd3dcec,
  hemiGround: 0xf0d6b8,
  hemiIntensity: 0.82,
  background: 0xf6e4d1,
  exposure: 1.04,
};

const materialCache = new Map();
function material(color, extra = {}) {
  const key = `${color}:${JSON.stringify(extra)}`;
  if (!materialCache.has(key)) {
    materialCache.set(
      key,
      new THREE.MeshStandardMaterial({ color, roughness: 0.92, metalness: 0, ...extra }),
    );
  }
  return materialCache.get(key);
}

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t) => 1 - (1 - t) ** 3;

/**
 * @param {{
 *   container: HTMLElement,
 *   spec: any,
 *   nav: ReturnType<import('./navigation.js').createNavigation>,
 *   onSelectRoom?: (roomId: string) => void,
 * }} options
 */
export function createTour3D({ container, spec, nav, onSelectRoom }) {
  const ceilingMm = spec.defaultCeilingHeightMm ?? 2900;
  const northDeg = spec.orientation?.northDeg ?? 0;
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  // World direction for a geographic bearing, given the plan's verified north.
  function sunPositionFor(preset) {
    const angle = ((preset.bearing - northDeg) * Math.PI) / 180;
    return new THREE.Vector3(
      Math.sin(angle) * preset.radius,
      preset.height,
      -Math.cos(angle) * preset.radius,
    );
  }

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isCoarsePointer() ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = DAY.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.setAttribute('aria-label', '3D tour of the flat. Drag to look around, pinch to zoom.');
  renderer.domElement.style.touchAction = 'none';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(DAY.background);

  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200);

  const hemi = new THREE.HemisphereLight(DAY.hemiSky, DAY.hemiGround, DAY.hemiIntensity);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(DAY.sunColor, DAY.sunIntensity);
  sun.position.copy(sunPositionFor(DAY));
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -14;
  sun.shadow.camera.right = 14;
  sun.shadow.camera.top = 14;
  sun.shadow.camera.bottom = -14;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 70;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);


  // ---------- floor + plinth ----------
  const floorMeshes = [];
  const roomObjects = [];
  for (const room of nav.rooms) {
    const { x, y, width, height } = room.rect;
    const geometry = new THREE.BoxGeometry(mmToMeters(width), 0.05, mmToMeters(height));
    const mesh = new THREE.Mesh(
      geometry,
      material(FLOOR_COLOR_3D[room.kind] ?? 0xe6dcc9, { roughness: 1 }),
    );
    mesh.position.set(mmToMeters(x + width / 2), -0.025, mmToMeters(y + height / 2));
    mesh.receiveShadow = true;
    mesh.userData.roomId = room.id;
    scene.add(mesh);
    floorMeshes.push(mesh);
    roomObjects.push(room);
  }

  const bounds = nav.flatBounds;
  const plinth = new THREE.Mesh(
    new THREE.BoxGeometry(mmToMeters(bounds.width) + 0.7, 0.4, mmToMeters(bounds.height) + 0.7),
    material(0xddd3c2, { roughness: 1 }),
  );
  plinth.position.set(mmToMeters(bounds.x + bounds.width / 2), -0.26, mmToMeters(bounds.y + bounds.height / 2));
  plinth.receiveShadow = true;
  scene.add(plinth);

  // ---------- furniture (placeholder library, authored placement) ----------
  const furnitureGroup = new THREE.Group();
  for (const room of nav.rooms) furnishRoom(furnitureGroup, room, material);
  scene.add(furnitureGroup);

  // ---------- walls + openings ----------
  const walls = buildWalls(spec, ceilingMm);
  for (const mesh of walls.meshes) scene.add(mesh);
  const frames = buildWindowTrim(spec, ceilingMm);
  for (const mesh of frames) scene.add(mesh);

  // ---------- bed overlay for the quiz ----------
  const bedGroup = new THREE.Group();
  scene.add(bedGroup);

  // ---------- camera state ----------
  const cam = {
    target: new THREE.Vector3(mmToMeters(bounds.x + bounds.width / 2), 0.6, mmToMeters(bounds.y + bounds.height / 2)),
    az: -0.5,
    el: 1.0,
    dist: 24,
  };
  const cameraTween = { active: false, start: 0, duration: 0, from: null, to: null, ease: easeInOut };
  const sunTween = { active: false, start: 0, duration: 0, from: null, to: null };

  applyCamera();

  // ---------- render loop state (before first resize) ----------
  let needsRender = true;
  let rafId = 0;
  const afterRender = new Set();

  function requestRender() {
    needsRender = true;
  }

  // ---------- sizing ----------
  function resize() {
    const width = container.clientWidth || 1;
    const height = container.clientHeight || 1;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    requestRender();
  }
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);
  resize();

  // ---------- render loop (on demand) ----------
  function loop(now) {
    rafId = requestAnimationFrame(loop);
    if (cameraTween.active) {
      const t = Math.min(1, (now - cameraTween.start) / cameraTween.duration);
      const k = cameraTween.ease(t);
      cam.target.lerpVectors(cameraTween.from.target, cameraTween.to.target, k);
      cam.az = lerp(cameraTween.from.az, cameraTween.to.az, k);
      cam.el = lerp(cameraTween.from.el, cameraTween.to.el, k);
      cam.dist = lerp(cameraTween.from.dist, cameraTween.to.dist, k);
      applyCamera();
      needsRender = true;
      if (t >= 1) cameraTween.active = false;
    }
    if (sunTween.active) {
      const t = Math.min(1, (now - sunTween.start) / sunTween.duration);
      const k = easeInOut(t);
      lerpSun(sunTween.from, sunTween.to, k);
      needsRender = true;
      if (t >= 1) sunTween.active = false;
    }
    if (!needsRender) return;
    needsRender = false;
    renderer.render(scene, camera);
    for (const cb of afterRender) cb();
  }
  rafId = requestAnimationFrame(loop);

  function applyCamera() {
    const { target, az, el, dist } = cam;
    camera.position.set(
      target.x + Math.sin(az) * Math.cos(el) * dist,
      target.y + Math.sin(el) * dist,
      target.z + Math.cos(az) * Math.cos(el) * dist,
    );
    camera.lookAt(target);
  }

  function flyTo(next, duration) {
    if (reduceMotion) {
      cameraTween.active = false;
      cam.target.copy(next.target);
      cam.az = next.az;
      cam.el = next.el;
      cam.dist = next.dist;
      applyCamera();
      requestRender();
      return;
    }
    cameraTween.from = {
      target: cam.target.clone(),
      az: cam.az,
      el: cam.el,
      dist: cam.dist,
    };
    cameraTween.to = {
      target: next.target.clone(),
      az: next.az,
      el: next.el,
      dist: next.dist,
    };
    cameraTween.start = performance.now();
    cameraTween.duration = duration;
    cameraTween.ease = duration > 900 ? easeOut : easeInOut;
    cameraTween.active = true;
  }

  // Distance that fits a footprint of the given spans in the current viewport,
  // accounting for the camera's azimuth and elevation (portrait phones are the
  // hard case: the flat's long axis must be measured as it projects).
  function framing(spanXmm, spanZmm, { az, el, margin, extraHeight = 1.1 }) {
    const vFov = (FOV * Math.PI) / 180;
    const aspect = camera.aspect || 1;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
    const spanX = mmToMeters(spanXmm);
    const spanZ = mmToMeters(spanZmm);
    const width = Math.abs(Math.cos(az)) * spanX + Math.abs(Math.sin(az)) * spanZ;
    const depth =
      (Math.abs(Math.sin(az)) * spanX + Math.abs(Math.cos(az)) * spanZ) * Math.sin(el) + extraHeight;
    const horizontal = width / (2 * Math.tan(hFov / 2));
    const vertical = depth / (2 * Math.tan(vFov / 2));
    return Math.max(3.4, Math.max(horizontal, vertical) * margin);
  }

  function flatView() {
    const az = -0.38;
    const el = 1.04;
    return {
      target: new THREE.Vector3(mmToMeters(bounds.x + bounds.width / 2), 0.5, mmToMeters(bounds.y + bounds.height / 2)),
      az,
      el,
      dist: framing(bounds.width, bounds.height, { az, el, margin: 1.08, extraHeight: 2.6 }),
    };
  }

  function roomView(room) {
    const { x, y, width, height } = room.rect;
    const az = -0.38;
    const el = 1.02;
    return {
      target: new THREE.Vector3(mmToMeters(x + width / 2), 0.8, mmToMeters(y + height / 2)),
      az,
      el,
      dist: framing(width, height, { az, el, margin: 1.14, extraHeight: 2.8 }),
    };
  }

  // ---------- sun ----------
  const currentSun = {
    sunColor: new THREE.Color(DAY.sunColor),
    sunIntensity: DAY.sunIntensity,
    sunPosition: sunPositionFor(DAY),
    hemiSky: new THREE.Color(DAY.hemiSky),
    hemiGround: new THREE.Color(DAY.hemiGround),
    hemiIntensity: DAY.hemiIntensity,
    background: new THREE.Color(DAY.background),
    exposure: DAY.exposure,
  };

  function lerpSun(from, to, k) {
    currentSun.sunColor.lerpColors(from.sunColor, to.sunColor, k);
    currentSun.sunIntensity = lerp(from.sunIntensity, to.sunIntensity, k);
    currentSun.sunPosition.lerpVectors(from.sunPosition, to.sunPosition, k);
    currentSun.hemiSky.lerpColors(from.hemiSky, to.hemiSky, k);
    currentSun.hemiGround.lerpColors(from.hemiGround, to.hemiGround, k);
    currentSun.hemiIntensity = lerp(from.hemiIntensity, to.hemiIntensity, k);
    currentSun.background.lerpColors(from.background, to.background, k);
    currentSun.exposure = lerp(from.exposure, to.exposure, k);
    applySun();
  }

  function applySun() {
    sun.color.copy(currentSun.sunColor);
    sun.intensity = currentSun.sunIntensity;
    sun.position.copy(currentSun.sunPosition);
    hemi.color.copy(currentSun.hemiSky);
    hemi.groundColor.copy(currentSun.hemiGround);
    hemi.intensity = currentSun.hemiIntensity;
    scene.background.copy(currentSun.background);
    renderer.toneMappingExposure = currentSun.exposure;
  }

  function presetFor(state) {
    const source = state === 'evening' ? EVENING : DAY;
    return {
      sunColor: new THREE.Color(source.sunColor),
      sunIntensity: source.sunIntensity,
      sunPosition: sunPositionFor(source),
      hemiSky: new THREE.Color(source.hemiSky),
      hemiGround: new THREE.Color(source.hemiGround),
      hemiIntensity: source.hemiIntensity,
      background: new THREE.Color(source.background),
      exposure: source.exposure,
    };
  }

  function setSun(state, { animate = true } = {}) {
    const to = presetFor(state);
    if (reduceMotion) animate = false;
    if (!animate) {
      lerpSun(to, to, 1);
      requestRender();
      return;
    }
    sunTween.from = {
      sunColor: currentSun.sunColor.clone(),
      sunIntensity: currentSun.sunIntensity,
      sunPosition: currentSun.sunPosition.clone(),
      hemiSky: currentSun.hemiSky.clone(),
      hemiGround: currentSun.hemiGround.clone(),
      hemiIntensity: currentSun.hemiIntensity,
      background: currentSun.background.clone(),
      exposure: currentSun.exposure,
    };
    sunTween.to = to;
    sunTween.start = performance.now();
    sunTween.duration = 520;
    sunTween.active = true;
    requestRender();
  }

  // ---------- interaction: orbit / zoom ----------
  const pointers = new Map();
  let drag = null;

  renderer.domElement.addEventListener('pointerdown', (event) => {
    renderer.domElement.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) {
      drag = { x: event.clientX, y: event.clientY, lastX: event.clientX, lastY: event.clientY, moved: 0 };
    }
  });

  renderer.domElement.addEventListener('pointermove', (event) => {
    if (!pointers.has(event.pointerId)) return;
    const previous = pointers.get(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (drag && drag.pinch) {
        cam.dist = clamp(cam.dist * (drag.pinch / Math.max(1, distance)), 3, 60);
        applyCamera();
        requestRender();
      }
      if (drag) drag.pinch = distance;
      return;
    }

    if (!drag) return;
    const dx = event.clientX - drag.lastX;
    const dy = event.clientY - drag.lastY;
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    cam.az -= dx * 0.006;
    cam.el = clamp(cam.el + dy * 0.005, 0.32, 1.35);
    applyCamera();
    requestRender();
  });

  function endPointer(event) {
    pointers.delete(event.pointerId);
    if (pointers.size === 0) {
      if (drag && drag.moved < 8 && onSelectRoom) {
        const roomId = pickRoom(event.clientX, event.clientY);
        if (roomId) onSelectRoom(roomId);
      }
      drag = null;
    }
  }
  renderer.domElement.addEventListener('pointerup', endPointer);
  renderer.domElement.addEventListener('pointercancel', endPointer);

  renderer.domElement.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      cam.dist = clamp(cam.dist * Math.exp(event.deltaY * 0.0011), 3, 60);
      applyCamera();
      requestRender();
    },
    { passive: false },
  );

  // ---------- picking ----------
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  function pickRoom(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(floorMeshes, false);
    return hits.length ? hits[0].object.userData.roomId : null;
  }

  // ---------- public behaviours ----------
  function selectRoom(roomId, { animate = true } = {}) {
    const room = nav.byId.get(roomId);
    if (!room) return;
    if (!animate) {
      cameraTween.active = false;
      const view = roomView(room);
      cam.target = view.target;
      cam.az = view.az;
      cam.el = view.el;
      cam.dist = view.dist;
      applyCamera();
      requestRender();
      return;
    }
    flyTo(roomView(room), 600);
  }

  function showFlat({ animate = true, settle = false } = {}) {
    const view = flatView();
    if (!animate) {
      Object.assign(cam, { az: view.az, el: view.el, dist: view.dist });
      cam.target = view.target;
      applyCamera();
      requestRender();
      return;
    }
    if (reduceMotion) {
      Object.assign(cam, { az: view.az, el: view.el, dist: view.dist });
      cam.target = view.target;
      applyCamera();
      requestRender();
      return;
    }
    if (settle) {
      // One gentle camera settle on load: a touch further and higher, then in.
      cam.az = view.az - 0.12;
      cam.el = Math.min(1.3, view.el + 0.1);
      cam.dist = view.dist * 1.22;
      cam.target = view.target.clone();
      applyCamera();
      flyTo(view, 1400);
      requestRender();
    } else {
      flyTo(view, 700);
    }
  }

  function screenPosition(roomId) {
    const room = nav.byId.get(roomId);
    if (!room) return null;
    const point = new THREE.Vector3(mmToMeters(room.center.x), 1.1, mmToMeters(room.center.y));
    point.project(camera);
    if (point.z > 1 || point.z < -1) return null;
    const rect = renderer.domElement.getBoundingClientRect();
    return {
      x: (point.x * 0.5 + 0.5) * rect.width,
      y: (-point.y * 0.5 + 0.5) * rect.height,
      visible: point.x > -1.1 && point.x < 1.1 && point.y > -1.1 && point.y < 1.1,
    };
  }

  function showBed(roomId, bed, footprint) {
    clearBed();
    const room = nav.byId.get(roomId);
    if (!room || !footprint) return;
    const width = mmToMeters(footprint.width);
    const depth = mmToMeters(footprint.height);
    const cx = mmToMeters(footprint.x + footprint.width / 2);
    const cz = mmToMeters(footprint.y + footprint.height / 2);

    const base = new THREE.Mesh(
      new THREE.BoxGeometry(width, 0.32, depth),
      material(0x9d7b55, { roughness: 0.85 }),
    );
    base.position.set(cx, 0.16, cz);
    base.castShadow = true;
    base.receiveShadow = true;
    bedGroup.add(base);

    const mattress = new THREE.Mesh(
      new THREE.BoxGeometry(width * 0.94, 0.2, depth * 0.94),
      material(0xf4efe4, { roughness: 0.95 }),
    );
    mattress.position.set(cx, 0.42, cz);
    mattress.castShadow = true;
    bedGroup.add(mattress);

    const pillowWidth = width * 0.36;
    const pillowDepth = depth * 0.16;
    for (const offset of [-width * 0.22, width * 0.22]) {
      const pillow = new THREE.Mesh(
        new THREE.BoxGeometry(pillowWidth, 0.1, pillowDepth),
        material(0xfbf8f1, { roughness: 1 }),
      );
      pillow.position.set(cx + offset, 0.55, cz - depth * 0.34);
      pillow.castShadow = true;
      bedGroup.add(pillow);
    }
    requestRender();
  }

  function clearBed() {
    for (const child of [...bedGroup.children]) {
      bedGroup.remove(child);
      child.geometry?.dispose?.();
    }
    requestRender();
  }

  // ---------- optional KTX2 floor texture (K0 wires the asset) ----------
  const floorMaterials = [...new Set(floorMeshes.map((mesh) => mesh.material))];
  void tryFloorTexture(renderer, floorMaterials, requestRender);

  function dispose() {
    cancelAnimationFrame(rafId);
    resizeObserver.disconnect();
    renderer.dispose();
    renderer.domElement.remove();
    scene.clear();
  }

  return {
    element: renderer.domElement,
    selectRoom,
    showFlat,
    setSun,
    showBed,
    clearBed,
    screenPosition,
    resize,
    requestRender,
    onAfterRender(cb) {
      afterRender.add(cb);
      return () => afterRender.delete(cb);
    },
    dispose,
  };
}

// ---------------------------------------------------------------------------
// Walls and openings
// ---------------------------------------------------------------------------

function buildWalls(spec, defaultCeilingMm, useMat = material, textures = null) {
  const horizontal = new Map(); // fixed y (mm) → intervals
  const vertical = new Map();

  const push = (map, fixed, start, end, room) => {
    if (!map.has(fixed)) map.set(fixed, []);
    map.get(fixed).push({
      start,
      end,
      kinds: new Set([room.kind]),
      ceilings: new Set([room.ceilingHeightMm ?? defaultCeilingMm]),
    });
  };

  for (const room of spec.rooms) {
    const { x, y, width, height } = room.rect;
    push(horizontal, y, x, x + width, room);
    push(horizontal, y + height, x, x + width, room);
    push(vertical, x, y, y + height, room);
    push(vertical, x + width, y, y + height, room);
  }

  const mergeIntervals = (intervals) => {
    const sorted = [...intervals].sort((a, b) => a.start - b.start);
    const merged = [];
    for (const interval of sorted) {
      const last = merged[merged.length - 1];
      if (last && interval.start <= last.end) {
        last.end = Math.max(last.end, interval.end);
        for (const kind of interval.kinds) last.kinds.add(kind);
        for (const ceiling of interval.ceilings) last.ceilings.add(ceiling);
      } else {
        merged.push({
          start: interval.start,
          end: interval.end,
          kinds: new Set(interval.kinds),
          ceilings: new Set(interval.ceilings),
          openings: [],
        });
      }
    }
    return merged;
  };

  const hMerged = new Map();
  for (const [fixed, intervals] of horizontal) hMerged.set(fixed, mergeIntervals(intervals));
  const vMerged = new Map();
  for (const [fixed, intervals] of vertical) vMerged.set(fixed, mergeIntervals(intervals));

  const roomById = new Map(spec.rooms.map((room) => [room.id, room]));
  for (const opening of spec.openings ?? []) {
    const room = roomById.get(opening.roomId);
    if (!room) continue;
    const span = wallSpanFor(room, opening.side, opening.offsetMm, opening.widthMm);
    const defaults = OPENING_DEFAULTS[opening.type] ?? OPENING_DEFAULTS.window;
    const roomCeilingMm = room.ceilingHeightMm ?? defaultCeilingMm;
    const sillMm = opening.type === 'window' ? opening.sillMm ?? defaults.sillMm : 0;
    const topMm = Math.min(roomCeilingMm, sillMm + (opening.heightMm ?? defaults.heightMm));
    const record = {
      start: span.start,
      end: span.end,
      sill: mmToMeters(sillMm),
      top: mmToMeters(topMm),
      type: opening.type,
    };

    const map = span.horizontal ? hMerged : vMerged;
    const intervals = map.get(span.fixed);
    if (!intervals) continue;
    for (const interval of intervals) {
      if (span.end > interval.start && span.start < interval.end) interval.openings.push(record);
    }
  }

  const solid = [];
  const glass = [];

  const addWallSegments = (interval, fixed, isHorizontal) => {
    const height = [...interval.kinds].every((kind) => kind === 'balcony')
      ? RAIL_H
      : mmToMeters(Math.max(...interval.ceilings));
    const openings = [...interval.openings].sort((a, b) => a.start - b.start);
    let cursor = interval.start;

    const addPiece = (from, to, bottom, top) => {
      if (to - from < 1 || top - bottom < 0.02) return;
      const length = mmToMeters(to - from);
      const pieceHeight = top - bottom;
      const geometry = new THREE.BoxGeometry(
        isHorizontal ? length : WALL_T,
        pieceHeight,
        isHorizontal ? WALL_T : length,
      );
      const cx = isHorizontal ? mmToMeters((from + to) / 2) : mmToMeters(fixed);
      const cz = isHorizontal ? mmToMeters(fixed) : mmToMeters((from + to) / 2);
      geometry.translate(cx, bottom + pieceHeight / 2, cz);
      solid.push(geometry);
    };

    for (const opening of openings) {
      const from = Math.max(opening.start, interval.start);
      const to = Math.min(opening.end, interval.end);
      if (to <= from) continue;
      if (from > cursor) addPiece(cursor, from, 0, height);
      if (opening.sill > 0) addPiece(from, to, 0, opening.sill);
      if (opening.top < height) addPiece(from, to, opening.top, height);
      cursor = Math.max(cursor, to);

      if (opening.type !== 'door') {
        const plane = new THREE.PlaneGeometry(
          mmToMeters(to - from),
          Math.min(opening.top, height) - opening.sill,
        );
        if (isHorizontal) {
          plane.rotateY(0);
          plane.translate(
            mmToMeters((from + to) / 2),
            (opening.sill + Math.min(opening.top, height)) / 2,
            mmToMeters(fixed),
          );
        } else {
          plane.rotateY(Math.PI / 2);
          plane.translate(
            mmToMeters(fixed),
            (opening.sill + Math.min(opening.top, height)) / 2,
            mmToMeters((from + to) / 2),
          );
        }
        glass.push(plane);
      }
    }
    if (cursor < interval.end) addPiece(cursor, interval.end, 0, height);
  };

  for (const [fixed, intervals] of hMerged) {
    for (const interval of intervals) addWallSegments(interval, fixed, true);
  }
  for (const [fixed, intervals] of vMerged) {
    for (const interval of intervals) addWallSegments(interval, fixed, false);
  }

  const meshes = [];
  if (solid.length) {
    const merged = mergeGeometries(solid, false);
    const mesh = new THREE.Mesh(
      merged,
      useMat(0xf6f1e8, {
        roughness: 0.94,
        metalness: 0,
        ...(textures?.plaster ? { map: textures.plaster } : {}),
      }),
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    meshes.push(mesh);
    for (const geometry of solid) geometry.dispose();
  }
  if (glass.length) {
    const merged = mergeGeometries(glass, false);
    const mesh = new THREE.Mesh(
      merged,
      useMat(0xcfe2e6, {
        transparent: true,
        opacity: 0.28,
        roughness: 0.12,
        metalness: 0.15,
        envMapIntensity: 1.0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    mesh.renderOrder = 2;
    meshes.push(mesh);
    for (const geometry of glass) geometry.dispose();
  }

  return { meshes };
}

function buildWindowTrim(spec, defaultCeilingMm) {
  // Thin frames around window and balcony openings, so openings read as
  // windows rather than holes in a cutaway.
  const geoms = [];
  const roomById = new Map(spec.rooms.map((room) => [room.id, room]));
  const frameT = 0.05;
  const frameD = 0.14;

  for (const opening of spec.openings ?? []) {
    if (opening.type === 'door') continue;
    const room = roomById.get(opening.roomId);
    if (!room) continue;
    const span = wallSpanFor(room, opening.side, opening.offsetMm, opening.widthMm);
    const { horizontal: isHorizontal, fixed } = span;
    const start = mmToMeters(span.start);
    const length = mmToMeters(opening.widthMm);
    const defaults = OPENING_DEFAULTS[opening.type] ?? OPENING_DEFAULTS.window;
    const sill = mmToMeters(opening.type === 'window' ? opening.sillMm ?? defaults.sillMm : 0);
    const ceiling = mmToMeters(room.ceilingHeightMm ?? defaultCeilingMm);
    const top = Math.min(ceiling, sill + mmToMeters(opening.heightMm ?? defaults.heightMm));
    const center = start + length / 2;
    const midY = (sill + top) / 2;
    const heightSpan = top - sill;

    const addBox = (alongCenter, alongLen, yCenter, yLen) => {
      const g = new THREE.BoxGeometry(
        isHorizontal ? alongLen : frameD,
        yLen,
        isHorizontal ? frameD : alongLen,
      );
      if (isHorizontal) g.translate(alongCenter, yCenter, mmToMeters(fixed));
      else g.translate(mmToMeters(fixed), yCenter, alongCenter);
      geoms.push(g);
    };

    addBox(center, length, top - frameT / 2, frameT); // head
    addBox(center, length, sill + frameT / 2, frameT); // sill
    addBox(start + frameT / 2, frameT, midY, heightSpan); // left jamb
    addBox(start + length - frameT / 2, frameT, midY, heightSpan); // right jamb
  }

  if (!geoms.length) return [];
  const merged = mergeGeometries(geoms, false);
  const mesh = new THREE.Mesh(
    merged,
    new THREE.MeshStandardMaterial({ color: 0x6f6558, roughness: 0.7, metalness: 0.15 }),
  );
  mesh.castShadow = true;
  for (const geometry of geoms) geometry.dispose();
  return [mesh];
}

// ---------------------------------------------------------------------------
// Placeholder furnishing — parametric from room kind, so real Spec data swaps
// in without code changes (K4 refines the authored quality).
// ---------------------------------------------------------------------------

const FURNITURE = {
  linen: 0xd6c9b4,
  linenDark: 0xb7a892,
  wood: 0xa57c4e,
  woodDark: 0x7a5936,
  white: 0xf4efe6,
  counter: 0xc8c1b3,
  dark: 0x3e3932,
  teal: 0x7f9a92,
  terracotta: 0xb97a52,
  plant: 0x527a4f,
  metal: 0x8a8a82,
};

function openingSpansForSpec(spec) {
  const roomById = new Map((spec.rooms ?? []).map((room) => [room.id, room]));
  const spans = [];
  for (const opening of spec.openings ?? []) {
    const room = roomById.get(opening.roomId);
    if (!room) continue;
    spans.push(wallSpanFor(room, opening.side, opening.offsetMm ?? 0, opening.widthMm ?? 0));
  }
  return spans;
}

/**
 * Return a solid horizontal wall span `{ lx, width }` (meters, room-local) on
 * `north` or `south` that avoids every window/door opening along that wall plane
 * (from either side of a shared partition), or `null` when no clean run fits.
 */
function clearSlatPanelSpan(room, side, desiredWidthM, wallSpans, { minWidthM = 1.0, padM = 0.14 } = {}) {
  if (side !== 'north' && side !== 'south') return null;
  const fixedM = mmToMeters(side === 'north' ? room.rect.y : room.rect.y + room.rect.height);
  const wM = mmToMeters(room.rect.width);
  const minX = mmToMeters(room.rect.x) + 0.18;
  const maxX = mmToMeters(room.rect.x) + wM - 0.18;
  const centerX = mmToMeters(room.rect.x) + wM / 2;
  const half = desiredWidthM / 2;
  const wantA = Math.max(minX, centerX - half);
  const wantB = Math.min(maxX, centerX + half);
  if (wantB - wantA < minWidthM) return null;

  let segments = [[wantA, wantB]];
  for (const span of wallSpans) {
    if (!span.horizontal) continue;
    if (Math.abs(mmToMeters(span.fixed) - fixedM) > 0.22) continue;
    const oA = mmToMeters(span.start) - padM;
    const oB = mmToMeters(span.end) + padM;
    const next = [];
    for (const [a, b] of segments) {
      if (oB <= a || oA >= b) {
        next.push([a, b]);
      } else {
        if (oA - a >= minWidthM) next.push([a, oA]);
        if (b - oB >= minWidthM) next.push([oB, b]);
      }
    }
    segments = next;
    if (!segments.length) return null;
  }

  let best = null;
  let bestScore = -Infinity;
  for (const [a, b] of segments) {
    const segCenter = (a + b) / 2;
    const score = (b - a) - Math.abs(segCenter - centerX) * 0.6;
    if (score > bestScore) {
      bestScore = score;
      best = [a, b];
    }
  }
  if (!best) return null;
  return { lx: (best[0] + best[1]) / 2 - centerX, width: best[1] - best[0] };
}

function furnishRoom(furnitureGroup, room, useMat, { fixtureGroup = furnitureGroup, textures = null, lib = null, ceilingM = 2.85, lampMat = null, wallSpans = [] } = {}) {
  const { width, height } = room.rect;
  const w = mmToMeters(width);
  const d = mmToMeters(height);
  const cx = mmToMeters(room.rect.x + width / 2);
  const cz = mmToMeters(room.rect.y + height / 2);

  const addBox = (target, color, lx, ly, lz, sx, sy, sz, { cast = true, extra = {} } = {}) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), useMat(color, extra));
    mesh.position.set(cx + lx, ly, cz + lz);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    target.add(mesh);
    return mesh;
  };
  const addShadow = (target, lx, lz, sw, sd) => {
    if (!lib?.contactShadow) return;
    const decal = lib.contactShadow(sw, sd, 0.004);
    decal.position.x = cx + lx;
    decal.position.z = cz + lz;
    target.add(decal);
  };
  const box = (color, lx, ly, lz, sx, sy, sz, opts) => addBox(furnitureGroup, color, lx, ly, lz, sx, sy, sz, opts);
  const fixture = (color, lx, ly, lz, sx, sy, sz, opts) => addBox(fixtureGroup, color, lx, ly, lz, sx, sy, sz, opts);

  const inset = 0.18;

  // Architectural ceiling downlight puck (subtle warm emissive disc for dusk)
  if (lampMat && room.kind !== 'balcony') {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.02, 12), lampMat);
    disc.position.set(cx, Math.max(2.3, ceilingM - 0.18), cz);
    fixtureGroup.add(disc);
  }

  switch (room.kind) {
    case 'living': {
      // Permanent architectural fluted wood slat feature wall & TV backing (clear of openings)
      const tvPanelW = Math.min(2.2, w * 0.54);
      const tvSlat = clearSlatPanelSpan(room, 'south', tvPanelW, wallSpans, { minWidthM: 1.05 });
      const tvX = tvSlat ? tvSlat.lx : 0;
      const tvScreenW = tvSlat ? Math.min(1.42, tvSlat.width * 0.78) : Math.min(1.42, w * 0.42);
      if (textures?.slats && tvSlat) {
        fixture(0xffffff, tvX, 1.32, d / 2 - inset + 0.08, tvSlat.width, 2.55, 0.04, {
          cast: false,
          extra: { map: textures.slats, roughness: 0.78 },
        });
      }
      fixture(FURNITURE.dark, tvX, 1.24, d / 2 - inset - 0.02, tvScreenW, 0.76, 0.05);
      // Movable living furniture
      const rugW = Math.min(w - 0.5, 3.0);
      const rugD = Math.min(d - 0.6, 2.0);
      box(FURNITURE.linenDark, 0, 0.01, 0.1, rugW, 0.02, rugD, { cast: false });
      const sofaW = Math.min(2.5, Math.max(1.4, w - 1.6));
      const sofaZ = -d / 2 + inset + 0.42;
      addShadow(furnitureGroup, 0, sofaZ, sofaW + 0.2, 1.05);
      box(FURNITURE.linen, 0, 0.24, sofaZ, sofaW, 0.42, 0.85);
      box(FURNITURE.linenDark, 0, 0.52, sofaZ - 0.34, sofaW, 0.52, 0.16);
      box(FURNITURE.linenDark, -sofaW / 2 + 0.08, 0.42, sofaZ, 0.16, 0.32, 0.85);
      box(FURNITURE.linenDark, sofaW / 2 - 0.08, 0.42, sofaZ, 0.16, 0.32, 0.85);
      box(FURNITURE.terracotta, -sofaW * 0.22, 0.47, sofaZ - 0.18, 0.42, 0.14, 0.36);
      box(FURNITURE.teal, sofaW * 0.22, 0.47, sofaZ - 0.18, 0.42, 0.14, 0.36);
      const tblW = Math.min(1.25, w * 0.4);
      addShadow(furnitureGroup, 0, 0.34, tblW + 0.2, 0.82);
      box(FURNITURE.wood, 0, 0.36, 0.34, tblW, 0.06, 0.62, {
        extra: textures?.wood ? { map: textures.wood, roughness: 0.62 } : {},
      });
      box(FURNITURE.woodDark, 0, 0.18, 0.34, 0.08, 0.36, 0.5);
      const mediaW = Math.min(1.6, w * 0.5);
      addShadow(furnitureGroup, 0, d / 2 - inset - 0.22, mediaW + 0.15, 0.55);
      box(FURNITURE.woodDark, 0, 0.2, d / 2 - inset - 0.22, mediaW, 0.4, 0.4, {
        extra: textures?.wood ? { map: textures.wood, roughness: 0.7 } : {},
      });
      break;
    }
    case 'dining': {
      const tableW = Math.min(1.6, w - 0.9);
      const tableD = Math.min(0.95, d - 0.9);
      addShadow(furnitureGroup, 0, 0, tableW + 0.9, tableD + 0.9);
      box(FURNITURE.wood, 0, 0.72, 0, tableW, 0.06, tableD, {
        extra: textures?.wood ? { map: textures.wood, roughness: 0.58 } : {},
      });
      box(FURNITURE.woodDark, 0, 0.36, 0, 0.1, 0.7, tableD * 0.7);
      const chair = 0.42;
      for (const dx of [-tableW / 2 - 0.28, tableW / 2 + 0.28]) {
        for (const dz of [-tableD / 4, tableD / 4]) {
          box(FURNITURE.woodDark, dx, 0.22, dz, chair, 0.44, chair);
          box(FURNITURE.woodDark, dx, 0.5, dz + (dz < 0 ? -0.16 : 0.16), chair, 0.36, 0.08);
        }
      }
      for (const dz of [-tableD / 2 - 0.28, tableD / 2 + 0.28]) {
        box(FURNITURE.woodDark, 0, 0.22, dz, chair, 0.44, chair);
        box(FURNITURE.woodDark, 0, 0.5, dz + (dz < 0 ? -0.16 : 0.16), chair, 0.36, 0.08);
      }
      box(FURNITURE.woodDark, -w / 2 + inset + 0.22, 0.4, 0, 0.36, 0.8, Math.min(1.1, d * 0.5));
      break;
    }
    case 'kitchen': {
      // Built-in kitchen joinery remains visible when toggled Empty
      const run = Math.min(w - 0.3, 3.2);
      const woodExtra = textures?.wood ? { map: textures.wood, roughness: 0.72 } : {};
      fixture(FURNITURE.counter, 0, 0.45, -d / 2 + inset + 0.3, run, 0.9, 0.6, { extra: woodExtra });
      fixture(FURNITURE.white, 0, 0.92, -d / 2 + inset + 0.3, run, 0.04, 0.62, { extra: { roughness: 0.35 } });
      fixture(FURNITURE.counter, 0, 1.85, -d / 2 + inset + 0.18, run * 0.8, 0.7, 0.34, { extra: woodExtra });
      fixture(FURNITURE.woodDark, 0, 1.42, -d / 2 + inset + 0.16, run * 0.72, 0.12, 0.3);
      fixture(FURNITURE.dark, run * 0.28, 0.93, -d / 2 + inset + 0.3, 0.5, 0.02, 0.42);
      fixture(FURNITURE.metal, run * 0.28, 0.925, -d / 2 + inset + 0.3, 0.46, 0.012, 0.38, { extra: { metalness: 0.7, roughness: 0.25 } });
      fixture(FURNITURE.metal, -run * 0.26, 0.94, -d / 2 + inset + 0.3, 0.5, 0.02, 0.4, { extra: { metalness: 0.75, roughness: 0.22 } });
      addShadow(furnitureGroup, w / 2 - inset - 0.34, d / 2 - inset - 0.42, 0.78, 0.78);
      box(FURNITURE.counter, w / 2 - inset - 0.34, 0.9, d / 2 - inset - 0.42, 0.66, 1.8, 0.66, { extra: { roughness: 0.35, metalness: 0.25 } });
      break;
    }
    case 'bedroom': {
      const bedW = Math.min(1.66, w - 0.8);
      const bedL = Math.min(2.1, d - 0.7);
      const bedZ = -d / 2 + inset + 0.06;
      // Permanent fluted slat headboard feature panel on bedroom wall (omit if wall has window/door opening behind bed)
      const headSlat = clearSlatPanelSpan(room, 'north', Math.min(w - 0.4, bedW + 0.9), wallSpans, {
        minWidthM: Math.min(w - 0.4, bedW + 0.15),
      });
      if (textures?.slats && headSlat && Math.abs(headSlat.lx) <= 0.25) {
        fixture(0xffffff, headSlat.lx, 1.35, -d / 2 + 0.09, headSlat.width, 2.6, 0.035, {
          cast: false,
          extra: { map: textures.slats, roughness: 0.8 },
        });
      }
      const wardrobeW = Math.min(1.6, Math.max(0.8, w - bedW - 1.0));
      if (wardrobeW > 0.7) {
        fixture(FURNITURE.woodDark, w / 2 - inset - 0.32, 1.1, 0.1, 0.62, 2.2, wardrobeW, {
          extra: textures?.wood ? { map: textures.wood, roughness: 0.68 } : {},
        });
      }
      // Movable bed & nightstands
      addShadow(furnitureGroup, 0, bedZ + bedL / 2, bedW + 0.24, bedL + 0.24);
      box(FURNITURE.wood, 0, 0.3, bedZ + bedL / 2, bedW, 0.22, bedL, {
        extra: textures?.wood ? { map: textures.wood, roughness: 0.7 } : {},
      });
      box(0xf6f2e9, 0, 0.44, bedZ + bedL / 2, bedW * 0.94, 0.16, bedL * 0.94);
      box(FURNITURE.linen, 0, 0.5, bedZ + bedL * 0.7, bedW * 0.94, 0.08, bedL * 0.32);
      box(0xf7f3ea, -bedW * 0.24, 0.56, bedZ + 0.42, bedW * 0.4, 0.1, 0.5);
      box(0xf7f3ea, bedW * 0.24, 0.56, bedZ + 0.42, bedW * 0.4, 0.1, 0.5);
      box(FURNITURE.woodDark, 0, 0.68, bedZ - 0.02, bedW + 0.1, 0.86, 0.08);
      addShadow(furnitureGroup, -bedW / 2 - 0.24, bedZ + 0.28, 0.54, 0.54);
      addShadow(furnitureGroup, bedW / 2 + 0.24, bedZ + 0.28, 0.54, 0.54);
      box(FURNITURE.wood, -bedW / 2 - 0.24, 0.28, bedZ + 0.28, 0.42, 0.56, 0.42);
      box(FURNITURE.wood, bedW / 2 + 0.24, 0.28, bedZ + 0.28, 0.42, 0.56, 0.42);
      break;
    }
    case 'bath': {
      // Sanitaryware and glass partition are permanent fixtures
      fixture(FURNITURE.white, 0, 0.44, -d / 2 + inset + 0.28, Math.min(0.9, w * 0.6), 0.18, 0.5, { extra: { roughness: 0.22 } });
      fixture(FURNITURE.counter, 0, 0.7, -d / 2 + inset + 0.2, Math.min(0.8, w * 0.55), 0.12, 0.4);
      fixture(FURNITURE.white, 0, 0.22, d / 2 - inset - 0.36, 0.4, 0.44, 0.62, { extra: { roughness: 0.2 } });
      fixture(FURNITURE.metal, 0, 1.55, -d / 2 + inset + 0.02, Math.min(0.7, w * 0.5), 0.55, 0.04, { extra: { metalness: 0.75, roughness: 0.12 } });
      fixture(0x88a9ad, w / 2 - inset - 0.05, 1.0, 0, 0.03, 2.0, Math.min(1.1, d * 0.45), {
        cast: false,
        extra: { transparent: true, opacity: 0.34, roughness: 0.1, metalness: 0.15 },
      });
      fixture(FURNITURE.metal, w / 2 - inset - 0.1, 1.1, 0, 0.06, 0.06, Math.min(1.1, d * 0.45), { extra: { metalness: 0.65, roughness: 0.28 } });
      break;
    }
    case 'balcony': {
      addShadow(furnitureGroup, -w / 4, 0, 0.6, 0.6);
      addShadow(furnitureGroup, w / 4, 0, 0.6, 0.6);
      box(FURNITURE.terracotta, -w / 4, 0.22, 0, 0.46, 0.44, 0.46);
      box(FURNITURE.terracotta, w / 4, 0.22, 0, 0.46, 0.44, 0.46);
      box(FURNITURE.plant, 0, 0.28, d / 2 - inset - 0.2, 0.34, 0.56, 0.34);
      break;
    }
    default:
      break;
  }
}

async function tryFloorTexture(renderer, floorMaterials, requestRender) {
  // The demo's real KTX2 path (K0) places /assets/floor.ktx2. Until it exists,
  // the tour is untextured by design; a HEAD check keeps the console clean.
  try {
    const floorUrl = new URL('../assets/floor.ktx2', import.meta.url);
    const basisUrl = new URL('../vendor/basis/', import.meta.url);
    const head = await fetch(floorUrl, { method: 'HEAD' });
    if (!head.ok) return;
    const { KTX2Loader } = await import('three/addons/loaders/KTX2Loader.js');
    const loader = new KTX2Loader().setTranscoderPath(basisUrl.href).detectSupport(renderer);
    const texture = await loader.loadAsync(floorUrl.href);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(6, 6);
    for (const floorMaterial of floorMaterials) {
      floorMaterial.map = texture;
      floorMaterial.needsUpdate = true;
    }
    window.__planviewFloorTexture = 'ktx2';
    requestRender();
  } catch {
    // Untextured is a valid state; the KTX2 asset is an optimisation, not a
    // correctness requirement for the tour.
  }
}

const lerp = (a, b, t) => a + (b - a) * t;
const isCoarsePointer = () => window.matchMedia?.('(pointer: coarse)').matches ?? false;


/**
 * Build one Flat as a THREE.Group from its Flat Spec shape (rooms + openings).
 * Separates architectural finishes/fixtures from movable `furnitureGroup` so
 * buyers can toggle Furnished / Empty instantaneously without rebuilding geometry.
 * @param {{ rooms: any[], openings?: any[] }} flat
 * @param {{ ceilingMm?: number, furnishing?: boolean, lib?: any, lampMat?: any }} [options]
 */
export function buildFlatGroup(flat, { ceilingMm = 3000, furnishing = true, lib = null, lampMat = null } = {}) {
  const group = new THREE.Group();
  const useMat = lib ? lib.mat : material;
  const textures = lib?.textures ?? null;
  const tileMaterials = [];

  for (const room of flat.rooms) {
    const { x, y, width, height } = room.rect;
    const geometry = new THREE.BoxGeometry(mmToMeters(width), 0.05, mmToMeters(height));
    const isBedroom = room.kind === 'bedroom';
    const isBalcony = room.kind === 'balcony';
    const floorTex = isBedroom ? textures?.wood : isBalcony ? textures?.plaster : textures?.tile;
    const floorMat = useMat(FLOOR_COLOR_3D[room.kind] ?? 0xe6dcc9, {
      roughness: isBedroom ? 0.68 : 0.84,
      ...(floorTex ? { map: floorTex } : {}),
    });
    if (!isBedroom && !isBalcony && floorTex) tileMaterials.push(floorMat);
    const mesh = new THREE.Mesh(geometry, floorMat);
    mesh.position.set(mmToMeters(x + width / 2), -0.025, mmToMeters(y + height / 2));
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  const spec = { rooms: flat.rooms, openings: flat.openings ?? [] };
  const walls = buildWalls(spec, ceilingMm, useMat, textures);
  for (const mesh of walls.meshes) group.add(mesh);
  const frames = buildWindowTrim(spec, ceilingMm);
  for (const mesh of frames) group.add(mesh);

  const fixtures = new THREE.Group();
  const furniture = new THREE.Group();
  furniture.userData.movable = true;
  const ceilingM = mmToMeters(ceilingMm);
  const wallSpans = openingSpansForSpec(spec);
  for (const room of flat.rooms) {
    furnishRoom(furniture, room, useMat, { fixtureGroup: fixtures, textures, lib, ceilingM, lampMat, wallSpans });
  }
  furniture.visible = furnishing;
  group.add(fixtures);
  group.add(furniture);
  group.userData.furnitureGroup = furniture;
  group.userData.tileMaterials = tileMaterials;
  return group;
}
