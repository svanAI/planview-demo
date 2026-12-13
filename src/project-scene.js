// Project tower scene: procedural facade differentiation, street context,
// one-floor cutaways, eye-level Room viewpoints, 2D-grid Walk navigation, and
// continuous solar lighting. Procedural only (<1.5 MB VRAM, zero GLB downloads).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mmToMeters } from '@planview/spec';
import { buildFlatGroup } from './scene.js';
import { createMaterialLibrary, detectQualityTier, projectFacadePalette } from './materials.js';
import { solarEnvironment, SUN_DAY_MINUTES, SUN_EVENING_MINUTES } from './solar.js';
import {
  bestRoomViewpoint,
  buildFlatNavGrid,
  canStand,
  findWalkPath,
  primaryWalkRoom,
  roomAtLocalPoint,
  slideStep,
} from './walk-nav.js';
import { clamp } from './util.js';

const OVERVIEW_FOV = 38;
const EYE_FOV = 68;

const TYPE_COLORS = [0xe4dac7, 0xebe1cf, 0xded4c2, 0xeee4d4];

export function createProjectScene({ container, project, state, onFlatPick, onHudUpdate, onWalkUpdate }) {
  const tower = project.tower;
  const floorH = mmToMeters(tower.floorHeightMm);
  const plateW = mmToMeters(tower.plate.widthMm);
  const plateD = mmToMeters(tower.plate.depthMm);
  const ceilingM = mmToMeters(project.defaultCeilingHeightMm ?? 3000);
  const northDeg = project.focus?.northDeg ?? 0;

  const quality = detectQualityTier();
  const palette = projectFacadePalette(project.project.slug);
  const reduceMotion = quality.reduceMotion;

  const renderer = new THREE.WebGLRenderer({
    antialias: quality.antialias,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.dprCap));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.domElement.style.touchAction = 'none';
  renderer.domElement.setAttribute('aria-label', '3D tour of the project. Drag to look around, pinch to zoom.');
  container.appendChild(renderer.domElement);

  const lib = createMaterialLibrary(renderer);
  const mat = lib.mat;

  const scene = new THREE.Scene();
  scene.background = null;
  if (lib.envMap) {
    scene.environment = lib.envMap;
    scene.environmentIntensity = 0.45;
  }

  const totalH = tower.floors * floorH;
  const siteFog = new THREE.Fog(0xe9e2d4, Math.max(140, totalH * 2.8), Math.max(700, totalH * 9));
  const camera = new THREE.PerspectiveCamera(OVERVIEW_FOV, 1, 0.1, 600);

  const hemi = new THREE.HemisphereLight(0xe8eff8, 0xf2e6d1, 1.15);
  scene.add(hemi);

  const interiorFill = new THREE.AmbientLight(0xffefd8, 0);
  scene.add(interiorFill);

  const interiorLampLight = new THREE.PointLight(0xffcf94, 0, 14, 1.6);
  scene.add(interiorLampLight);

  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xf7f2e8,
    emissive: 0xffc67c,
    emissiveIntensity: 0,
    roughness: 0.4,
  });

  const sun = new THREE.DirectionalLight(0xfff2dc, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
  const shadowSpan = Math.max(plateW, plateD, totalH) * 0.92;
  sun.shadow.camera.left = -shadowSpan;
  sun.shadow.camera.right = shadowSpan;
  sun.shadow.camera.top = shadowSpan;
  sun.shadow.camera.bottom = -shadowSpan;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = shadowSpan * 3.2;
  sun.shadow.normalBias = 0.04;
  scene.add(sun);

  // ---------- Site & grounded street context ----------
  const plinth = new THREE.Mesh(
    new THREE.BoxGeometry(plateW + 8, 0.2, plateD + 8),
    mat(0xe7e0d2, { roughness: 0.96, map: lib.textures.plaster }),
  );
  plinth.position.set(plateW / 2, -0.2, plateD / 2);
  plinth.receiveShadow = true;
  scene.add(plinth);

  const siteGroup = new THREE.Group();
  const siteGround = new THREE.Mesh(
    new THREE.BoxGeometry(plateW + 76, 0.2, plateD + 84),
    mat(0xe2dacb, { roughness: 0.98, map: lib.textures.plaster }),
  );
  siteGround.position.set(plateW / 2, -0.24, plateD / 2 + 12);
  siteGround.receiveShadow = true;
  siteGroup.add(siteGround);

  const road = new THREE.Mesh(
    new THREE.BoxGeometry(plateW + 76, 0.03, 9.6),
    mat(0x696762, { roughness: 0.95, map: lib.textures.asphalt }),
  );
  road.position.set(plateW / 2, -0.07, plateD + 15.5);
  road.receiveShadow = true;
  siteGroup.add(road);

  const dashGeos = [];
  for (let i = 0; i < 11; i += 1) {
    const g = new THREE.BoxGeometry(1.9, 0.02, 0.13);
    g.translate(plateW / 2 - (plateW + 52) / 2 + 3 + i * 5.5, -0.045, plateD + 15.5);
    dashGeos.push(g);
  }
  const mergedDash = mergeGeometries(dashGeos, false);
  dashGeos.forEach((g) => g.dispose());
  if (mergedDash) siteGroup.add(new THREE.Mesh(mergedDash, mat(0xeae2d2, { roughness: 1 })));

  const footpath = new THREE.Mesh(
    new THREE.BoxGeometry(plateW + 76, 0.12, 3.2),
    mat(0xd7ccba, { roughness: 0.95, map: lib.textures.plaster }),
  );
  footpath.position.set(plateW / 2, -0.04, plateD + 8.8);
  footpath.receiveShadow = true;
  siteGroup.add(footpath);

  // Varied seeded perimeter trees merged cleanly per material
  const trunkGeos = [];
  const leafDarkGeos = [];
  const leafWarmGeos = [];
  const addTree = (x, z, scale = 1, variant = 0) => {
    const t = new THREE.CylinderGeometry(0.11 * scale, 0.18 * scale, 2.3 * scale, 6);
    t.translate(x, 1.15 * scale, z);
    trunkGeos.push(t);
    const canopies = variant % 2 === 0
      ? [[0, 2.8, 0, 1.25], [-0.55, 2.3, 0.25, 0.9], [0.55, 2.4, -0.25, 0.92]]
      : [[0, 3.0, 0, 1.1], [0.42, 2.4, 0.35, 0.95], [-0.45, 2.5, -0.3, 0.85], [0, 3.55, 0.1, 0.72]];
    canopies.forEach(([dx, dy, dz, r], idx) => {
      const c = new THREE.IcosahedronGeometry(r * scale, 1);
      c.translate(x + dx * scale, dy * scale, z + dz * scale);
      (idx % 2 === 0 ? leafDarkGeos : leafWarmGeos).push(c);
    });
  };
  [
    [plateW * 0.08, plateD + 5.2, 1.05, 0],
    [plateW * 0.28, plateD + 5.7, 0.88, 1],
    [plateW * 0.72, plateD + 5.4, 1.12, 1],
    [plateW * 0.94, plateD + 5.1, 0.94, 0],
    [-4.8, plateD * 0.28, 1.05, 1],
    [-5.2, plateD * 0.72, 0.92, 0],
    [plateW + 4.9, plateD * 0.34, 1.1, 0],
    [plateW + 5.2, plateD * 0.78, 0.96, 1],
  ].forEach(([tx, tz, sc, vr]) => addTree(tx, tz, sc, vr));

  const finishTreeBatch = (geos, color) => {
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) return;
    const mesh = new THREE.Mesh(merged, mat(color, { roughness: 0.95 }));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    siteGroup.add(mesh);
  };
  finishTreeBatch(trunkGeos, 0x765638);
  finishTreeBatch(leafDarkGeos, 0x486f37);
  finishTreeBatch(leafWarmGeos, 0x5c8444);

  // Grounded streetlamp poles + cars/autos with contact AO
  const lampPole = new THREE.Mesh(new THREE.BoxGeometry(0.14, 5.2, 0.14), mat(0x3b4046, { roughness: 0.5, metalness: 0.4 }));
  const lampInstances = new THREE.InstancedMesh(lampPole.geometry, lampPole.material, 4);
  const lampDummy = new THREE.Object3D();
  [0.12, 0.42, 0.68, 0.92].forEach((f, i) => {
    lampDummy.position.set(plateW * f, 2.6, plateD + 10.2);
    lampDummy.updateMatrix();
    lampInstances.setMatrixAt(i, lampDummy.matrix);
  });
  lampInstances.castShadow = true;
  siteGroup.add(lampInstances);

  const car = (x, z, color, yaw = 0, scale = 1) => {
    const grp = new THREE.Group();
    grp.position.set(x, -0.04, z);
    grp.rotation.y = yaw;
    const shadow = lib.contactShadow(2.2 * scale, 4.5 * scale, 0.01);
    grp.add(shadow);
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(1.78 * scale, 0.55 * scale, 4.05 * scale),
      mat(color, { roughness: 0.35, metalness: 0.3, envMapIntensity: 0.85 }),
    );
    body.position.y = 0.42 * scale;
    body.castShadow = true;
    grp.add(body);
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(1.52 * scale, 0.48 * scale, 2.05 * scale),
      mat(0x28353b, { roughness: 0.14, metalness: 0.35, envMapIntensity: 1.0 }),
    );
    cabin.position.set(0, 0.9 * scale, -0.18 * scale);
    grp.add(cabin);
    for (const [wx, wz] of [[-0.84, -1.2], [0.84, -1.2], [-0.84, 1.2], [0.84, 1.2]]) {
      const wheel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28 * scale, 0.28 * scale, 0.2 * scale, 10),
        mat(0x1d1f22, { roughness: 0.85 }),
      );
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(wx * scale, 0.28 * scale, wz * scale);
      grp.add(wheel);
    }
    siteGroup.add(grp);
  };
  car(plateW * 0.24, plateD + 13.4, 0xdde1e0, Math.PI / 2);
  car(plateW * 0.74, plateD + 17.6, 0x8e3a33, -Math.PI / 2);

  const autoGrp = new THREE.Group();
  autoGrp.position.set(plateW * 0.52, -0.04, plateD + 17.5);
  autoGrp.rotation.y = -Math.PI / 2;
  autoGrp.add(lib.contactShadow(1.6, 2.6, 0.01));
  const autoBody = new THREE.Mesh(new THREE.BoxGeometry(1.36, 1.22, 2.25), mat(0xe0b23a, { roughness: 0.52 }));
  autoBody.position.y = 0.75;
  autoBody.castShadow = true;
  autoGrp.add(autoBody);
  siteGroup.add(autoGrp);

  // Flanking & across-the-street neighbour massing
  const neighbour = (x, z, w, h, d, color) => {
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      mat(color, { roughness: 0.96, map: lib.textures.plaster }),
    );
    body.position.set(x, h / 2, z);
    body.castShadow = true;
    body.receiveShadow = true;
    siteGroup.add(body);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.28, d + 0.3), mat(0xc8bda9, { roughness: 0.96 }));
    roof.position.set(x, h + 0.14, z);
    siteGroup.add(roof);
    const bandGeos = [];
    for (let row = 0; row < Math.floor(h / 3); row += 1) {
      const s = new THREE.BoxGeometry(w * 0.76, 1.0, 0.06);
      s.translate(x, 1.9 + row * 3, z - d / 2 - 0.03);
      bandGeos.push(s);
    }
    const mergedBands = mergeGeometries(bandGeos, false);
    bandGeos.forEach((g) => g.dispose());
    if (mergedBands) siteGroup.add(new THREE.Mesh(mergedBands, mat(0x555f63, { roughness: 0.35 })));
  };
  neighbour(plateW * 0.14, plateD + 30, 13, Math.max(9, totalH * 0.42), 10, 0xd8cdbb);
  neighbour(plateW * 0.56, plateD + 32, 16, Math.max(12, totalH * 0.55), 11, 0xd0c6b5);
  neighbour(-12.5, plateD * 0.48, 10, Math.max(8, totalH * 0.36), 14, 0xddd3c2);
  neighbour(plateW + 13, plateD * 0.45, 11, Math.max(10, totalH * 0.48), 13, 0xd5cbb9);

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
      mat(color, { roughness: 0.96, map: lib.textures.plaster }),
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

  // ---------- Tower facade + floors ----------
  const towerGroup = new THREE.Group();
  scene.add(towerGroup);
  const floors = tower.floors;
  const footprintMeshes = [];
  const floorGroups = [];

  const facadeMaterials = {
    stone: mat(palette.stone, { roughness: 0.9, map: lib.textures.plaster }),
    stoneDark: mat(palette.stoneDark, { roughness: 0.94, map: lib.textures.plaster }),
    glass: mat(palette.glass, { roughness: 0.14, metalness: 0.42, envMapIntensity: 1.0 }),
    metal: mat(palette.metal, { roughness: 0.52, metalness: 0.38, envMapIntensity: 0.85 }),
    rail: mat(palette.rail, { roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.52, envMapIntensity: 1.0 }),
    accent: mat(palette.accent, { roughness: 0.84, map: lib.textures.slats }),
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

    const sides = [
      { kind: 'x', fixed: 0, out: -1, length: plateD },
      { kind: 'x', fixed: plateW, out: 1, length: plateD },
      { kind: 'z', fixed: 0, out: -1, length: plateW },
      { kind: 'z', fixed: plateD, out: 1, length: plateW },
    ];
    const alongBox = (arr, side, center, length, depth, height, y, outward) => {
      const offset = (outward ?? 0.08) * side.out;
      if (side.kind === 'x') arr.push(box(0.14, height, length, side.fixed + offset, y, center));
      else arr.push(box(length, height, 0.14, center, y, side.fixed + offset));
    };
    const paneBox = (arr, side, center, length, height, y) => {
      const offset = 0.15 * side.out;
      if (side.kind === 'x') arr.push(box(0.045, height, length, side.fixed + offset, y, center));
      else arr.push(box(length, height, 0.045, center, y, side.fixed + offset));
    };
    const sliverBox = (arr, side, center, length, height, y, thickness, outward) => {
      const offset = outward * side.out;
      if (side.kind === 'x') arr.push(box(thickness, height, length, side.fixed + offset, y, center));
      else arr.push(box(length, height, thickness, center, y, side.fixed + offset));
    };

    const ground = floor === 0;
    const sill = ground ? 0.18 : 0.9;
    const windowH = ground ? 2.5 : 1.35;
    const header = floorH - sill - windowH;

    for (const side of sides) {
      if (side.length < 1.2) continue;
      alongBox(darkStone, side, side.length / 2, side.length, 0.16, 0.2, y0 - 0.02, 0.04);
      if (sill > 0.2) alongBox(darkStone, side, side.length / 2, side.length, 0.14, sill, y0 + sill / 2, 0.08);
      if (header > 0.1) alongBox(stone, side, side.length / 2, side.length, 0.14, header, y0 + floorH - header / 2, 0.08);

      const panels = Math.max(1, Math.round(side.length / 2.1));
      const span = side.length / panels;
      for (let i = 0; i < panels; i += 1) {
        const center = (i + 0.5) * span;
        paneBox(glass, side, center, span * 0.76, windowH, y0 + sill + windowH / 2);
        if (i > 0) sliverBox(metal, side, i * span, 0.1, windowH + 0.1, y0 + sill + windowH / 2, 0.1, 0.18);
        if (!ground && i > 0 && i % 3 === 0) {
          sliverBox(accent, side, i * span, 0.2, windowH + 0.2, y0 + sill + windowH / 2, 0.34, 0.19);
        }
        if (ground) sliverBox(metal, side, center, span * 0.78, 0.06, y0 + sill + windowH * 0.62, 0.08, 0.19);
      }
      sliverBox(metal, side, 0.05, 0.1, windowH + 0.12, y0 + sill + windowH / 2, 0.1, 0.18);
      sliverBox(metal, side, side.length - 0.05, 0.1, windowH + 0.12, y0 + sill + windowH / 2, 0.1, 0.18);
    }

    if (!ground && plateD > 8) {
      for (const side of sides) {
        const allowX = palette.balconySides === 'x' || palette.balconySides === 'both';
        const allowZ = palette.balconySides === 'z' || palette.balconySides === 'both';
        if (side.kind === 'x' && (!allowX || side.length < 10)) continue;
        if (side.kind === 'z' && (!allowZ || side.length < 12)) continue;
        const count = side.length > 22 ? 3 : 2;
        const width = Math.min(3.2, side.length / (count + 0.6));
        for (let i = 0; i < count; i += 1) {
          const center = ((i + 0.5) / count) * side.length;
          // Leave clean gap on south face center so building signboard sits clear.
          if (side.kind === 'z' && side.out > 0 && Math.abs(center - plateW * 0.5) < 2.2) continue;
          const depth = 1.35;
          if (side.kind === 'x') {
            const slabX = side.fixed + side.out * (depth / 2);
            const railX = side.fixed + side.out * depth;
            accent.push(box(depth, 0.14, width, slabX, y0 + 0.07, center));
            rail.push(box(0.05, 1.0, width, railX, y0 + 0.64, center));
            rail.push(box(depth, 1.0, 0.05, slabX, y0 + 0.64, center - width / 2));
            rail.push(box(depth, 1.0, 0.05, slabX, y0 + 0.64, center + width / 2));
            metal.push(box(0.06, 0.06, width, railX, y0 + 1.15, center));
            metal.push(box(depth, 0.06, 0.06, slabX, y0 + 1.15, center - width / 2));
            metal.push(box(depth, 0.06, 0.06, slabX, y0 + 1.15, center + width / 2));
          } else {
            const slabZ = side.fixed + side.out * (depth / 2);
            const railZ = side.fixed + side.out * depth;
            accent.push(box(width, 0.14, depth, center, y0 + 0.07, slabZ));
            rail.push(box(width, 1.0, 0.05, center, y0 + 0.64, railZ));
            rail.push(box(0.05, 1.0, depth, center - width / 2, y0 + 0.64, slabZ));
            rail.push(box(0.05, 1.0, depth, center + width / 2, y0 + 0.64, slabZ));
            metal.push(box(width, 0.06, 0.06, center, y0 + 1.15, railZ));
            metal.push(box(0.06, 0.06, depth, center - width / 2, y0 + 1.15, slabZ));
            metal.push(box(0.06, 0.06, depth, center + width / 2, y0 + 1.15, slabZ));
          }
        }
      }
    }

    for (const [cx, cz] of [[0, 0], [plateW, 0], [0, plateD], [plateW, plateD]]) {
      stone.push(box(0.46, floorH, 0.46, cx, y0 + floorH / 2, cz));
    }

    if (ground) {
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
    towerGroup.add(floorGroup);
    floorGroups.push(floorGroup);

    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(plateW, 0.14, plateD),
      mat(0xece4d5, { roughness: 0.95, map: lib.textures.plaster }),
    );
    slab.position.set(plateW / 2, y - 0.07, plateD / 2);
    slab.receiveShadow = true;
    floorGroup.add(slab);

    const footprintGeos = [];
    for (const flat of project.flats) {
      const l = flat.layout;
      if (!l) continue;
      footprintGeos.push(
        box(mmToMeters(l.width) - 0.08, 0.05, mmToMeters(l.depth) - 0.08, mmToMeters(l.x + l.width / 2), y + 0.03, mmToMeters(l.y + l.depth / 2)),
      );
    }
    if (footprintGeos.length) {
      const merged = mergeGeometries(footprintGeos, false);
      for (const geometry of footprintGeos) geometry.dispose();
      if (merged) {
        const footprint = new THREE.Mesh(merged, mat(TYPE_COLORS[f % TYPE_COLORS.length], { roughness: 0.94 }));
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
  const roof = new THREE.Mesh(new THREE.BoxGeometry(plateW + 0.5, 0.24, plateD + 0.5), mat(palette.stoneDark, { roughness: 0.95 }));
  roof.position.set(plateW / 2, totalH + 0.12, plateD / 2);
  roof.castShadow = true;
  roof.receiveShadow = true;
  roofGroup.add(roof);

  const parapetMat = mat(palette.stone, { roughness: 0.94, map: lib.textures.plaster });
  for (const [w, d, x, z] of [
    [plateW + 0.5, 0.22, plateW / 2, 0.1],
    [plateW + 0.5, 0.22, plateW / 2, plateD - 0.1],
    [0.22, plateD + 0.5, 0.1, plateD / 2],
    [0.22, plateD + 0.5, plateW - 0.1, plateD / 2],
  ]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 0.95, d), parapetMat);
    wall.position.set(x, totalH + 0.7, z);
    wall.castShadow = true;
    roofGroup.add(wall);
  }
  const stairHead = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.6, 3.2), parapetMat);
  stairHead.position.set(plateW * 0.22, totalH + 1.5, plateD * 0.28);
  stairHead.castShadow = true;
  roofGroup.add(stairHead);
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 1.6, 16), mat(0xcfd4d1, { roughness: 0.6 }));
  tank.position.set(plateW * 0.78, totalH + 1.3, plateD * 0.7);
  tank.castShadow = true;
  roofGroup.add(tank);

  // Architectural vertical signboard proudly offset in front of mullions (fixes z-fighting).
  let signTex = null;
  if (totalH > 9) {
    const signH = Math.min(7.2, totalH * 0.46);
    const signBack = new THREE.Mesh(
      new THREE.BoxGeometry(1.75, signH + 0.25, 0.12),
      mat(palette.metal, { roughness: 0.45, metalness: 0.35 }),
    );
    signBack.position.set(plateW * 0.5, totalH * 0.56, plateD + 0.34);
    signBack.castShadow = true;
    signBack.userData.shell = true;
    towerGroup.add(signBack);

    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 1024;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = palette.signBg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = palette.signInk;
    ctx.font = '700 62px Georgia, serif';
    ctx.textAlign = 'center';
    const letters = project.project.name.replace(/[^A-Za-z ]/g, '').trim().slice(0, 9).toUpperCase().split('');
    letters.forEach((letter, index) => ctx.fillText(letter, 80, 96 + index * 92));
    signTex = new THREE.CanvasTexture(canvas);
    signTex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(1.56, signH),
      new THREE.MeshStandardMaterial({
        map: signTex,
        roughness: 0.65,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    );
    sign.position.set(plateW * 0.5, totalH * 0.56, plateD + 0.415);
    sign.userData.shell = true;
    towerGroup.add(sign);
  }

  let coreMesh = null;
  if (tower.core && tower.core.width > 0 && tower.core.depth > 0) {
    const core = new THREE.Mesh(
      new THREE.BoxGeometry(mmToMeters(tower.core.width), totalH, mmToMeters(tower.core.depth)),
      mat(0xd8cfbe, { roughness: 0.95, map: lib.textures.plaster }),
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
    const column = new THREE.Mesh(new THREE.BoxGeometry(0.35, totalH, 0.35), parapetMat);
    column.position.set(cx, totalH / 2, cz);
    column.castShadow = true;
    column.userData.shell = true;
    columns.push(column);
    towerGroup.add(column);
  }

  // ---------- Active floor interiors, outline & navigation ----------
  const activeGroup = new THREE.Group();
  scene.add(activeGroup);
  let activeFloor = state.floor ?? 0;
  let activeFlatId = state.flatId ?? tower.flatsPerFloor[0];
  let furnished = state.furnished !== false;

  const flatGroupMap = new Map();
  const navGridCache = new Map();
  let outlineGroup = new THREE.Group();
  scene.add(outlineGroup);

  function getNavGrid(flat) {
    if (!flat?.rooms?.length) return null;
    if (!navGridCache.has(flat.id)) {
      navGridCache.set(flat.id, buildFlatNavGrid(flat, {
        cell: 0.12,
        defaultCeilingMm: project.defaultCeilingHeightMm ?? 3000,
      }));
    }
    return navGridCache.get(flat.id);
  }

  const outlineMat = new THREE.MeshStandardMaterial({
    color: 0xd9762a,
    emissive: 0xd9762a,
    emissiveIntensity: 1.35,
    roughness: 0.5,
  });

  function rebuildOutline() {
    for (const c of [...outlineGroup.children]) {
      outlineGroup.remove(c);
      c.geometry?.dispose?.();
    }
    const flat = project.flats.find((item) => item.id === activeFlatId);
    if (!flat?.layout) {
      outlineGroup.visible = false;
      return;
    }
    const l = flat.layout;
    const x0 = mmToMeters(l.x);
    const z0 = mmToMeters(l.y);
    const w = mmToMeters(l.width);
    const d = mmToMeters(l.depth);
    const yCrown = activeFloor * floorH + ceilingM + 0.03;
    const barT = 0.09;
    const barH = 0.05;
    const geos = [
      box(w + barT, barH, barT, x0 + w / 2, yCrown, z0),
      box(w + barT, barH, barT, x0 + w / 2, yCrown, z0 + d),
      box(barT, barH, d + barT, x0, yCrown, z0 + d / 2),
      box(barT, barH, d + barT, x0 + w, yCrown, z0 + d / 2),
    ];
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (merged) outlineGroup.add(new THREE.Mesh(merged, outlineMat));
    outlineGroup.visible = state.mode === 'flat' || state.mode === 'one-floor';
  }

  let ktxWired = false;
  function rebuildActiveFloor(onlyFlatId = null) {
    for (const child of [...activeGroup.children]) {
      activeGroup.remove(child);
      child.traverse?.((node) => {
        node.geometry?.dispose?.();
      });
    }
    flatGroupMap.clear();
    const allTileMats = [];
    for (const flat of project.flats) {
      if (!tower.flatsPerFloor.includes(flat.id)) continue;
      if (onlyFlatId && flat.id !== onlyFlatId) continue;
      if (!Array.isArray(flat.rooms) || flat.rooms.length === 0) continue;
      const group = buildFlatGroup(flat, {
        ceilingMm: project.defaultCeilingHeightMm ?? 3000,
        furnishing: furnished,
        lib,
        lampMat,
      });
      group.position.set(mmToMeters(flat.layout.x), 0, mmToMeters(flat.layout.y));
      group.userData.flatId = flat.id;
      activeGroup.add(group);
      flatGroupMap.set(flat.id, group);
      if (group.userData.tileMaterials) allTileMats.push(...group.userData.tileMaterials);
    }
    if (!ktxWired && allTileMats.length) {
      ktxWired = true;
      void lib.wireKtx2Floor(allTileMats, requestRender);
    }
    activeGroup.position.y = activeFloor * floorH;
    rebuildOutline();
    renderer.shadowMap.needsUpdate = true;
    requestRender();
  }

  function setFurnished(next) {
    furnished = Boolean(next);
    for (const group of flatGroupMap.values()) {
      if (group.userData.furnitureGroup) {
        group.userData.furnitureGroup.visible = furnished;
      }
    }
    if (walk) {
      const flat = project.flats.find((item) => item.id === activeFlatId);
      const grid = getNavGrid(flat);
      if (grid && !canStand(grid, walk.lx, walk.lz, { furnished, radius: 0.2 })) {
        const currentRoom = roomAtLocalPoint(flat.rooms, walk.lx, walk.lz) ?? flat.rooms?.[0];
        if (currentRoom) {
          const vp = bestRoomViewpoint(grid, currentRoom, { furnished, eyeY: activeFloor * floorH + 1.55 });
          walk.lx = vp.localEye[0];
          walk.lz = vp.localEye[2];
        }
      }
      syncWalkCamera();
      emitWalkState();
    }
    renderer.shadowMap.needsUpdate = true;
    requestRender();
  }

  // ---------- Camera, FOV interpolation & framing ----------
  const towerCenter = new THREE.Vector3(plateW / 2, totalH / 2, plateD / 2);
  const cam = { target: towerCenter.clone(), az: -0.6, el: 0.85, dist: 40, fov: OVERVIEW_FOV };
  const tween = { active: false, start: 0, duration: 0, from: null, to: null };
  let walk = null;
  const stick = { x: 0, y: 0 };

  function syncWalkCamera() {
    if (!walk) return;
    const flat = project.flats.find((item) => item.id === activeFlatId);
    const ox = mmToMeters(flat?.layout?.x ?? 0);
    const oz = mmToMeters(flat?.layout?.y ?? 0);
    const eyeY = activeFloor * floorH + 1.55;
    camera.position.set(ox + walk.lx, eyeY, oz + walk.lz);
    walk.look.set(
      Math.sin(walk.yaw) * Math.cos(walk.pitch),
      Math.sin(walk.pitch),
      Math.cos(walk.yaw) * Math.cos(walk.pitch),
    );
    camera.lookAt(camera.position.clone().add(walk.look));
    interiorLampLight.position.set(camera.position.x, activeFloor * floorH + ceilingM - 0.35, camera.position.z);
  }

  function applyCamera() {
    if (walk) {
      if (Math.abs(camera.fov - EYE_FOV) > 0.1 || camera.near !== 0.05) {
        camera.fov = EYE_FOV;
        camera.near = 0.05;
        camera.updateProjectionMatrix();
      }
      syncWalkCamera();
      return;
    }
    if (Math.abs(camera.fov - cam.fov) > 0.05 || camera.near !== 0.1) {
      camera.fov = cam.fov;
      camera.near = 0.1;
      camera.updateProjectionMatrix();
    }
    camera.position.set(
      cam.target.x + Math.sin(cam.az) * Math.cos(cam.el) * cam.dist,
      cam.target.y + Math.sin(cam.el) * cam.dist,
      cam.target.z + Math.cos(cam.az) * Math.cos(cam.el) * cam.dist,
    );
    camera.lookAt(cam.target);
    interiorLampLight.position.set(cam.target.x, activeFloor * floorH + ceilingM - 0.4, cam.target.z);
  }

  function fitBoxView(b, az, el, margin = 1.08, fov = OVERVIEW_FOV) {
    const center = b.getCenter(new THREE.Vector3());
    const size = b.getSize(new THREE.Vector3());
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    const forward = dir.clone().negate();
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0));
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    else right.normalize();
    const up = new THREE.Vector3().crossVectors(right, forward).normalize();
    const vFov = (fov * Math.PI) / 180;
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
    return { target: center, az, el, dist: Math.max(4, dist * margin), fov };
  }

  function fitDistance(spanX, spanZ, margin = 1.15) {
    const vFov = (OVERVIEW_FOV * Math.PI) / 180;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * (camera.aspect || 1));
    return Math.max(4, Math.max(spanX / (2 * Math.tan(hFov / 2)), spanZ / (2 * Math.tan(vFov / 2))) * margin);
  }

  function framing(spanX, spanZ, az, el, margin, extra) {
    const vFov = (OVERVIEW_FOV * Math.PI) / 180;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * (camera.aspect || 1));
    const width = Math.abs(Math.cos(az)) * spanX + Math.abs(Math.sin(az)) * spanZ;
    const depth = (Math.abs(Math.sin(az)) * spanX + Math.abs(Math.cos(az)) * spanZ) * Math.sin(el) + extra;
    return Math.max(4, Math.max(width / (2 * Math.tan(hFov / 2)), depth / (2 * Math.tan(vFov / 2))) * margin);
  }

  function buildingView() {
    const el = clamp(0.38 - totalH * 0.0026, 0.12, 0.38);
    return fitBoxView(new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(plateW, totalH, plateD)), -0.8, el, 1.08, OVERVIEW_FOV);
  }

  function floorView(floor) {
    const y = floor * floorH;
    return fitBoxView(new THREE.Box3(new THREE.Vector3(0, y, 0), new THREE.Vector3(plateW, y + floorH, plateD)), -0.45, 1.12, 1.06, OVERVIEW_FOV);
  }

  function flatView(flat, floor) {
    const l = flat.layout;
    const y = floor * floorH;
    return fitBoxView(
      new THREE.Box3(new THREE.Vector3(mmToMeters(l.x), y, mmToMeters(l.y)), new THREE.Vector3(mmToMeters(l.x + l.width), y + floorH, mmToMeters(l.y + l.depth))),
      -0.48,
      0.95,
      1.1,
      OVERVIEW_FOV,
    );
  }

  /**
   * Eye-level unobstructed Room View using 36-ray visibility scoring inside the room polygon.
   */
  function roomView(room, flat, floor) {
    const grid = getNavGrid(flat);
    if (grid) {
      const vp = bestRoomViewpoint(grid, room, { furnished, eyeY: floor * floorH + 1.55 });
      const dx = vp.worldEye[0] - vp.worldLook[0];
      const dy = vp.worldEye[1] - vp.worldLook[1];
      const dz = vp.worldEye[2] - vp.worldLook[2];
      const horiz = Math.max(0.05, Math.hypot(dx, dz));
      const az = Math.atan2(dx, dz);
      const el = clamp(Math.atan2(dy, horiz), 0.02, 0.4);
      const dist = Math.hypot(dx, dy, dz);
      return { target: new THREE.Vector3(...vp.worldLook), az, el, dist, fov: EYE_FOV };
    }
    const l = flat.layout;
    return fitBoxView(
      new THREE.Box3(
        new THREE.Vector3(mmToMeters(l.x + room.rect.x), floor * floorH, mmToMeters(l.y + room.rect.y)),
        new THREE.Vector3(mmToMeters(l.x + room.rect.x + room.rect.width), floor * floorH + 2.4, mmToMeters(l.y + room.rect.y + room.rect.height)),
      ),
      -0.45,
      0.7,
      1.12,
      EYE_FOV,
    );
  }

  function flyTo(view, duration = 650) {
    if (reduceMotion) duration = 0;
    if (duration === 0) {
      tween.active = false;
      cam.target.copy(view.target);
      cam.az = view.az;
      cam.el = view.el;
      cam.dist = view.dist;
      cam.fov = view.fov ?? OVERVIEW_FOV;
      applyCamera();
      requestRender();
      emitHudUpdate();
      return;
    }
    tween.from = { target: cam.target.clone(), az: cam.az, el: cam.el, dist: cam.dist, fov: cam.fov };
    tween.to = { target: view.target.clone(), az: view.az, el: view.el, dist: view.dist, fov: view.fov ?? OVERVIEW_FOV };
    tween.start = performance.now();
    tween.duration = duration;
    tween.active = true;
  }

  // ---------- HUD Projection (Compass + Live Scale Bar + 3D Flat Pins) ----------
  const projVec = new THREE.Vector3();
  const dirVec = new THREE.Vector3();

  function emitHudUpdate() {
    if (!onHudUpdate) return;
    const width = container.clientWidth || 1;
    const height = container.clientHeight || 1;
    camera.getWorldDirection(dirVec);
    const bearingDeg = (Math.atan2(-dirVec.x, -dirVec.z) * 180) / Math.PI;
    const compassDeg = bearingDeg + northDeg;

    const targetDist = walk ? 3.2 : Math.max(2, camera.position.distanceTo(cam.target));
    const metersPerPx = (2 * targetDist * Math.tan(((camera.fov * Math.PI) / 180) / 2)) / Math.max(1, height);
    const scaleMeters = [1, 2, 5, 10, 20, 50, 100, 200].find((m) => m / metersPerPx >= 52) ?? 200;
    const scalePx = Math.round(scaleMeters / metersPerPx);

    let flatPins = [];
    if (state.mode === 'one-floor' && !walk) {
      camera.updateMatrixWorld();
      flatPins = project.flats
        .filter((f) => tower.flatsPerFloor.includes(f.id) && f.layout)
        .map((f) => {
          const l = f.layout;
          projVec.set(
            mmToMeters(l.x + l.width / 2),
            activeFloor * floorH + ceilingM + 0.55,
            mmToMeters(l.y + l.depth / 2),
          ).project(camera);
          const visible = projVec.z > -1 && projVec.z < 1 && Math.abs(projVec.x) <= 1.05 && Math.abs(projVec.y) <= 1.05;
          return {
            id: f.id,
            x: (projVec.x * 0.5 + 0.5) * width,
            y: (-projVec.y * 0.5 + 0.5) * height,
            visible,
            active: f.id === activeFlatId,
          };
        });
    }

    onHudUpdate({ compassDeg, scaleMeters, scalePx, flatPins });
  }

  function emitWalkState() {
    if (!onWalkUpdate) return;
    if (!walk) {
      onWalkUpdate(null);
      return;
    }
    const flat = project.flats.find((item) => item.id === activeFlatId);
    const grid = getNavGrid(flat);
    const currentRoom = flat?.rooms ? roomAtLocalPoint(flat.rooms, walk.lx, walk.lz) : null;
    onWalkUpdate({
      lx: walk.lx,
      lz: walk.lz,
      yaw: walk.yaw,
      roomId: currentRoom?.id ?? null,
      grid,
      rooms: flat?.rooms ?? [],
      furnished,
    });
  }

  // ---------- Render Loop (Strict active-only stepping; zero idle GPU work) ----------
  let needsRender = true;
  let raf = 0;
  let lastFrameTime = performance.now();
  const keys = new Set();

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
    emitHudUpdate();
    window.clearTimeout(refitTimer);
    refitTimer = window.setTimeout(() => {
      if (walk) return;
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

  function stepWalk(dt) {
    if (state.mode !== 'walk' || !walk) return false;
    const flat = project.flats.find((item) => item.id === activeFlatId);
    const grid = getNavGrid(flat);

    // Cancel auto-path if user uses manual keys or thumbstick
    const manualFwd = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0) + stick.y;
    const manualStrafe = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0) + stick.x;
    if (Math.hypot(manualFwd, manualStrafe) > 0.14) walk.path = [];

    let moved = false;
    if (walk.path && walk.path.length) {
      const targetPt = walk.path[0];
      const dx = targetPt[0] - walk.lx;
      const dz = targetPt[1] - walk.lz;
      const dist = Math.hypot(dx, dz);
      const speed = 2.4 * dt;
      if (dist <= speed) {
        walk.lx = targetPt[0];
        walk.lz = targetPt[1];
        walk.path.shift();
        if (!walk.path.length && walk.endYaw != null) walk.yaw = walk.endYaw;
      } else {
        walk.lx += (dx / dist) * speed;
        walk.lz += (dz / dist) * speed;
        const desiredYaw = Math.atan2(dx, dz);
        const diff = Math.atan2(Math.sin(desiredYaw - walk.yaw), Math.cos(desiredYaw - walk.yaw));
        walk.yaw += diff * Math.min(1, dt * 8);
      }
      moved = true;
    } else if (Math.hypot(manualFwd, manualStrafe) > 0.14) {
      const len = Math.max(1, Math.hypot(manualFwd, manualStrafe));
      const fNorm = manualFwd / len;
      const sNorm = manualStrafe / len;
      const speed = 2.2 * dt;
      const fx = Math.sin(walk.yaw);
      const fz = Math.cos(walk.yaw);
      const rx = -fz;
      const rz = fx;
      const dx = (fx * fNorm + rx * sNorm) * speed;
      const dz = (fz * fNorm + rz * sNorm) * speed;
      if (grid) {
        const next = slideStep(grid, walk.lx, walk.lz, dx, dz, { furnished, radius: 0.22 });
        if (Math.hypot(next.x - walk.lx, next.z - walk.lz) > 1e-4) {
          walk.lx = next.x;
          walk.lz = next.z;
          moved = true;
        }
      } else {
        walk.lx += dx;
        walk.lz += dz;
        moved = true;
      }
    }

    if (moved) {
      syncWalkCamera();
      emitHudUpdate();
      emitWalkState();
      return true;
    }
    return false;
  }

  function loop(now) {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
    lastFrameTime = now;

    if (tween.active) {
      const t = Math.min(1, (now - tween.start) / tween.duration);
      const k = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      cam.target.lerpVectors(tween.from.target, tween.to.target, k);
      cam.az = tween.from.az + (tween.to.az - tween.from.az) * k;
      cam.el = tween.from.el + (tween.to.el - tween.from.el) * k;
      cam.dist = tween.from.dist + (tween.to.dist - tween.from.dist) * k;
      cam.fov = tween.from.fov + ((tween.to.fov ?? OVERVIEW_FOV) - tween.from.fov) * k;
      applyCamera();
      emitHudUpdate();
      needsRender = true;
      if (t >= 1) tween.active = false;
    }

    if (stepWalk(dt)) needsRender = true;

    if (!needsRender) return;
    needsRender = false;
    renderer.render(scene, camera);
  }
  raf = requestAnimationFrame(loop);
  applyCamera();

  // ---------- Continuous Sunrise-to-Dusk Solar Control ----------
  let lastShadowUpdate = 0;
  function setSolarMinutes(minutes, { immediate = false } = {}) {
    const env = solarEnvironment(minutes, northDeg);
    const radius = Math.max(30, shadowSpan * 1.4);
    sun.position.set(env.dirX * radius, Math.max(4, env.dirY * radius), env.dirZ * radius);
    sun.color.setHex(env.sunColor);
    sun.intensity = env.sunIntensity;
    hemi.color.setHex(env.hemiSky);
    hemi.groundColor.setHex(env.hemiGround);
    hemi.intensity = env.hemiIntensity;
    renderer.toneMappingExposure = env.exposure;
    container.style.background = env.skyCss;

    const insideMode = state.mode === 'one-floor' || state.mode === 'flat' || state.mode === 'walk';
    interiorFill.intensity = insideMode ? 0.38 + env.lampStrength * 0.25 : 0;
    const lampBoost = insideMode ? env.lampStrength : env.duskFactor * 0.65;
    lampMat.emissiveIntensity = lampBoost * 2.2;
    interiorLampLight.intensity = insideMode ? lampBoost * 1.8 : 0;

    const now = performance.now();
    if (immediate || now - lastShadowUpdate > 40) {
      renderer.shadowMap.needsUpdate = true;
      lastShadowUpdate = now;
    }
    requestRender();
    return env;
  }

  function setSun(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return setSolarMinutes(value, { immediate: true });
    return setSolarMinutes(value === 'evening' ? SUN_EVENING_MINUTES : SUN_DAY_MINUTES, { immediate: true });
  }
  setSolarMinutes(state.sunMinutes ?? (state.sun === 'evening' ? SUN_EVENING_MINUTES : SUN_DAY_MINUTES), { immediate: true });

  // ---------- Pointer Orbit & Tap Picking ----------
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
      const [a, b] = [...pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (drag?.pinch && !walk) {
        cam.dist = clamp(cam.dist * (drag.pinch / Math.max(1, distance)), 2.2, 220);
        applyCamera();
        emitHudUpdate();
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

    if (walk) {
      walk.yaw -= dx * 0.0055;
      walk.pitch = clamp(walk.pitch - dy * 0.0042, -0.95, 0.9);
      syncWalkCamera();
      emitHudUpdate();
      emitWalkState();
      requestRender();
      return;
    }
    cam.az -= dx * 0.006;
    cam.el = clamp(cam.el + dy * 0.005, 0.14, 1.38);
    applyCamera();
    emitHudUpdate();
    requestRender();
  });

  function endPointer(event) {
    pointers.delete(event.pointerId);
    if (pointers.size === 0 && drag && !drag.pinch && drag.moved < 8 && !walk) {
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
    if (walk) return;
    event.preventDefault();
    cam.dist = clamp(cam.dist * Math.exp(event.deltaY * 0.0011), 2.2, 220);
    applyCamera();
    emitHudUpdate();
    requestRender();
  }, { passive: false });

  function onKeyDown(event) {
    if (state.mode !== 'walk') return;
    const tag = event.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    keys.add(event.key.toLowerCase());
  }
  function onKeyUp(event) {
    keys.delete(event.key.toLowerCase());
  }
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  // ---------- Walk Entry & Minimap Room Navigation ----------
  function startWalkAtRoom(flat, preferredRoomId = null) {
    const grid = getNavGrid(flat);
    const room = (preferredRoomId && flat.rooms?.find((r) => r.id === preferredRoomId))
      ?? primaryWalkRoom(flat.rooms);
    if (grid && room) {
      const vp = bestRoomViewpoint(grid, room, { furnished, eyeY: activeFloor * floorH + 1.55 });
      walk = {
        lx: vp.localEye[0],
        lz: vp.localEye[2],
        yaw: vp.yaw,
        pitch: -0.05,
        look: new THREE.Vector3(),
        path: [],
        endYaw: null,
      };
    } else {
      const l = flat.layout;
      walk = {
        lx: mmToMeters(l.width / 2),
        lz: mmToMeters(l.depth / 2),
        yaw: 0,
        pitch: -0.05,
        look: new THREE.Vector3(),
        path: [],
        endYaw: null,
      };
    }
    tween.active = false;
    applyCamera();
    emitHudUpdate();
    emitWalkState();
    requestRender();
  }

  function walkToRoom(roomId) {
    const flat = project.flats.find((item) => item.id === activeFlatId);
    const room = flat?.rooms?.find((item) => item.id === roomId);
    if (!flat || !room) return;
    const grid = getNavGrid(flat);
    if (!walk || !grid) {
      flyTo(roomView(room, flat, activeFloor));
      return;
    }
    const vp = bestRoomViewpoint(grid, room, { furnished, eyeY: activeFloor * floorH + 1.55 });
    const path = findWalkPath(grid, walk.lx, walk.lz, vp.localEye[0], vp.localEye[2], { furnished });
    if (path && path.length && path.length <= 80) {
      walk.path = path;
      walk.endYaw = vp.yaw;
      requestRender();
    } else {
      // Disconnected balcony/bath without traced doorway: smoothly place at room's best vantage.
      walk.lx = vp.localEye[0];
      walk.lz = vp.localEye[2];
      walk.yaw = vp.yaw;
      walk.pitch = -0.05;
      walk.path = [];
      syncWalkCamera();
      emitHudUpdate();
      emitWalkState();
      requestRender();
    }
  }

  // ---------- Modes ----------
  function syncSliceVisibility(mode) {
    const oneFloor = mode === 'one-floor' || mode === 'flat' || mode === 'walk';
    floorGroups.forEach((group, index) => {
      group.visible = mode === 'building' || mode === 'explode' || mode === 'nearby' || index === activeFloor;
      group.position.y = mode === 'explode' ? index * 1.1 : 0;
      group.traverse((node) => {
        // Keep the sliced active floor's outer facade/balconies visible in One-floor cutaway
        if (node.userData?.shell) node.visible = !oneFloor || index === activeFloor;
      });
    });
    if (coreMesh) coreMesh.visible = !oneFloor && mode !== 'explode';
    for (const column of columns) column.visible = !oneFloor && mode !== 'explode';
    for (const footprint of footprintMeshes) footprint.visible = !oneFloor;

    activeGroup.visible = oneFloor;
    activeGroup.position.y = activeFloor * floorH;
    context.visible = mode === 'nearby';
    const outside = mode === 'building' || mode === 'nearby';
    siteGroup.visible = outside;
    plinth.visible = !outside;
    roofGroup.visible = outside;
    scene.fog = outside ? siteFog : null;
  }

  function setMode(mode) {
    walk = null;
    stick.x = 0;
    stick.y = 0;
    emitWalkState();

    const flat = project.flats.find((item) => item.id === activeFlatId);
    syncSliceVisibility(mode);
    rebuildOutline();
    setSolarMinutes(state.sunMinutes ?? (state.sun === 'evening' ? SUN_EVENING_MINUTES : SUN_DAY_MINUTES), { immediate: true });

    if (mode === 'walk' && flat) {
      startWalkAtRoom(flat, state.roomId);
      return;
    }
    if (mode === 'building') flyTo(buildingView());
    else if (mode === 'explode') {
      flyTo({
        target: new THREE.Vector3(plateW / 2, (floors * (floorH + 1.1)) / 2, plateD / 2),
        az: -1.25,
        el: 0.28,
        dist: framing(plateW, plateD, -1.25, 0.28, 1.2, floors * (floorH + 1.1)),
        fov: OVERVIEW_FOV,
      });
    } else if (mode === 'nearby') {
      context.visible = true;
      flyTo({
        target: new THREE.Vector3(plateW / 2, totalH * 0.35, plateD / 2),
        az: -0.7,
        el: 0.65,
        dist: fitDistance(plateW * 1.9, plateD * 1.9, 1.5),
        fov: OVERVIEW_FOV,
      });
    } else if (mode === 'flat' && flat) {
      flyTo(flatView(flat, activeFloor));
    } else {
      flyTo(floorView(activeFloor));
    }
    requestRender();
    emitHudUpdate();
  }

  function showFloor(floor) {
    activeFloor = floor;
    activeGroup.position.y = floor * floorH;
    syncSliceVisibility(state.mode);
    rebuildActiveFloor();
    rebuildOutline();
    if (walk) {
      const flat = project.flats.find((item) => item.id === activeFlatId);
      if (flat) startWalkAtRoom(flat, state.roomId);
    } else {
      flyTo(floorView(floor));
    }
  }

  rebuildActiveFloor();
  applyCamera();
  window.__projectScene = { scene, camera, renderer, towerGroup, activeGroup, quality };

  return {
    element: canvas,
    setMode,
    showFloor,
    refresh() {
      rebuildActiveFloor();
      rebuildOutline();
      if (walk) {
        const flat = project.flats.find((item) => item.id === activeFlatId);
        if (flat?.rooms?.length) emitWalkState();
      }
      emitHudUpdate();
      requestRender();
    },
    refreshActiveOnly(flatId = activeFlatId) {
      rebuildActiveFloor(flatId);
      rebuildOutline();
      emitHudUpdate();
      requestRender();
    },
    setFlat(flatId, { preserveWalk = false } = {}) {
      activeFlatId = flatId;
      const flat = project.flats.find((item) => item.id === flatId);
      if (walk && preserveWalk && flat) {
        startWalkAtRoom(flat, null);
      } else if (flat && !walk) {
        flyTo(flatView(flat, activeFloor));
      }
      rebuildOutline();
      emitHudUpdate();
      requestRender();
    },
    setRoom(roomId) {
      const flat = project.flats.find((item) => item.id === activeFlatId);
      const room = flat?.rooms?.find((item) => item.id === roomId);
      if (!flat || !room) return;
      if (walk) walkToRoom(roomId);
      else flyTo(roomView(room, flat, activeFloor));
    },
    setStick(x, y) {
      stick.x = x;
      stick.y = y;
      requestRender();
    },
    setFurnished,
    buildingView() {
      walk = null;
      emitWalkState();
      applyCamera();
      flyTo(buildingView());
    },
    setSun,
    setSolarMinutes,
    resize,
    requestRender,
    dispose() {
      cancelAnimationFrame(raf);
      window.clearTimeout(refitTimer);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      ro.disconnect();
      signTex?.dispose?.();
      outlineMat.dispose();
      lampMat.dispose();
      lib.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      scene.clear();
    },
    get floor() { return activeFloor; },
    get flatId() { return activeFlatId; },
  };
}
