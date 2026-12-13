// Pure 2D spatial navigation engine derived directly from a Flat Spec:
// builds wall + furnishing occupancy grids, scores 36-ray eye-level camera
// viewpoints (never staring into a partition wall), slides smoothly along walls,
// and computes A* walk paths for interactive minimap room jumps.

import { mmToMeters, OPENING_DEFAULTS, wallSpanFor } from '@planview/spec';

/**
 * Derive furniture & permanent fixture footprints matching `furnishRoom()` in
 * scene.js so collision & Walk Minimap reflect where beds, sofas, counters and
 * bathrooms actually sit inside the flat (coordinates in flat-local meters).
 */
export function extractFurnitureBoxes(rooms) {
  const boxes = [];
  const inset = 0.18;
  const push = (lx, lz, sx, sz, fixed = false, roomId = '') => {
    boxes.push({
      minX: lx - sx / 2,
      maxX: lx + sx / 2,
      minZ: lz - sz / 2,
      maxZ: lz + sz / 2,
      fixed,
      roomId,
    });
  };

  for (const room of rooms ?? []) {
    const w = mmToMeters(room.rect.width);
    const d = mmToMeters(room.rect.height);
    const cx = mmToMeters(room.rect.x + room.rect.width / 2);
    const cz = mmToMeters(room.rect.y + room.rect.height / 2);

    switch (room.kind) {
      case 'living': {
        const sofaW = Math.min(2.5, Math.max(1.4, w - 1.6));
        const sofaZ = -d / 2 + inset + 0.42;
        push(cx, cz + sofaZ, sofaW, 0.85, false, room.id);
        push(cx, cz + 0.34, Math.min(1.25, w * 0.4), 0.62, false, room.id);
        push(cx, cz + d / 2 - inset - 0.22, Math.min(1.6, w * 0.5), 0.4, false, room.id);
        break;
      }
      case 'dining': {
        const tableW = Math.min(1.6, w - 0.9);
        const tableD = Math.min(0.95, d - 0.9);
        push(cx, cz, tableW + 0.35, tableD + 0.35, false, room.id);
        push(cx - w / 2 + inset + 0.22, cz, 0.36, Math.min(1.1, d * 0.5), false, room.id);
        break;
      }
      case 'kitchen': {
        const run = Math.min(w - 0.3, 3.2);
        push(cx, cz - d / 2 + inset + 0.3, run, 0.62, true, room.id);
        push(cx + w / 2 - inset - 0.34, cz + d / 2 - inset - 0.42, 0.66, 0.66, true, room.id);
        break;
      }
      case 'bedroom': {
        const bedW = Math.min(1.66, w - 0.8);
        const bedL = Math.min(2.1, d - 0.7);
        const bedZ = -d / 2 + inset + 0.06;
        push(cx, cz + bedZ + bedL / 2, bedW, bedL, false, room.id);
        push(cx - bedW / 2 - 0.24, cz + bedZ + 0.28, 0.42, 0.42, false, room.id);
        push(cx + bedW / 2 + 0.24, cz + bedZ + 0.28, 0.42, 0.42, false, room.id);
        const wardrobeW = Math.min(1.6, Math.max(0.8, w - bedW - 1.0));
        if (wardrobeW > 0.7) push(cx + w / 2 - inset - 0.32, cz + 0.1, 0.62, wardrobeW, false, room.id);
        break;
      }
      case 'bath': {
        push(cx, cz - d / 2 + inset + 0.28, Math.min(0.9, w * 0.6), 0.5, true, room.id);
        push(cx, cz + d / 2 - inset - 0.36, 0.4, 0.62, true, room.id);
        break;
      }
      case 'balcony': {
        push(cx - w / 4, cz, 0.46, 0.46, false, room.id);
        push(cx + w / 4, cz, 0.46, 0.46, false, room.id);
        break;
      }
      default:
        break;
    }
  }
  return boxes;
}

/** Extract solid wall segments with doorway gaps carved out, in flat-local meters. */
export function extractWallBoxes(flat, defaultCeilingMm = 3000) {
  const horizontal = new Map();
  const vertical = new Map();
  const pushLine = (map, fixed, start, end, room) => {
    if (!map.has(fixed)) map.set(fixed, []);
    map.get(fixed).push({ start, end, kinds: new Set([room.kind]) });
  };
  for (const room of flat.rooms ?? []) {
    const { x, y, width, height } = room.rect;
    pushLine(horizontal, y, x, x + width, room);
    pushLine(horizontal, y + height, x, x + width, room);
    pushLine(vertical, x, y, y + height, room);
    pushLine(vertical, x + width, y, y + height, room);
  }

  const merge = (intervals) => {
    const sorted = [...intervals].sort((a, b) => a.start - b.start);
    const out = [];
    for (const item of sorted) {
      const last = out[out.length - 1];
      if (last && item.start <= last.end) {
        last.end = Math.max(last.end, item.end);
        for (const k of item.kinds) last.kinds.add(k);
      } else {
        out.push({ start: item.start, end: item.end, kinds: new Set(item.kinds), doors: [] });
      }
    }
    return out;
  };

  const hMerged = new Map([...horizontal].map(([f, iv]) => [f, merge(iv)]));
  const vMerged = new Map([...vertical].map(([f, iv]) => [f, merge(iv)]));
  const roomById = new Map((flat.rooms ?? []).map((r) => [r.id, r]));

  for (const opening of flat.openings ?? []) {
    if (opening.type !== 'door') continue;
    const room = roomById.get(opening.roomId);
    if (!room) continue;
    const span = wallSpanFor(room, opening.side, opening.offsetMm, opening.widthMm);
    const defaults = OPENING_DEFAULTS[opening.type] ?? OPENING_DEFAULTS.door;
    const widthMm = opening.widthMm ?? defaults.widthMm;
    const endMm = span.start + widthMm;
    const list = (span.horizontal ? hMerged : vMerged).get(span.fixed);
    if (!list) continue;
    for (const iv of list) {
      if (endMm > iv.start && span.start < iv.end) {
        iv.doors.push({ start: span.start, end: endMm });
      }
    }
  }

  const walls = [];
  const halfT = 0.06;
  const emit = (intervals, fixed, isH) => {
    for (const iv of intervals) {
      const doors = [...iv.doors].sort((a, b) => a.start - b.start);
      let cursor = iv.start;
      const pushSeg = (from, to) => {
        if (to - from < 20) return;
        const a = mmToMeters(from);
        const b = mmToMeters(to);
        const f = mmToMeters(fixed);
        if (isH) walls.push({ minX: a, maxX: b, minZ: f - halfT, maxZ: f + halfT });
        else walls.push({ minX: f - halfT, maxX: f + halfT, minZ: a, maxZ: b });
      };
      for (const door of doors) {
        const s = Math.max(door.start, iv.start);
        const e = Math.min(door.end, iv.end);
        if (s > cursor) pushSeg(cursor, s);
        cursor = Math.max(cursor, e);
      }
      if (cursor < iv.end) pushSeg(cursor, iv.end);
    }
  };

  for (const [fixed, ivs] of hMerged) emit(ivs, fixed, true);
  for (const [fixed, ivs] of vMerged) emit(ivs, fixed, false);
  return { walls, defaultCeilingMm };
}

/** Build a 2D occupancy grid for Walk collision and Minimap rendering (flat-local meters). */
export function buildFlatNavGrid(flat, { cell = 0.12, defaultCeilingMm = 3000 } = {}) {
  const rooms = flat.rooms ?? [];
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const room of rooms) {
    minX = Math.min(minX, mmToMeters(room.rect.x));
    minZ = Math.min(minZ, mmToMeters(room.rect.y));
    maxX = Math.max(maxX, mmToMeters(room.rect.x + room.rect.width));
    maxZ = Math.max(maxZ, mmToMeters(room.rect.y + room.rect.height));
  }
  if (!Number.isFinite(minX)) {
    minX = 0; minZ = 0; maxX = 4; maxZ = 4;
  }
  const pad = 0.25;
  const x0 = minX - pad;
  const z0 = minZ - pad;
  const w = Math.max(4, Math.ceil((maxX - minX + pad * 2) / cell));
  const h = Math.max(4, Math.ceil((maxZ - minZ + pad * 2) / cell));

  const free = new Uint8Array(w * h);
  const solid = new Uint8Array(w * h);
  const movable = new Uint8Array(w * h);
  const fixedObs = new Uint8Array(w * h);

  const paintBox = (arr, box, val = 1, expand = 0) => {
    const gx0 = Math.max(0, Math.floor((box.minX - expand - x0) / cell));
    const gx1 = Math.min(w - 1, Math.floor((box.maxX + expand - x0) / cell));
    const gz0 = Math.max(0, Math.floor((box.minZ - expand - z0) / cell));
    const gz1 = Math.min(h - 1, Math.floor((box.maxZ + expand - z0) / cell));
    for (let gz = gz0; gz <= gz1; gz += 1) {
      for (let gx = gx0; gx <= gx1; gx += 1) arr[gz * w + gx] = val;
    }
  };

  for (const room of rooms) {
    paintBox(free, {
      minX: mmToMeters(room.rect.x),
      maxX: mmToMeters(room.rect.x + room.rect.width),
      minZ: mmToMeters(room.rect.y),
      maxZ: mmToMeters(room.rect.y + room.rect.height),
    }, 1, 0);
  }

  const { walls } = extractWallBoxes(flat, defaultCeilingMm);
  for (const wall of walls) paintBox(solid, wall, 1, 0.02);

  const furnBoxes = extractFurnitureBoxes(rooms);
  for (const fb of furnBoxes) {
    paintBox(fb.fixed ? fixedObs : movable, fb, 1, 0.03);
  }

  const layout = flat.layout ?? { x: 0, y: 0, width: (maxX - minX) * 1000, depth: (maxZ - minZ) * 1000 };
  const originX = mmToMeters(layout.x ?? 0);
  const originZ = mmToMeters(layout.y ?? 0);

  // Fast wall clearance distance map (grid units converted to meters).
  const wallClear = new Float32Array(w * h).fill(99);
  for (let i = 0; i < w * h; i += 1) {
    if (!free[i] || solid[i]) wallClear[i] = 0;
  }
  const diag = Math.SQRT2;
  for (let gz = 0; gz < h; gz += 1) {
    for (let gx = 0; gx < w; gx += 1) {
      const idx = gz * w + gx;
      let d = wallClear[idx];
      if (gx > 0) d = Math.min(d, wallClear[idx - 1] + 1);
      if (gz > 0) {
        d = Math.min(d, wallClear[idx - w] + 1);
        if (gx > 0) d = Math.min(d, wallClear[idx - w - 1] + diag);
        if (gx < w - 1) d = Math.min(d, wallClear[idx - w + 1] + diag);
      }
      wallClear[idx] = d;
    }
  }
  for (let gz = h - 1; gz >= 0; gz -= 1) {
    for (let gx = w - 1; gx >= 0; gx -= 1) {
      const idx = gz * w + gx;
      let d = wallClear[idx];
      if (gx < w - 1) d = Math.min(d, wallClear[idx + 1] + 1);
      if (gz < h - 1) {
        d = Math.min(d, wallClear[idx + w] + 1);
        if (gx < w - 1) d = Math.min(d, wallClear[idx + w + 1] + diag);
        if (gx > 0) d = Math.min(d, wallClear[idx + w - 1] + diag);
      }
      wallClear[idx] = d;
    }
  }
  for (let i = 0; i < w * h; i += 1) {
    wallClear[i] *= cell;
  }

  return {
    x0,
    z0,
    cell,
    w,
    h,
    originX,
    originZ,
    minX,
    minZ,
    maxX,
    maxZ,
    free,
    solid,
    movable,
    fixedObs,
    walls,
    furnBoxes,
    wallClear,
  };
}

export function isCellPassable(grid, gx, gz, { furnished = true } = {}) {
  if (gx < 0 || gz < 0 || gx >= grid.w || gz >= grid.h) return false;
  const idx = gz * grid.w + gx;
  if (!grid.free[idx] || grid.solid[idx] || grid.fixedObs[idx]) return false;
  if (furnished && grid.movable[idx]) return false;
  return true;
}

export function canStand(grid, lx, lz, { radius = 0.2, furnished = true } = {}) {
  const probes = radius > 0.04
    ? [[0, 0], [radius, 0], [-radius, 0], [0, radius], [0, -radius], [radius * 0.7, radius * 0.7], [-radius * 0.7, radius * 0.7], [radius * 0.7, -radius * 0.7], [-radius * 0.7, -radius * 0.7]]
    : [[0, 0]];
  for (const [dx, dz] of probes) {
    const gx = Math.floor((lx + dx - grid.x0) / grid.cell);
    const gz = Math.floor((lz + dz - grid.z0) / grid.cell);
    if (!isCellPassable(grid, gx, gz, { furnished })) return false;
  }
  return true;
}

export function slideStep(grid, lx, lz, dx, dz, opts = {}) {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.05));
  const sx = dx / steps;
  const sz = dz / steps;
  let x = lx;
  let z = lz;
  for (let i = 0; i < steps; i += 1) {
    if (canStand(grid, x + sx, z + sz, opts)) {
      x += sx;
      z += sz;
    } else if (canStand(grid, x + sx, z, opts)) {
      x += sx;
    } else if (canStand(grid, x, z + sz, opts)) {
      z += sz;
    } else {
      break;
    }
  }
  return { x, z };
}

/**
 * Cast 36 visibility rays inside a room (replicating Visualised's z.F open-sightline
 * scoring) to pick an eye-level camera point with maximum wall clearance and longest
 * unobstructed sightline across the room (never facing inches from a partition).
 */
export function bestRoomViewpoint(grid, room, { furnished = true, eyeY = 1.55 } = {}) {
  const rx0 = mmToMeters(room.rect.x);
  const rz0 = mmToMeters(room.rect.y);
  const rx1 = mmToMeters(room.rect.x + room.rect.width);
  const rz1 = mmToMeters(room.rect.y + room.rect.height);
  const rcx = (rx0 + rx1) / 2;
  const rcz = (rz0 + rz1) / 2;

  const minClear = Math.min(0.45, Math.min(rx1 - rx0, rz1 - rz0) * 0.28);
  const candidates = [];
  const step = Math.max(1, Math.floor(0.24 / grid.cell));

  const gxMin = Math.max(0, Math.floor((rx0 - grid.x0) / grid.cell));
  const gxMax = Math.min(grid.w - 1, Math.floor((rx1 - grid.x0) / grid.cell));
  const gzMin = Math.max(0, Math.floor((rz0 - grid.z0) / grid.cell));
  const gzMax = Math.min(grid.h - 1, Math.floor((rz1 - grid.z0) / grid.cell));

  for (let gz = gzMin; gz <= gzMax; gz += step) {
    for (let gx = gxMin; gx <= gxMax; gx += step) {
      const idx = gz * grid.w + gx;
      if (!isCellPassable(grid, gx, gz, { furnished })) continue;
      const lx = grid.x0 + (gx + 0.5) * grid.cell;
      const lz = grid.z0 + (gz + 0.5) * grid.cell;
      if (lx < rx0 || lx > rx1 || lz < rz0 || lz > rz1) continue;
      if (!canStand(grid, lx, lz, { furnished, radius: 0.24 })) continue;
      const clr = grid.wallClear[idx];
      if (clr < minClear) continue;
      candidates.push({ lx, lz, clr });
    }
  }

  // Fallback to closest passable cell near room center if tight bath/balcony.
  if (!candidates.length) {
    let best = { lx: rcx, lz: rcz, distSq: Infinity };
    for (let gz = gzMin; gz <= gzMax; gz += 1) {
      for (let gx = gxMin; gx <= gxMax; gx += 1) {
        if (!isCellPassable(grid, gx, gz, { furnished })) continue;
        const lx = grid.x0 + (gx + 0.5) * grid.cell;
        const lz = grid.z0 + (gz + 0.5) * grid.cell;
        if (!canStand(grid, lx, lz, { furnished, radius: 0.2 })) continue;
        const d2 = (lx - rcx) ** 2 + (lz - rcz) ** 2;
        if (d2 < best.distSq) best = { lx, lz, distSq: d2 };
      }
    }
    candidates.push({ lx: best.lx, lz: best.lz, clr: 0.25 });
  }

  const rays = 36;
  const angles = Array.from({ length: rays }, (_, i) => (i / rays) * Math.PI * 2);
  let winner = { lx: candidates[0].lx, lz: candidates[0].lz, lookX: rcx, lookZ: rcz, score: -Infinity };

  // Prefer standing in clear space looking diagonally across room & open aisle.
  const stride = Math.max(1, Math.ceil(candidates.length / 64));
  for (let i = 0; i < candidates.length; i += stride) {
    const c = candidates[i];
    let bestAngle = 0;
    let bestReach = -Infinity;
    for (const ang of angles) {
      const dx = Math.sin(ang);
      const dz = Math.cos(ang);
      let reach = 0;
      let walkClear = 0;
      let hitFurn = 0;
      for (let d = grid.cell; d <= 7.5; d += grid.cell * 1.4) {
        const px = c.lx + dx * d;
        const pz = c.lz + dz * d;
        const gx = Math.floor((px - grid.x0) / grid.cell);
        const gz = Math.floor((pz - grid.z0) / grid.cell);
        if (gx < 0 || gz < 0 || gx >= grid.w || gz >= grid.h || grid.solid[gz * grid.w + gx] || !grid.free[gz * grid.w + gx]) {
          break;
        }
        reach = d;
        if (!walkClear && (!furnished || !grid.movable[gz * grid.w + gx])) {
          walkClear = d;
        }
        if (grid.movable[gz * grid.w + gx]) hitFurn += 0.12;
      }
      // Check immediate unobstructed forward step so Walk never spawns blocked.
      const canStepFwd = canStand(grid, c.lx + dx * 0.42, c.lz + dz * 0.42, { furnished, radius: 0.2 });
      const toCenterLen = Math.hypot(rcx - c.lx, rcz - c.lz) || 1;
      const dotCenter = ((rcx - c.lx) * dx + (rcz - c.lz) * dz) / toCenterLen;
      const viewScore = reach + c.clr * 1.1 + dotCenter * 0.8 + Math.min(0.5, hitFurn) + (canStepFwd ? 1.8 : -2.0);
      if (viewScore > bestReach) {
        bestReach = viewScore;
        bestAngle = ang;
      }
    }
    if (bestReach > winner.score) {
      const span = Math.min(3.2, Math.max(1.4, (rx1 - rx0 + rz1 - rz0) * 0.35));
      winner = {
        lx: c.lx,
        lz: c.lz,
        yaw: bestAngle,
        lookX: c.lx + Math.sin(bestAngle) * span,
        lookZ: c.lz + Math.cos(bestAngle) * span,
        score: bestReach,
      };
    }
  }

  return {
    localEye: [winner.lx, eyeY, winner.lz],
    localLook: [winner.lookX, 1.28, winner.lookZ],
    worldEye: [grid.originX + winner.lx, eyeY, grid.originZ + winner.lz],
    worldLook: [grid.originX + winner.lookX, 1.28, grid.originZ + winner.lookZ],
    yaw: winner.yaw ?? 0,
  };
}

/** Pick default entry room for Walk mode (prefer Living/Hall/Dining over Bath/Balcony). */
export function primaryWalkRoom(rooms) {
  if (!Array.isArray(rooms) || !rooms.length) return null;
  return rooms.find((r) => /living/i.test(r.kind))
    ?? rooms.find((r) => /dining|bedroom/i.test(r.kind))
    ?? rooms.find((r) => !/bath|balcony/i.test(r.kind))
    ?? rooms[0];
}

/** Find shortest walkable A* path inside a flat (local coordinates). Null if disconnected. */
export function findWalkPath(grid, startX, startZ, endX, endZ, { furnished = true } = {}) {
  const nearest = (px, pz) => {
    const gx0 = Math.floor((px - grid.x0) / grid.cell);
    const gz0 = Math.floor((pz - grid.z0) / grid.cell);
    if (isCellPassable(grid, gx0, gz0, { furnished })) return [gx0, gz0];
    let best = null;
    let bestD = Infinity;
    for (let r = 1; r <= 6; r += 1) {
      for (let dz = -r; dz <= r; dz += 1) {
        for (let dx = -r; dx <= r; dx += 1) {
          const gx = gx0 + dx;
          const gz = gz0 + dz;
          if (!isCellPassable(grid, gx, gz, { furnished })) continue;
          const d = dx * dx + dz * dz;
          if (d < bestD) { bestD = d; best = [gx, gz]; }
        }
      }
      if (best) return best;
    }
    return null;
  };

  const s = nearest(startX, startZ);
  const t = nearest(endX, endZ);
  if (!s || !t) return null;
  const startIdx = s[1] * grid.w + s[0];
  const goalIdx = t[1] * grid.w + t[0];
  if (startIdx === goalIdx) return [[endX, endZ]];

  const total = grid.w * grid.h;
  const gScore = new Float32Array(total).fill(Infinity);
  const parent = new Int32Array(total).fill(-1);
  const closed = new Uint8Array(total);
  const heap = [[0, startIdx]];
  gScore[startIdx] = 0;

  const dirs = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];

  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      while (true) {
        let best = i;
        const l = i * 2 + 1;
        const r = l + 1;
        if (l < heap.length && heap[l][0] < heap[best][0]) best = l;
        if (r < heap.length && heap[r][0] < heap[best][0]) best = r;
        if (best === i) break;
        [heap[i], heap[best]] = [heap[best], heap[i]];
        i = best;
      }
    }
    return top;
  };
  const push = (node) => {
    heap.push(node);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };

  let guard = 0;
  while (heap.length && guard < 12000) {
    guard += 1;
    const [, cur] = pop();
    if (cur === goalIdx) {
      const raw = [];
      let p = cur;
      while (p !== -1 && p !== startIdx) {
        const px = grid.x0 + ((p % grid.w) + 0.5) * grid.cell;
        const pz = grid.z0 + (Math.floor(p / grid.w) + 0.5) * grid.cell;
        raw.push([px, pz]);
        p = parent[p];
      }
      raw.reverse();
      // Decimate every 2nd cell for silky interpolation while preserving corners.
      const smooth = raw.filter((_, i) => i % 2 === 0 || i === raw.length - 1);
      if (smooth.length) smooth[smooth.length - 1] = [endX, endZ];
      return smooth;
    }
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % grid.w;
    const cz = Math.floor(cur / grid.w);
    for (const [dx, dz, cost] of dirs) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (!isCellPassable(grid, nx, nz, { furnished })) continue;
      if (dx && dz && (!isCellPassable(grid, cx + dx, cz, { furnished }) || !isCellPassable(grid, cx, cz + dz, { furnished }))) {
        continue;
      }
      const nIdx = nz * grid.w + nx;
      if (closed[nIdx]) continue;
      const ng = gScore[cur] + cost;
      if (ng < gScore[nIdx]) {
        gScore[nIdx] = ng;
        parent[nIdx] = cur;
        push([ng + Math.hypot(t[0] - nx, t[1] - nz), nIdx]);
      }
    }
  }
  return null;
}

/** Determine which Room currently holds local point `(lx, lz)`. */
export function roomAtLocalPoint(rooms, lx, lz) {
  for (const room of rooms ?? []) {
    const rx0 = mmToMeters(room.rect.x);
    const rz0 = mmToMeters(room.rect.y);
    const rx1 = mmToMeters(room.rect.x + room.rect.width);
    const rz1 = mmToMeters(room.rect.y + room.rect.height);
    if (lx >= rx0 && lx <= rx1 && lz >= rz0 && lz <= rz1) return room;
  }
  return null;
}
