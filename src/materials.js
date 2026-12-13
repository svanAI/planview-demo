// Shared procedural PBR swatches, contact AO decals, device-tiering, and
// one-shot PMREM environment lighting (<1.5 MB VRAM, zero external GLB waits).

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export function detectQualityTier() {
  const mem = Number(navigator.deviceMemory ?? 4);
  const cores = Number(navigator.hardwareConcurrency ?? 4);
  const saveData = Boolean(navigator.connection?.saveData);
  const coarse = Boolean(window.matchMedia?.('(pointer: coarse)').matches);
  const nativeDpr = window.devicePixelRatio || 1;
  const calm = saveData || mem <= 2 || cores <= 2;

  return {
    tier: calm ? 'calm' : 'standard',
    dprCap: calm ? 1.2 : coarse ? 1.5 : 2,
    // Disable full-screen MSAA on dense coarse-pointer screens to halve mobile fill-rate cost.
    antialias: !calm && !(coarse && nativeDpr >= 2),
    shadowMapSize: calm || coarse ? 1024 : 2048,
    reduceMotion: Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches),
  };
}

const PALETTES = [
  {
    name: 'warm-limestone',
    stone: 0xf2e8d5,
    stoneDark: 0xe4d6bf,
    accent: 0x9d6a44,
    slat: 0x7c583b,
    metal: 0x524438,
    glass: 0x4a5f63,
    rail: 0x9db3b7,
    canopy: 0xd9c9ad,
    signBg: '#efe5d3',
    signInk: '#4d3e30',
    balconySides: 'x',
  },
  {
    name: 'sandstone-charcoal',
    stone: 0xefe8dc,
    stoneDark: 0xddd3c1,
    accent: 0x78624f,
    slat: 0x5c493a,
    metal: 0x3b3f44,
    glass: 0x425660,
    rail: 0x95acb3,
    canopy: 0xd5cbb8,
    signBg: '#3a3c40',
    signInk: '#f4efe6',
    balconySides: 'both',
  },
  {
    name: 'travertine-sage',
    stone: 0xf0ede6,
    stoneDark: 0xdde0d6,
    accent: 0x6c806f,
    slat: 0x7a6650,
    metal: 0x4a504b,
    glass: 0x496162,
    rail: 0x9eb5b2,
    canopy: 0xd7dbd0,
    signBg: '#e4e7de',
    signInk: '#354139',
    balconySides: 'x',
  },
  {
    name: 'terracotta-ivory',
    stone: 0xf4ece0,
    stoneDark: 0xe6d7c4,
    accent: 0xa65a3e,
    slat: 0x7a533c,
    metal: 0x4c4036,
    glass: 0x4c5d63,
    rail: 0xa3b7bc,
    canopy: 0xdecbb5,
    signBg: '#f4ece0',
    signInk: '#7c3f29',
    balconySides: 'z',
  },
  {
    name: 'pearl-walnut',
    stone: 0xeeefed,
    stoneDark: 0xdcdfdc,
    accent: 0x6e523c,
    slat: 0x574131,
    metal: 0x3d4249,
    glass: 0x415564,
    rail: 0x9ab0ba,
    canopy: 0xd7dbd9,
    signBg: '#41464c',
    signInk: '#f4f0e9',
    balconySides: 'both',
  },
];

export function projectFacadePalette(slug = '') {
  let h = 2166136261;
  for (let i = 0; i < slug.length; i += 1) {
    h ^= slug.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return PALETTES[(h >>> 0) % PALETTES.length];
}

function seededRand(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvasTexture(size, drawFn, { repeat = [1, 1], colorSpace = THREE.SRGBColorSpace, alpha = false } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { alpha });
  drawFn(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = colorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.needsUpdate = true;
  return tex;
}

export function createMaterialLibrary(renderer) {
  const disposables = [];
  const track = (item) => {
    if (item) disposables.push(item);
    return item;
  };

  // 1. Plaster / architectural concrete grain (256x256 POT)
  const plaster = track(makeCanvasTexture(256, (ctx, s) => {
    const rng = seededRand(101);
    ctx.fillStyle = '#f6f3ed';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 4200; i += 1) {
      const v = 236 + Math.floor(rng() * 18);
      ctx.fillStyle = `rgb(${v},${v - 2},${v - 5})`;
      ctx.fillRect(rng() * s, rng() * s, 1 + rng() * 3, 1 + rng() * 2);
    }
    ctx.strokeStyle = 'rgba(180,168,148,0.14)';
    ctx.lineWidth = 1;
    for (let y = 64; y < s; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(s, y);
      ctx.stroke();
    }
  }, { repeat: [2, 2] }));

  // 2. Warm oak timber grain (256x256 POT)
  const wood = track(makeCanvasTexture(256, (ctx, s) => {
    const rng = seededRand(202);
    ctx.fillStyle = '#e7dcc8';
    ctx.fillRect(0, 0, s, s);
    const planks = 4;
    const pw = s / planks;
    for (let p = 0; p < planks; p += 1) {
      const shade = 222 + Math.floor(rng() * 18);
      ctx.fillStyle = `rgb(${shade},${Math.round(shade * 0.94)},${Math.round(shade * 0.84)})`;
      ctx.fillRect(p * pw, 0, pw, s);
      for (let g = 0; g < 18; g += 1) {
        const x = p * pw + rng() * pw;
        ctx.fillStyle = `rgba(120,90,56,${0.05 + rng() * 0.08})`;
        ctx.fillRect(x, 0, 1 + rng() * 1.5, s);
      }
      ctx.fillStyle = 'rgba(92,70,46,0.28)';
      ctx.fillRect(p * pw, 0, 1, s);
    }
    ctx.fillRect(0, 128, s, 1);
  }, { repeat: [2, 2] }));

  // 3. Crisp stone / porcelain floor tile grid (256x256 POT)
  const tile = track(makeCanvasTexture(256, (ctx, s) => {
    const rng = seededRand(303);
    ctx.fillStyle = '#f2ede3';
    ctx.fillRect(0, 0, s, s);
    const step = 64;
    for (let gy = 0; gy < s; gy += step) {
      for (let gx = 0; gx < s; gx += step) {
        const tone = 240 + Math.floor(rng() * 11);
        ctx.fillStyle = `rgb(${tone},${tone - 3},${tone - 9})`;
        ctx.fillRect(gx + 1, gy + 1, step - 2, step - 2);
      }
    }
    ctx.fillStyle = 'rgba(138,125,105,0.24)';
    for (let i = 0; i < s; i += step) {
      ctx.fillRect(i, 0, 1, s);
      ctx.fillRect(0, i, s, 1);
    }
  }, { repeat: [4, 4] }));

  // 4. Vertical fluted timber slats for accent headboard & TV panels (256x256 POT)
  const slats = track(makeCanvasTexture(256, (ctx, s) => {
    const step = 16;
    for (let x = 0; x < s; x += step) {
      ctx.fillStyle = '#b98b60';
      ctx.fillRect(x, 0, step - 4, s);
      ctx.fillStyle = '#d3a77d';
      ctx.fillRect(x + 2, 0, 4, s);
      ctx.fillStyle = '#4f3825';
      ctx.fillRect(x + step - 4, 0, 4, s);
    }
  }, { repeat: [2, 1] }));

  // 5. Road tarmac & sidewalk speckle (256x256 POT)
  const asphalt = track(makeCanvasTexture(256, (ctx, s) => {
    const rng = seededRand(404);
    ctx.fillStyle = '#d8d8d6';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 6000; i += 1) {
      const c = 188 + Math.floor(rng() * 52);
      ctx.fillStyle = `rgb(${c},${c},${c - 2})`;
      ctx.fillRect(rng() * s, rng() * s, 1.5, 1.5);
    }
  }, { repeat: [6, 2] }));

  // 6. Soft radial contact AO decal under furniture & parked cars (64x64 POT RGBA)
  const contactAo = track(makeCanvasTexture(64, (ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, s * 0.12, s / 2, s / 2, s * 0.5);
    g.addColorStop(0, 'rgba(26, 20, 14, 0.34)');
    g.addColorStop(0.55, 'rgba(26, 20, 14, 0.16)');
    g.addColorStop(1, 'rgba(26, 20, 14, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  }, { repeat: [1, 1], alpha: true }));
  contactAo.wrapS = THREE.ClampToEdgeWrapping;
  contactAo.wrapT = THREE.ClampToEdgeWrapping;

  const contactMat = track(new THREE.MeshBasicMaterial({
    map: contactAo,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  }));

  // 7. One-shot PMREM environment baking (immediately disposed cleanly)
  let envMap = null;
  if (renderer) {
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      const target = pmrem.fromScene(roomEnv, 0.04);
      track(target);
      envMap = target.texture;
      roomEnv.dispose();
      pmrem.dispose();
    } catch {
      envMap = null;
    }
  }

  const matCache = new Map();
  function mat(color, extra = {}) {
    const key = `${color}:${JSON.stringify(extra, (k, v) => (v?.isTexture ? v.uuid : v))}`;
    if (!matCache.has(key)) {
      const material = new THREE.MeshStandardMaterial({
        color,
        roughness: 0.92,
        metalness: 0,
        envMapIntensity: extra.envMapIntensity ?? (extra.metalness > 0.15 || extra.roughness < 0.35 ? 0.9 : 0.22),
        ...extra,
      });
      track(material);
      matCache.set(key, material);
    }
    return matCache.get(key);
  }

  return {
    textures: { plaster, wood, tile, slats, asphalt, contactAo },
    contactMat,
    envMap,
    mat,
    contactShadow(w, d, y = 0.004) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), contactMat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = y;
      mesh.renderOrder = 1;
      return mesh;
    },
    async wireKtx2Floor(materials, requestRender) {
      try {
        const floorUrl = new URL('../assets/floor.ktx2', import.meta.url);
        const basisUrl = new URL('../vendor/basis/', import.meta.url);
        const head = await fetch(floorUrl, { method: 'HEAD' });
        if (!head.ok) return;
        const { KTX2Loader } = await import('three/addons/loaders/KTX2Loader.js');
        const loader = new KTX2Loader().setTranscoderPath(basisUrl.href).detectSupport(renderer);
        const tex = track(await loader.loadAsync(floorUrl.href));
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(5, 5);
        for (const m of materials) {
          m.map = tex;
          m.needsUpdate = true;
        }
        window.__planviewFloorTexture = 'ktx2';
        requestRender?.();
      } catch {
        // Procedural tile texture remains crisp even offline.
      }
    },
    dispose() {
      for (const item of disposables) item.dispose?.();
      matCache.clear();
    },
  };
}
