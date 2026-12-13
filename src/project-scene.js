// Project tower scene: floor plates, flat footprints, the active floor's
// interiors, the six view modes and orientation-true light. Procedural only —
// no GLB downloads; nothing renders until the buyer opens 3D.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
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

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, matchMedia('(pointer: coarse)').matches ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = DAY.exposure;
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // Static scene: the sun and tower do not move per frame, so redraw the
  // shadow map only when light or visibility changes.
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.domElement.style.touchAction = 'none';
  renderer.domElement.setAttribute('aria-label', '3D tour of the project. Drag to look around, pinch to zoom.');
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = null;
  const siteFog = new THREE.Fog(0xe9e2d4, 140, 700);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 500);

  const hemi = new THREE.HemisphereLight(DAY.hemiSky, DAY.hemiGround, DAY.hemiIntensity);
  scene.add(hemi);
  const interiorFill = new THREE.AmbientLight(0xffefd8, 0);
  scene.add(interiorFill);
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

  // Site: a small plinth under the tower for interior modes, and the street
  // context (road, footpath, trees, neighbours, cars) for Building/Nearby.
  const plinth = new THREE.Mesh(
    new THREE.BoxGeometry(plateW + 8, 0.2, plateD + 8),
    mat(0xe7e0d2, { roughness: 1 }),
  );
  plinth.position.set(plateW / 2, -0.2, plateD / 2);
  plinth.receiveShadow = true;
  scene.add(plinth);

  const siteGroup = new THREE.Group();
  const siteGround = new THREE.Mesh(
    new THREE.BoxGeometry(plateW + 60, 0.2, plateD + 70),
    mat(0xe2dacb, { roughness: 1 }),
  );
  siteGround.position.set(plateW / 2, -0.24, plateD / 2 + 12);
  siteGround.receiveShadow = true;
  siteGroup.add(siteGround);

  const road = new THREE.Mesh(new THREE.BoxGeometry(plateW + 60, 0.03, 9), mat(0x6c6963, { roughness: 1 }));
  road.position.set(plateW / 2, -0.07, plateD + 16);
  road.receiveShadow = true;
  siteGroup.add(road);
  for (let i = 0; i < 9; i += 1) {
    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.02, 0.12), mat(0xe9e2d4, { roughness: 1 }));
    dash.position.set(plateW / 2 - (plateW + 40) / 2 + 3 + i * 5.5, -0.045, plateD + 16);
    siteGroup.add(dash);
  }
  const footpath = new THREE.Mesh(new THREE.BoxGeometry(plateW + 60, 0.12, 3.2), mat(0xd7ccba, { roughness: 1 }));
  footpath.position.set(plateW / 2, -0.04, plateD + 9);
  footpath.receiveShadow = true;
  siteGroup.add(footpath);

  const tree = (x, z, scale = 1) => {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * scale, 0.18 * scale, 2.2 * scale, 6), mat(0x7a5a3a));
    trunk.position.set(x, 1.1 * scale, z);
    trunk.castShadow = true;
    siteGroup.add(trunk);
    const leaf = mat(0x4f7a3c, { roughness: 1 });
    for (const [dx, dy, dz, r] of [[0, 2.7, 0, 1.25], [-0.55, 2.2, 0.2, 0.85], [0.55, 2.3, -0.2, 0.9]]) {
      const canopy = new THREE.Mesh(new THREE.IcosahedronGeometry(r * scale, 0), leaf);
      canopy.position.set(x + dx * scale, dy * scale, z + dz * scale);
      canopy.castShadow = true;
      siteGroup.add(canopy);
    }
  };
  const treeSpots = [0.08, 0.32, 0.62, 0.88];
  treeSpots.forEach((fraction) => tree(plateW * fraction, plateD + 5.6));

  const neighbour = (x, z, w, h, d, color) => {
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, { roughness: 1 }));
    body.position.set(x, h / 2, z);
    body.castShadow = true;
    body.receiveShadow = true;
    siteGroup.add(body);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.3, d + 0.3), mat(0xcfc4b2, { roughness: 1 }));
    roof.position.set(x, h + 0.15, z);
    siteGroup.add(roof);
    for (let row = 0; row < Math.floor(h / 3); row += 1) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.78, 1.05, 0.05), mat(0x5c6568, { roughness: 0.5 }));
      strip.position.set(x, 1.9 + row * 3, z - d / 2 - 0.03);
      siteGroup.add(strip);
    }
  };
  neighbour(plateW * 0.12, plateD + 32, 13, 11, 10, 0xd7ccba);
  neighbour(plateW * 0.52, plateD + 34, 16, 16, 11, 0xcfc5b4);
  neighbour(plateW * 0.88, plateD + 31, 11, 8, 9, 0xdcd2c1);

  const car = (x, z, color, scale = 1) => {
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.8 * scale, 0.55 * scale, 4.1 * scale), mat(color, { roughness: 0.5, metalness: 0.2 }));
    body.position.set(x, 0.42 * scale, z);
    body.castShadow = true;
    siteGroup.add(body);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.55 * scale, 0.5 * scale, 2.1 * scale), mat(0x33454a, { roughness: 0.2, metalness: 0.3 }));
    cabin.position.set(x, 0.9 * scale, z - 0.2 * scale);
    siteGroup.add(cabin);
  };
  car(plateW * 0.28, plateD + 17.5, 0xdfe3e2);
  car(plateW * 0.72, plateD + 14.5, 0x9c3c34);
  const auto = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.25, 2.3), mat(0xe0b23a, { roughness: 0.6 }));
  auto.position.set(plateW * 0.55, 0.75, plateD + 18);
  auto.castShadow = true;
  siteGroup.add(auto);

  siteGroup.visible = false;
  scene.add(siteGroup);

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
  // Scale the fog to the tower so a 30-floor camera is not inside the fog wall.
  siteFog.near = Math.max(140, totalH * 2.8);
  siteFog.far = Math.max(700, totalH * 9);
  // Tall towers need a larger shadow frustum or the lower floors lose shadows.
  const shadowSpan = Math.max(plateW, plateD, totalH) * 0.9;
  sun.shadow.camera.left = -shadowSpan;
  sun.shadow.camera.right = shadowSpan;
  sun.shadow.camera.top = shadowSpan;
  sun.shadow.camera.bottom = -shadowSpan;
  sun.shadow.camera.far = shadowSpan * 3.2;
  sun.shadow.camera.updateProjectionMatrix();
  const footprintMeshes = [];
  const floorGroups = [];

  // ---------- facade ----------
  // A complete envelope hides the open slab edges: window bands, balcony
  // projections, corner piers and a ground-floor shopfront. Geometry is merged
  // per floor/material so a 30-floor tower stays a few draw calls per floor.
  const facadeMaterials = {
    stone: mat(0xf2e8d5, { roughness: 0.92 }),
    stoneDark: mat(0xe4d6bf, { roughness: 0.95 }),
    glass: mat(0x4a5f63, { roughness: 0.16, metalness: 0.4 }),
    metal: mat(0x5b4a38, { roughness: 0.6, metalness: 0.3 }),
    rail: mat(0x9db3b7, { roughness: 0.12, metalness: 0.2, transparent: true, opacity: 0.55 }),
    wood: mat(0x8a6647, { roughness: 0.85 }),
    accent: mat(0x9d6a44, { roughness: 0.9 }),
    canopy: mat(0xd9c9ad, { roughness: 0.9 }),
  };
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const box = (w, h, d, x, y, z) => {
    const geometry = unitBox.clone();
    geometry.scale(w, h, d);
    geometry.translate(x, y, z);
    return geometry;
  };
  const addMerged = (floorGroup, geometries, material, { cast = true } = {}) => {
    if (!geometries.length) return;
    const merged = mergeGeometries(geometries, false);
    for (const geometry of geometries) geometry.dispose();
    if (!merged) return;
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    mesh.userData.shell = true;
    floorGroup.add(mesh);
  };

  const buildFacade = (floor, floorGroup, y0) => {
    const stone = [];
    const darkStone = [];
    const glass = [];
    const metal = [];
    const rail = [];
    const accent = [];

    // Four envelope sides; x sides run along z, z sides along x.
    const sides = [
      { kind: 'x', fixed: 0, out: -1, length: plateD },
      { kind: 'x', fixed: plateW, out: 1, length: plateD },
      { kind: 'z', fixed: 0, out: -1, length: plateW },
      { kind: 'z', fixed: plateD, out: 1, length: plateW },
    ];

    const alongBox = (arr, side, center, length, depth, height, y, outward) => {
      const offset = (outward ?? 0.08) * side.out;
      if (side.kind === 'x') {
        arr.push(box(0.14, height, length, side.fixed + offset, y, center));
      } else {
        arr.push(box(length, height, 0.14, center, y, side.fixed + offset));
      }
    };
    const paneBox = (arr, side, center, length, height, y) => {
      const offset = 0.16 * side.out;
      if (side.kind === 'x') {
        arr.push(box(0.045, height, length, side.fixed + offset, y, center));
      } else {
        arr.push(box(length, height, 0.045, center, y, side.fixed + offset));
      }
    };
    const sliverBox = (arr, side, center, length, height, y, thickness, outward) => {
      const offset = outward * side.out;
      if (side.kind === 'x') {
        arr.push(box(thickness, height, length, side.fixed + offset, y, center));
      } else {
        arr.push(box(length, height, thickness, center, y, side.fixed + offset));
      }
    };

    const ground = floor === 0;
    const sill = ground ? 0.18 : 0.9;
    const windowH = ground ? 2.5 : 1.35;
    const header = floorH - sill - windowH;

    for (const side of sides) {
      if (side.length < 1.2) continue;
      // Floor fascia, spandrel and header.
      alongBox(darkStone, side, side.length / 2, side.length, 0.16, 0.2, y0 - 0.02, 0.04);
      if (sill > 0.2) alongBox(darkStone, side, side.length / 2, side.length, 0.14, sill, y0 + sill / 2, 0.08);
      if (header > 0.1) alongBox(stone, side, side.length / 2, side.length, 0.14, header, y0 + floorH - header / 2, 0.08);

      const panels = Math.max(1, Math.round(side.length / 2.1));
      const span = side.length / panels;
      for (let i = 0; i < panels; i += 1) {
        const center = (i + 0.5) * span;
        paneBox(glass, side, center, span * 0.76, windowH, y0 + sill + windowH / 2);
        // Mullions at the panel edges.
        if (i > 0) sliverBox(metal, side, i * span, 0.1, windowH + 0.1, y0 + sill + windowH / 2, 0.1, 0.18);
        if (!ground && i > 0 && i % 3 === 0) {
          sliverBox(accent, side, i * span, 0.18, windowH + 0.2, y0 + sill + windowH / 2, 0.34, 0.19);
        }
        // A horizontal transom across tall ground-floor glazing.
        if (ground) sliverBox(metal, side, center, span * 0.78, 0.06, y0 + sill + windowH * 0.62, 0.08, 0.19);
      }
      sliverBox(metal, side, 0.05, 0.1, windowH + 0.12, y0 + sill + windowH / 2, 0.1, 0.18);
      sliverBox(metal, side, side.length - 0.05, 0.1, windowH + 0.12, y0 + sill + windowH / 2, 0.1, 0.18);
    }

    // Balcony bands on the long faces, one per floor above the shopfront.
    if (!ground && plateD > 8) {
      for (const side of sides) {
        if (side.kind !== 'x' || side.length < 10) continue;
        const count = side.length > 22 ? 3 : 2;
        const width = Math.min(3.2, side.length / (count + 0.6));
        for (let i = 0; i < count; i += 1) {
          const center = ((i + 0.5) / count) * side.length;
          const depth = 1.35;
          const slabX = side.fixed + side.out * (depth / 2);
          const railX = side.fixed + side.out * depth;
          accent.push(box(depth, 0.14, width, slabX, y0 + 0.07, center));
          accent.push(box(depth, 0.16, 0.12, slabX, y0 + 0.55, center - width / 2));
          accent.push(box(depth, 0.16, 0.12, slabX, y0 + 0.55, center + width / 2));
          rail.push(box(0.05, 1.0, width, railX, y0 + 0.64, center));
          rail.push(box(depth, 1.0, 0.05, slabX, y0 + 0.64, center - width / 2));
          rail.push(box(depth, 1.0, 0.05, slabX, y0 + 0.64, center + width / 2));
          metal.push(box(0.06, 0.06, width, railX, y0 + 1.15, center));
          metal.push(box(depth, 0.06, 0.06, slabX, y0 + 1.15, center - width / 2));
          metal.push(box(depth, 0.06, 0.06, slabX, y0 + 1.15, center + width / 2));
        }
      }
    }

    // Corner piers give the envelope a crisp edge.
    for (const [cx, cz] of [[0, 0], [plateW, 0], [0, plateD], [plateW, plateD]]) {
      stone.push(box(0.46, floorH, 0.46, cx, y0 + floorH / 2, cz));
    }

    if (ground) {
      // Entrance canopy on the front (south) face.
      const canopyZ = plateD + 0.85;
      darkStone.push(box(3.8, 0.18, 1.7, plateW * 0.5, floorH - 0.32, canopyZ));
      metal.push(box(0.16, floorH - 0.5, 0.16, plateW * 0.5 - 1.7, (floorH - 0.5) / 2, canopyZ + 0.7));
      metal.push(box(0.16, floorH - 0.5, 0.16, plateW * 0.5 + 1.7, (floorH - 0.5) / 2, canopyZ + 0.7));
    }
    addMerged(floorGroup, stone, facadeMaterials.stone);
    addMerged(floorGroup, darkStone, facadeMaterials.stoneDark);
    addMerged(floorGroup, accent, facadeMaterials.accent);
    addMerged(floorGroup, glass, facadeMaterials.glass, { cast: false });
    addMerged(floorGroup, metal, facadeMaterials.metal, { cast: false });
    addMerged(floorGroup, rail, facadeMaterials.rail, { cast: false });
  };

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

    const footprintGeos = [];
    for (const flat of project.flats) {
      const layout = flat.layout;
      if (!layout) continue;
      footprintGeos.push(
        box(
          mmToMeters(layout.width) - 0.08,
          0.05,
          mmToMeters(layout.depth) - 0.08,
          mmToMeters(layout.x + layout.width / 2),
          y + 0.03,
          mmToMeters(layout.y + layout.depth / 2),
        ),
      );
    }
    if (footprintGeos.length) {
      const merged = mergeGeometries(footprintGeos, false);
      for (const geometry of footprintGeos) geometry.dispose();
      if (merged) {
        const footprint = new THREE.Mesh(merged, mat(TYPE_COLORS[f % TYPE_COLORS.length], { roughness: 1 }));
        footprint.receiveShadow = true;
        footprint.userData.floor = f;
        footprintMeshes.push(footprint);
        floorGroup.add(footprint);
      }
    }
    buildFacade(f, floorGroup, y);
  }
  const roofGroup = new THREE.Group();
  roofGroup.userData.shell = true;
  towerGroup.add(roofGroup);
  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(plateW + 0.5, 0.24, plateD + 0.5),
    mat(0xe4dccb, { roughness: 1 }),
  );
  roof.position.set(plateW / 2, totalH + 0.12, plateD / 2);
  roof.castShadow = true;
  roof.receiveShadow = true;
  roofGroup.add(roof);
  const parapet = mat(0xeadfcb, { roughness: 0.95 });
  for (const [w, d, x, z] of [
    [plateW + 0.5, 0.22, plateW / 2, 0.1],
    [plateW + 0.5, 0.22, plateW / 2, plateD - 0.1],
    [0.22, plateD + 0.5, 0.1, plateD / 2],
    [0.22, plateD + 0.5, plateW - 0.1, plateD / 2],
  ]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 0.95, d), parapet);
    wall.position.set(x, totalH + 0.7, z);
    wall.castShadow = true;
    roofGroup.add(wall);
  }
  const stairHead = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.6, 3.2), mat(0xe8ddc9, { roughness: 1 }));
  stairHead.position.set(plateW * 0.22, totalH + 1.5, plateD * 0.28);
  stairHead.castShadow = true;
  roofGroup.add(stairHead);
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 1.6, 16), mat(0xcfd4d1, { roughness: 0.7 }));
  tank.position.set(plateW * 0.78, totalH + 1.3, plateD * 0.7);
  tank.castShadow = true;
  roofGroup.add(tank);

  // Vertical building sign on the front facade (canvas text, no image asset).
  if (totalH > 9) {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 1024;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#efe5d3';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#5a4938';
    ctx.font = '700 58px Georgia, serif';
    ctx.textAlign = 'center';
    const letters = project.project.name.replace(/[^A-Za-z ]/g, '').slice(0, 9).toUpperCase().split('');
    letters.forEach((letter, index) => ctx.fillText(letter, 64, 84 + index * 70));
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(1.6, Math.min(7, totalH * 0.48)),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false }),
    );
    sign.position.set(plateW * 0.5, totalH * 0.56, plateD + 0.2);
    sign.userData.shell = true;
    towerGroup.add(sign);
  }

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
    renderer.shadowMap.needsUpdate = true;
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
    // Tall towers need a lower eye level or their roof slab hides the facade.
    const el = clamp(0.38 - totalH * 0.0026, 0.12, 0.38);
    return fitBoxView(
      new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(plateW, totalH, plateD)),
      -0.8,
      el,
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
  let refitTimer = 0;
  function resize() {
    const width = container.clientWidth || 1;
    const height = container.clientHeight || 1;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    requestRender();
    window.clearTimeout(refitTimer);
    refitTimer = window.setTimeout(() => {
      if (state.mode === 'walk') return;
      if (state.mode === 'building') flyTo(buildingView(), 0);
      else if (state.mode === 'one-floor' || state.mode === 'flats') flyTo(floorView(activeFloor), 0);
      else if (state.mode === 'flat') {
        const flat = project.flats.find((item) => item.id === activeFlatId);
        if (flat) flyTo(flatView(flat, activeFloor), 0);
      }
    }, 140);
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
    if (scene.background) scene.background.set(preset.background);
    renderer.toneMappingExposure = preset.exposure;
    renderer.shadowMap.needsUpdate = true;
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
        const { floor } = hits[0].object.userData;
        const point = hits[0].point;
        const xMm = point.x * 1000;
        const zMm = point.z * 1000;
        const flat = project.flats.find((item) => {
          const layout = item.layout;
          return layout && xMm >= layout.x && xMm <= layout.x + layout.width
            && zMm >= layout.y && zMm <= layout.y + layout.depth;
        });
        if (flat) onFlatPick?.(flat.id, floor);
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
    const outside = mode === 'building' || mode === 'nearby';
    siteGroup.visible = outside;
    plinth.visible = !outside;
    roofGroup.visible = outside;
    interiorFill.intensity = oneFloor ? 0.42 : 0;
    scene.fog = outside ? siteFog : null;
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
