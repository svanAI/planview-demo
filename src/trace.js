// The Trace tool: a brochure image becomes a valid Spec. Draw rooms with
// orthogonal snapping, type dimensions the way the brochure writes them
// (ft/in → integer millimetres), place openings, verify the north arrow, and
// save only through the shared validator.

import {
  SCHEMA_VERSION,
  ROOM_KINDS,
  assertValidSpec,
  SpecError,
  parseFtIn,
  formatFtIn,
  wallLengthFor,
  wallSpanFor,
} from '@planview/spec';
import { KIND_FILL_2D } from './room-kinds.js';
import { clamp } from './util.js';

const $ = (id) => document.getElementById(id);

const els = {
  canvas: $('traceCanvas'),
  wrap: $('canvasWrap'),
  empty: $('canvasEmpty'),
  scale: $('canvasScale'),
  status: $('traceStatus'),
  undoBtn: $('undoBtn'),
  loadExampleBtn: $('loadExampleBtn'),
  openSpecBtn: $('openSpecBtn'),
  specInput: $('specInput'),
  saveBtn: $('saveBtn'),
  saveBtnPanel: $('saveBtnPanel'),
  saveStatus: $('saveStatus'),
  imageInput: $('imageInput'),
  chooseImageBtn: $('chooseImageBtn'),
  imageName: $('imageName'),
  imageWidth: $('imageWidth'),
  projectName: $('projectName'),
  projectDeveloper: $('projectDeveloper'),
  projectSource: $('projectSource'),
  flatName: $('flatName'),
  flatId: $('flatId'),
  flatType: $('flatType'),
  flatArea: $('flatArea'),
  flatPosition: $('flatPosition'),
  defaultCeiling: $('defaultCeiling'),
  northDeg: $('northDeg'),
  northVerified: $('northVerified'),
  northWarn: $('northWarn'),
  roomCount: $('roomCount'),
  roomList: $('roomList'),
  roomEditor: $('roomEditor'),
  roomName: $('roomName'),
  roomKind: $('roomKind'),
  roomWidth: $('roomWidth'),
  roomHeight: $('roomHeight'),
  roomX: $('roomX'),
  roomY: $('roomY'),
  roomCeiling: $('roomCeiling'),
  deleteRoomBtn: $('deleteRoomBtn'),
  roomError: $('roomError'),
  openingSide: $('openingSide'),
  openingType: $('openingType'),
  openingOffset: $('openingOffset'),
  openingWidth: $('openingWidth'),
  openingHeight: $('openingHeight'),
  openingSill: $('openingSill'),
  addOpeningBtn: $('addOpeningBtn'),
  openingList: $('openingList'),
  openingError: $('openingError'),
};

const state = {
  project: { name: '', developer: '', source: '' },
  flat: { id: '', name: '', type: '', areaSqft: null, position: '' },
  orientation: { northDeg: 0, verified: false },
  defaultCeilingHeightMm: 2896,
  rooms: [],
  openings: [],
  selectedRoomId: null,
  image: null,
  imageName: '',
  imageWidthMm: 12192,
  view: { scale: 0.05, x: 60, y: 60 },
  undo: [],
  panning: false,
};

const ctx = els.canvas.getContext('2d');
const SNAP_PX = 12;
const MIN_ROOM_MM = 300;

// Declared before first render (render reads the live draft).
let draft = null;
let reference = null;

// ---------- lifecycle ----------

resizeCanvas();
wireInputs();
syncAll();
render();

window.addEventListener('resize', resizeCanvas);

function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = els.wrap.clientWidth || 1;
  const height = els.wrap.clientHeight || 1;
  els.canvas.width = Math.round(width * dpr);
  els.canvas.height = Math.round(height * dpr);
  els.canvas.dataset.dpr = String(dpr);
  render();
}

function wireInputs() {
  els.chooseImageBtn.addEventListener('click', () => els.imageInput.click());
  els.imageInput.addEventListener('change', loadImage);

  els.imageWidth.addEventListener('change', () => {
    const mm = readLength(els.imageWidth, state.imageWidthMm);
    if (mm == null) return;
    state.imageWidthMm = mm;
    els.imageWidth.value = formatFtIn(mm);
    render();
  });

  const textFields = [
    [els.projectName, 'project', 'name'],
    [els.projectDeveloper, 'project', 'developer'],
    [els.projectSource, 'project', 'source'],
    [els.flatName, 'flat', 'name'],
    [els.flatId, 'flat', 'id'],
    [els.flatType, 'flat', 'type'],
    [els.flatPosition, 'flat', 'position'],
  ];
  for (const [input, group, key] of textFields) {
    input.addEventListener('change', () => {
      state[group][key] = input.value.trim();
      syncStatus();
    });
  }
  els.flatArea.addEventListener('change', () => {
    const value = Number(els.flatArea.value);
    state.flat.areaSqft = Number.isFinite(value) && value > 0 ? value : null;
  });

  els.defaultCeiling.addEventListener('change', () => {
    const mm = readLength(els.defaultCeiling, state.defaultCeilingHeightMm);
    if (mm == null) return;
    state.defaultCeilingHeightMm = mm;
    els.defaultCeiling.value = formatFtIn(mm);
  });

  els.northDeg.addEventListener('change', () => {
    const value = Number(els.northDeg.value);
    state.orientation.northDeg = Number.isFinite(value) ? clamp(value, 0, 360) : 0;
    els.northDeg.value = String(state.orientation.northDeg);
  });
  els.northVerified.addEventListener('change', () => {
    state.orientation.verified = els.northVerified.checked;
    syncStatus();
  });

  els.undoBtn.addEventListener('click', undo);
  els.loadExampleBtn.addEventListener('click', loadExample);
  els.openSpecBtn.addEventListener('click', () => els.specInput.click());
  els.specInput.addEventListener('change', openSpecFile);
  els.saveBtn.addEventListener('click', save);
  els.saveBtnPanel.addEventListener('click', save);

  els.roomList.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-room-id]');
    if (!button) return;
    selectRoom(button.dataset.roomId);
  });

  els.roomName.addEventListener('change', () => {
    const room = selectedRoom();
    if (!room) return;
    const name = els.roomName.value.trim();
    if (!name) {
      showRoomError('A room needs a name — that name becomes its chip in the tour.');
      els.roomName.value = room.name;
      return;
    }
    mutate(() => {
      room.name = name;
    });
    syncPanel();
  });
  els.roomKind.addEventListener('change', () => {
    const room = selectedRoom();
    if (!room) return;
    mutate(() => {
      room.kind = els.roomKind.value;
    });
    render();
  });
  for (const [input, key] of [
    [els.roomWidth, 'width'],
    [els.roomHeight, 'height'],
    [els.roomX, 'x'],
    [els.roomY, 'y'],
  ]) {
    input.addEventListener('change', () => commitRoomMeasure(input, key));
  }
  els.roomCeiling.addEventListener('change', () => {
    const room = selectedRoom();
    if (!room) return;
    if (!els.roomCeiling.value.trim()) {
      mutate(() => {
        delete room.ceilingHeightMm;
      });
      return;
    }
    const mm = readLength(els.roomCeiling, room.ceilingHeightMm ?? state.defaultCeilingHeightMm);
    if (mm == null) return;
    mutate(() => {
      room.ceilingHeightMm = mm;
    });
    syncPanel();
  });
  els.deleteRoomBtn.addEventListener('click', deleteSelectedRoom);

  els.addOpeningBtn.addEventListener('click', addOpening);
  els.openingList.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-opening-id]');
    if (!button) return;
    mutate(() => {
      state.openings = state.openings.filter((opening) => opening.id !== button.dataset.openingId);
    });
    syncPanel();
  });

  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('keyup', (event) => {
    if (event.code === 'Space') setPanning(false);
  });

  // pointer interaction
  els.canvas.addEventListener('pointerdown', onPointerDown);
  els.canvas.addEventListener('pointermove', onPointerMove);
  els.canvas.addEventListener('pointerup', onPointerUp);
  els.canvas.addEventListener('pointercancel', onPointerUp);
  els.canvas.addEventListener('wheel', onWheel, { passive: false });
  els.canvas.addEventListener('contextmenu', (event) => event.preventDefault());
}

// ---------- view transform ----------

const toScreenX = (mm) => state.view.x + mm * state.view.scale;
const toScreenY = (mm) => state.view.y + mm * state.view.scale;
const toPlanX = (px) => (px - state.view.x) / state.view.scale;
const toPlanY = (py) => (py - state.view.y) / state.view.scale;

function pointerPos(event) {
  const rect = els.canvas.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

// ---------- pointer: draw / pan / select ----------

function onPointerDown(event) {
  els.canvas.setPointerCapture(event.pointerId);
  const { x, y } = pointerPos(event);
  const wantsPan = state.panning || event.button === 1 || event.button === 2 || event.altKey;
  if (wantsPan) {
    draft = { mode: 'pan', lastX: x, lastY: y };
    els.canvas.style.cursor = 'grabbing';
    return;
  }
  if (event.button !== 0) return;

  const plan = { x: toPlanX(x), y: toPlanY(y) };
  const hit = hitTestRoom(plan.x, plan.y);
  if (hit) {
    selectRoom(hit.id);
    return;
  }
  const snapped = snapPoint(plan.x, plan.y);
  draft = { mode: 'draw', start: snapped, current: snapped };
  render();
}

function onPointerMove(event) {
  if (!draft) return;
  const { x, y } = pointerPos(event);
  if (draft.mode === 'pan') {
    state.view.x += x - draft.lastX;
    state.view.y += y - draft.lastY;
    draft.lastX = x;
    draft.lastY = y;
    render();
    return;
  }
  if (draft.mode === 'draw') {
    reference = { x: toPlanX(x), y: toPlanY(y) };
    draft.current = snapPoint(reference.x, reference.y, draft.start);
    render();
  }
}

function onPointerUp(event) {
  if (!draft) return;
  if (draft.mode === 'draw') {
    const rect = normalizeRect(draft.start, draft.current);
    if (rect.width >= MIN_ROOM_MM && rect.height >= MIN_ROOM_MM) {
      addRoom(rect);
    }
  }
  draft = null;
  els.canvas.style.cursor = state.panning ? 'grab' : 'crosshair';
  render();
}

function onWheel(event) {
  event.preventDefault();
  const { x, y } = pointerPos(event);
  const before = { x: toPlanX(x), y: toPlanY(y) };
  const factor = Math.exp(-event.deltaY * 0.0015);
  state.view.scale = clamp(state.view.scale * factor, 0.004, 1.2);
  state.view.x = x - before.x * state.view.scale;
  state.view.y = y - before.y * state.view.scale;
  render();
}

function snapPoint(x, y, anchor) {
  const grid = 100;
  const tolerance = SNAP_PX / state.view.scale;
  let sx = Math.round(x / grid) * grid;
  let sy = Math.round(y / grid) * grid;

  const xs = new Set();
  const ys = new Set();
  for (const room of state.rooms) {
    xs.add(room.rect.x);
    xs.add(room.rect.x + room.rect.width);
    ys.add(room.rect.y);
    ys.add(room.rect.y + room.rect.height);
  }
  if (anchor) {
    xs.add(anchor.x);
    ys.add(anchor.y);
  }
  for (const candidate of xs) if (Math.abs(candidate - x) <= tolerance) sx = candidate;
  for (const candidate of ys) if (Math.abs(candidate - y) <= tolerance) sy = candidate;
  return { x: sx, y: sy };
}

function normalizeRect(a, b) {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

function hitTestRoom(planX, planY) {
  for (let i = state.rooms.length - 1; i >= 0; i--) {
    const room = state.rooms[i];
    const { x, y, width, height } = room.rect;
    if (planX >= x && planX <= x + width && planY >= y && planY <= y + height) return room;
  }
  return null;
}

function onKeyDown(event) {
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '');
  if (event.code === 'Space' && !typing) {
    event.preventDefault();
    setPanning(true);
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    undo();
    return;
  }
  if (typing) return;
  if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault();
    deleteSelectedRoom();
  }
  if (event.key === 'Escape') {
    selectRoom(null);
  }
}

function setPanning(value) {
  state.panning = value;
  els.canvas.style.cursor = value ? 'grab' : 'crosshair';
}

// ---------- rooms ----------

function addRoom(rect) {
  mutate(() => {
    const index = state.rooms.length + 1;
    const room = {
      id: uniqueRoomId(`room-${index}`),
      name: `Room ${index}`,
      kind: 'bedroom',
      rect,
    };
    state.rooms.push(room);
    state.selectedRoomId = room.id;
  });
  syncPanel();
  els.roomName.focus();
  els.roomName.select();
}

function selectRoom(id) {
  state.selectedRoomId = id;
  syncPanel();
  render();
}

function selectedRoom() {
  return state.rooms.find((room) => room.id === state.selectedRoomId) ?? null;
}

function commitRoomMeasure(input, key) {
  const room = selectedRoom();
  if (!room) return;
  const fallback = key === 'width' ? room.rect.width : key === 'height' ? room.rect.height : key === 'x' ? room.rect.x : room.rect.y;
  const mm = readLength(input, fallback);
  if (mm == null) return;
  if ((key === 'width' || key === 'height') && mm <= 0) {
    showRoomError('A wall length must be greater than zero.');
    input.value = formatFtIn(fallback);
    return;
  }
  mutate(() => {
    room.rect[key] = mm;
  });
  input.value = formatFtIn(mm);
  showRoomError(null);
  syncPanel();
  render();
}

function deleteSelectedRoom() {
  const room = selectedRoom();
  if (!room) return;
  mutate(() => {
    state.rooms = state.rooms.filter((candidate) => candidate.id !== room.id);
    state.openings = state.openings.filter((opening) => opening.roomId !== room.id);
    state.selectedRoomId = null;
  });
  syncPanel();
  render();
}

function uniqueRoomId(base) {
  let id = base;
  let n = 2;
  while (state.rooms.some((room) => room.id === id)) id = `${base}-${n++}`;
  return id;
}

// ---------- openings ----------

function addOpening() {
  const room = selectedRoom();
  if (!room) return;
  showOpeningError(null);

  const side = els.openingSide.value;
  const type = els.openingType.value;
  const offsetMm = readLength(els.openingOffset, 0);
  const widthMm = readLength(els.openingWidth, 0);
  const heightMm = els.openingHeight.value.trim() ? readLength(els.openingHeight, 0) : undefined;
  const sillMm = els.openingSill.value.trim() ? readLength(els.openingSill, 0) : undefined;

  if (offsetMm == null || widthMm == null || heightMm === null || sillMm === null) return;

  const wallLength = wallLengthFor(room, side);
  if (offsetMm < 0) {
    showOpeningError('The offset cannot be negative.');
    return;
  }
  if (widthMm <= 0) {
    showOpeningError('An opening needs a width greater than zero.');
    return;
  }
  if (offsetMm + widthMm > wallLength) {
    showOpeningError(`That opening runs past the end of the ${side} wall (${formatFtIn(wallLength)} long).`);
    return;
  }

  const count = state.openings.filter((opening) => opening.roomId === room.id).length + 1;
  const opening = {
    id: `${room.id}-${type}-${count}`,
    type,
    roomId: room.id,
    side,
    offsetMm,
    widthMm,
  };
  if (heightMm !== undefined) opening.heightMm = heightMm;
  if (sillMm !== undefined && type === 'window') opening.sillMm = sillMm;

  mutate(() => {
    state.openings.push(opening);
  });
  syncPanel();
}

// ---------- undo ----------

function snapshot() {
  state.undo.push(JSON.stringify({ rooms: state.rooms, openings: state.openings, selectedRoomId: state.selectedRoomId }));
  if (state.undo.length > 60) state.undo.shift();
}

function undo() {
  const last = state.undo.pop();
  if (!last) return;
  const restored = JSON.parse(last);
  state.rooms = restored.rooms;
  state.openings = restored.openings;
  state.selectedRoomId = restored.selectedRoomId;
  syncPanel();
  render();
}

function mutate(fn) {
  snapshot();
  fn();
  syncStatus();
}

// ---------- image ----------

function loadImage() {
  const file = els.imageInput.files?.[0];
  if (!file) return;
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.onload = () => {
    state.image = image;
    state.imageName = file.name;
    els.imageName.textContent = `${file.name} · ${image.naturalWidth}×${image.naturalHeight}px`;
    els.empty.hidden = true;
    if (!state.project.source) {
      els.projectSource.value = `Brochure image: ${file.name}`;
      state.project.source = els.projectSource.value;
    }
    fitView();
    render();
    URL.revokeObjectURL(url);
  };
  image.onerror = () => {
    els.imageName.textContent = `Could not read ${file.name}. Try a PNG or JPEG.`;
    URL.revokeObjectURL(url);
  };
  els.imageName.textContent = `Loading ${file.name}…`;
  image.src = url;
}

function fitView() {
  const width = state.image ? state.imageWidthMm : 16000;
  const height = state.image
    ? state.image.naturalHeight * (state.imageWidthMm / state.image.naturalWidth)
    : 12000;
  const vw = els.wrap.clientWidth || 1;
  const vh = els.wrap.clientHeight || 1;
  const scale = Math.min((vw - 96) / width, (vh - 96) / height);
  state.view = {
    scale: Math.max(0.004, scale),
    x: (vw - width * scale) / 2,
    y: (vh - height * scale) / 2,
  };
}

// ---------- save & load ----------

function buildSpec() {
  const flat = {
    id: state.flat.id.trim() || state.flat.name.trim().toLowerCase().replace(/\s+/g, '-'),
    name: state.flat.name.trim(),
    position: state.flat.position.trim(),
  };
  if (state.flat.type.trim()) flat.type = state.flat.type.trim();
  if (state.flat.areaSqft) flat.areaSqft = state.flat.areaSqft;

  return {
    schemaVersion: SCHEMA_VERSION,
    project: {
      name: state.project.name.trim(),
      developer: state.project.developer.trim() || undefined,
      source: state.project.source.trim() || undefined,
    },
    flat,
    orientation: {
      northDeg: state.orientation.northDeg,
      verified: state.orientation.verified,
    },
    defaultCeilingHeightMm: state.defaultCeilingHeightMm,
    rooms: state.rooms.map((room) => {
      const out = { id: room.id, name: room.name, kind: room.kind, rect: { ...room.rect } };
      if (room.ceilingHeightMm) out.ceilingHeightMm = room.ceilingHeightMm;
      return out;
    }),
    openings: state.openings.map((opening) => ({ ...opening })),
  };
}

function save() {
  if (!state.saveTried) state.saveTried = true;
  let spec;
  try {
    spec = buildSpec();
    assertValidSpec(spec);
  } catch (error) {
    const message = error instanceof SpecError ? error.message : error.message;
    setSaveStatus('error', message);
    return;
  }

  const json = JSON.stringify(spec, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `${spec.flat.id || 'spec'}.spec.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  setSaveStatus(
    'ok',
    `✓ Valid Spec — ${spec.rooms.length} rooms, ${spec.openings.length} openings. Saved ${link.download}.`,
  );
}

function openSpecFile() {
  const file = els.specInput.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const incoming = JSON.parse(String(reader.result));
      applySpecRecord(incoming);
      setSaveStatus('ok', `Opened ${incoming.rooms?.length ?? 0} rooms from ${file.name}. Edit, then validate & save.`);
    } catch (error) {
      setSaveStatus('error', `Could not read that Spec: ${error.message}`);
    }
  };
  reader.readAsText(file);
  els.specInput.value = '';
}

function applySpecRecord(record, { keepUndo = false } = {}) {
  state.project = {
    name: record.project?.name ?? '',
    developer: record.project?.developer ?? '',
    source: record.project?.source ?? '',
  };
  state.flat = {
    id: record.flat?.id ?? '',
    name: record.flat?.name ?? '',
    type: record.flat?.type ?? '',
    areaSqft: record.flat?.areaSqft ?? null,
    position: record.flat?.position ?? '',
  };
  state.orientation = {
    northDeg: record.orientation?.northDeg ?? 0,
    verified: Boolean(record.orientation?.verified),
  };
  state.defaultCeilingHeightMm = record.defaultCeilingHeightMm ?? 2896;
  state.rooms = JSON.parse(JSON.stringify(record.rooms ?? []));
  state.openings = JSON.parse(JSON.stringify(record.openings ?? []));
  state.selectedRoomId = null;
  if (!keepUndo) state.undo = [];
  fitView();
  syncAll();
  render();
}

async function loadExample() {
  try {
    const response = await fetch(new URL('../data/spec.json', import.meta.url), { cache: 'no-store' });
    const example = await response.json();
    applySpecRecord(example);
    setSaveStatus('ok', `Loaded the current demo Spec: ${state.rooms.length} rooms, ${state.openings.length} openings.`);
  } catch (error) {
    setSaveStatus('error', `Could not load the example: ${error.message}`);
  }
}

// ---------- panel sync ----------

function syncAll() {
  els.projectName.value = state.project.name;
  els.projectDeveloper.value = state.project.developer;
  els.projectSource.value = state.project.source;
  els.flatName.value = state.flat.name;
  els.flatId.value = state.flat.id;
  els.flatType.value = state.flat.type;
  els.flatArea.value = state.flat.areaSqft ?? '';
  els.flatPosition.value = state.flat.position;
  els.defaultCeiling.value = formatFtIn(state.defaultCeilingHeightMm);
  els.northDeg.value = String(state.orientation.northDeg);
  els.northVerified.checked = state.orientation.verified;
  els.imageWidth.value = formatFtIn(state.imageWidthMm);
  syncPanel();
  syncStatus();
}

function syncPanel() {
  els.roomCount.textContent = String(state.rooms.length);
  els.roomList.replaceChildren();
  if (!state.rooms.length) {
    const empty = document.createElement('li');
    empty.className = 'empty';
    empty.textContent = 'No rooms yet — drag on the plan to draw one.';
    els.roomList.append(empty);
  } else {
    for (const room of state.rooms) {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.roomId = room.id;
      button.setAttribute('aria-current', String(room.id === state.selectedRoomId));
      const name = document.createElement('span');
      name.textContent = room.name;
      const dims = document.createElement('span');
      dims.className = 'dims';
      dims.textContent = `${formatFtIn(room.rect.width)} × ${formatFtIn(room.rect.height)}`;
      button.append(name, dims);
      item.append(button);
      els.roomList.append(item);
    }
  }

  const room = selectedRoom();
  els.roomEditor.hidden = !room;
  if (room) {
    els.roomName.value = room.name;
    els.roomKind.value = ROOM_KINDS.includes(room.kind) ? room.kind : 'bedroom';
    els.roomWidth.value = formatFtIn(room.rect.width);
    els.roomHeight.value = formatFtIn(room.rect.height);
    els.roomX.value = formatFtIn(room.rect.x);
    els.roomY.value = formatFtIn(room.rect.y);
    els.roomCeiling.value = room.ceilingHeightMm ? formatFtIn(room.ceilingHeightMm) : '';
    showRoomError(null);

    els.openingList.replaceChildren();
    const openings = state.openings.filter((opening) => opening.roomId === room.id);
    if (!openings.length) {
      const empty = document.createElement('li');
      empty.className = 'empty';
      empty.textContent = 'No openings on this room yet.';
      els.openingList.append(empty);
    } else {
      for (const opening of openings) {
        const item = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.openingId = opening.id;
        const label = document.createElement('span');
        const typeLabel = opening.type === 'balcony' ? 'Balcony door' : opening.type === 'window' ? 'Window' : 'Door';
        label.textContent = `${typeLabel} · ${opening.side}`;
        const dims = document.createElement('span');
        dims.className = 'dims';
        dims.textContent = `${formatFtIn(opening.offsetMm)} + ${formatFtIn(opening.widthMm)} ×`;
        button.append(label, dims);
        item.append(button);
        els.openingList.append(item);
      }
    }
  }
  syncStatus();
}

function syncStatus() {
  const bits = [];
  bits.push(`${state.rooms.length} room${state.rooms.length === 1 ? '' : 's'}`);
  bits.push(`${state.openings.length} opening${state.openings.length === 1 ? '' : 's'}`);
  const north = state.orientation.verified
    ? 'north verified'
    : '<span class="bad">north not verified</span>';
  els.status.innerHTML = `${bits.join(' · ')} · ${north}`;
  els.northWarn.hidden = state.orientation.verified;
}

function showRoomError(message) {
  els.roomError.hidden = !message;
  els.roomError.textContent = message ?? '';
}

function showOpeningError(message) {
  els.openingError.hidden = !message;
  els.openingError.textContent = message ?? '';
}

function setSaveStatus(kind, message) {
  els.saveStatus.classList.remove('ok', 'error');
  if (kind) els.saveStatus.classList.add(kind);
  els.saveStatus.textContent = message;
}

function readLength(input, fallback) {
  try {
    const mm = parseFtIn(input.value);
    input.classList.remove('invalid');
    return mm;
  } catch (error) {
    input.classList.add('invalid');
    const isRoom = [els.roomWidth, els.roomHeight, els.roomX, els.roomY, els.roomCeiling].includes(input);
    if (isRoom) showRoomError(error.message);
    else setSaveStatus('error', error.message);
    input.value = formatFtIn(fallback);
    return null;
  }
}

// ---------- rendering ----------

function render() {
  const dpr = Number(els.canvas.dataset.dpr || 1);
  const width = els.canvas.width / dpr;
  const height = els.canvas.height / dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#ece5d9';
  ctx.fillRect(0, 0, width, height);

  drawGrid(width, height);
  drawImage();
  for (const room of state.rooms) drawRoom(room);
  for (const opening of state.openings) drawOpening(opening);
  if (draft?.mode === 'draw') drawDraft();

  drawScaleBar(width, height);
  els.empty.hidden = Boolean(state.image || state.rooms.length);
}

function drawGrid(width, height) {
  const stepMm = 1000;
  const step = stepMm * state.view.scale;
  if (step < 26) return;
  ctx.strokeStyle = 'rgba(28, 26, 23, 0.06)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  const startX = Math.floor(-state.view.x / step) * step + state.view.x;
  for (let x = startX; x < width; x += step) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  const startY = Math.floor(-state.view.y / step) * step + state.view.y;
  for (let y = startY; y < height; y += step) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();
}

function drawImage() {
  if (!state.image) return;
  const w = state.imageWidthMm;
  const h = state.image.naturalHeight * (state.imageWidthMm / state.image.naturalWidth);
  ctx.save();
  ctx.globalAlpha = 0.92;
  ctx.drawImage(state.image, toScreenX(0), toScreenY(0), w * state.view.scale, h * state.view.scale);
  ctx.restore();
}

function drawRoom(room) {
  const x = toScreenX(room.rect.x);
  const y = toScreenY(room.rect.y);
  const w = room.rect.width * state.view.scale;
  const h = room.rect.height * state.view.scale;
  const selected = room.id === state.selectedRoomId;

  ctx.fillStyle = KIND_FILL_2D[room.kind] ?? KIND_FILL_2D.bedroom;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = selected ? '#1c1a17' : 'rgba(28, 26, 23, 0.45)';
  ctx.lineWidth = selected ? 2.5 : 1.5;
  ctx.strokeRect(x + 0.5, y + 0.5, Math.max(0, w - 1), Math.max(0, h - 1));

  if (w > 62 && h > 34) {
    ctx.fillStyle = '#1c1a17';
    ctx.font = '600 12.5px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(room.name, x + w / 2, y + h / 2 - (h > 52 ? 8 : 0));
    if (h > 52) {
      ctx.fillStyle = '#6a6255';
      ctx.font = '11px Inter, system-ui, sans-serif';
      ctx.fillText(`${formatFtIn(room.rect.width)} × ${formatFtIn(room.rect.height)}`, x + w / 2, y + h / 2 + 10);
    }
  }

  if (selected) {
    // Live wall labels: width along the top wall, height along the left wall.
    ctx.fillStyle = '#6a6255';
    ctx.font = '11px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(formatFtIn(room.rect.width), x + w / 2, y - 5);
    ctx.save();
    ctx.translate(x - 5, y + h / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textBaseline = 'middle';
    ctx.fillText(formatFtIn(room.rect.height), 0, 0);
    ctx.restore();
  }
}

function drawOpening(opening) {
  const room = state.rooms.find((candidate) => candidate.id === opening.roomId);
  if (!room) return;
  const span = wallSpanFor(room, opening.side, opening.offsetMm, opening.widthMm);
  const { horizontal, fixed, start, end } = span;

  let x1;
  let y1;
  let x2;
  let y2;
  if (horizontal) {
    x1 = toScreenX(start);
    x2 = toScreenX(end);
    y1 = y2 = toScreenY(fixed);
  } else {
    y1 = toScreenY(start);
    y2 = toScreenY(end);
    x1 = x2 = toScreenX(fixed);
  }

  ctx.save();
  ctx.lineWidth = 5;
  ctx.lineCap = 'butt';
  if (opening.type === 'door') {
    ctx.strokeStyle = '#1f9d55';
    ctx.setLineDash([]);
  } else if (opening.type === 'window') {
    ctx.strokeStyle = '#3f7186';
    ctx.setLineDash([]);
  } else {
    ctx.strokeStyle = '#c0762f';
    ctx.setLineDash([7, 5]);
  }
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

function drawDraft() {
  const rect = normalizeRect(draft.start, draft.current);
  const x = toScreenX(rect.x);
  const y = toScreenY(rect.y);
  const w = rect.width * state.view.scale;
  const h = rect.height * state.view.scale;
  ctx.save();
  ctx.fillStyle = 'rgba(217, 118, 42, 0.12)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#d9762a';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 4]);
  ctx.strokeRect(x, y, w, h);
  ctx.setLineDash([]);
  ctx.fillStyle = '#8a4d1a';
  ctx.font = '600 12px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText(formatFtIn(rect.width), x + w / 2, y - 5);
  ctx.save();
  ctx.translate(x - 5, y + h / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textBaseline = 'middle';
  ctx.fillText(formatFtIn(rect.height), 0, 0);
  ctx.restore();
  ctx.restore();
}

function drawScaleBar(width, height) {
  const candidates = [500, 1000, 2000, 5000, 10000];
  let chosen = candidates[0];
  for (const candidate of candidates) {
    if (candidate * state.view.scale <= 110) chosen = candidate;
  }
  els.scale.textContent = `1 grid = 1 m · bar = ${chosen / 1000} m`;
  const barWidth = chosen * state.view.scale;
  ctx.save();
  ctx.strokeStyle = 'rgba(28, 26, 23, 0.55)';
  ctx.lineWidth = 1.5;
  const barY = height - 58;
  ctx.beginPath();
  ctx.moveTo(width - 24 - barWidth, barY);
  ctx.lineTo(width - 24, barY);
  ctx.moveTo(width - 24 - barWidth, barY - 4);
  ctx.lineTo(width - 24 - barWidth, barY + 4);
  ctx.moveTo(width - 24, barY - 4);
  ctx.lineTo(width - 24, barY + 4);
  ctx.stroke();
  ctx.restore();
}

