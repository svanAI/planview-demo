// Project tour entry: still-first poster, then the tower scene; floor rail,
// modes, flats sheet, details, deep links and the 2D fallback.

import { parseProjectShell, parseFlatPayload, formatFtIn, mmToMeters } from '@planview/spec';
import { clamp } from './util.js';

const $ = (id) => document.getElementById(id);
const SVG_NS = 'http://www.w3.org/2000/svg';

const els = {
  title: $('projectTitle'),
  stage: $('stage'),
  poster: $('poster'),
  posterPlan: $('posterPlan'),
  posterPhotoWrap: $('posterPhotoWrap'),
  posterImage: $('posterImage'),
  posterName: $('posterName'),
  posterMeta: $('posterMeta'),
  posterFine: $('posterFine'),
  openBtn: $('openBtn'),
  tourLayer: $('tourLayer'),
  planLayer: $('planLayer'),
  loading: $('loading3d'),
  floorRail: $('floorRail'),
  compassChip: $('compassChip'),
  hint: $('hint'),
  modeToolbar: $('modeToolbar'),
  flatBar: $('flatBar'),
  flatName: $('flatName'),
  flatMeta: $('flatMeta'),
  prevFlat: $('prevFlat'),
  nextFlat: $('nextFlat'),
  allFlats: $('allFlatsBtn'),
  buildingBtn: $('buildingBtn'),
  sunToggle: $('sunToggle'),
  sunLabel: $('sunLabel'),
  roomChips: $('roomChips'),
  flatsSheet: $('flatsSheet'),
  flatsSub: $('flatsSub'),
  flatsList: $('flatsList'),
  nearbySheet: $('nearbySheet'),
  nearbyList: $('nearbyList'),
  detailsSheet: $('detailsSheet'),
  detailsBody: $('detailsBody'),
  detailsBtn: $('detailsBtn'),
  shareBtn: $('shareBtn'),
  errorScreen: $('errorScreen'),
  errorMessage: $('errorMessage'),
  errorWhatsapp: $('errorWhatsapp'),
  retryBtn: $('retryBtn'),
  toast: $('toast'),
};

const params = new URLSearchParams(window.location.search);
const slug = params.get('project') || 'srk-river-front';

const state = {
  project: null,
  mode: 'building',
  floor: 0,
  flatId: null,
  roomId: null,
  sun: params.get('sun') === 'evening' ? 'evening' : 'day',
  opened: false,
  scene: null,
  flatsLoaded: new Map(),
  floorFlats: null,
};

init().catch(showFatal);

async function init() {
  // The shell is the project manifest: facts, tower, plate and flat summaries.
  // Room payloads are separate files fetched only when a view needs them.
  const response = await fetch(new URL(`../data/projects/${encodeURIComponent(slug)}/shell.json`, import.meta.url), { cache: 'no-store' });
  if (!response.ok) throw new Error(`The project could not be loaded (server said ${response.status}).`);
  state.project = parseProjectShell(await response.text());
  const project = state.project;

  // Deep link state (floor is 1-based in the URL).
  const urlFloor = Number(params.get('floor'));
  if (Number.isInteger(urlFloor) && urlFloor >= 1 && urlFloor <= project.tower.floors) state.floor = urlFloor - 1;
  const urlFlat = params.get('flat');
  if (urlFlat && project.flats.some((flat) => flat.id === urlFlat)) state.flatId = urlFlat;
  if (!state.flatId) state.flatId = project.tower.flatsPerFloor[0];
  state.pendingRoom = params.get('room') || null;

  paintProject();
  paintPoster();
  paintFloorRail();
  paintDetailsFacts();
  paintNearby();
  if (state.sun === 'evening') setSunUI(true);

  els.openBtn.addEventListener('click', open3D);
  els.openBtn.disabled = false;
  els.detailsBtn.addEventListener('click', () => {
    openDetails().catch(showFatal);
  });
  els.shareBtn.addEventListener('click', share);
  els.sunToggle.addEventListener('click', () => {
    state.sun = state.sun === 'day' ? 'evening' : 'day';
    setSunUI(state.sun === 'evening');
    state.scene?.setSun(state.sun);
    if (!state.scene) paintPlanSVG();
    syncUrl();
  });
  els.prevFlat.addEventListener('click', () => stepFlat(-1));
  els.nextFlat.addEventListener('click', () => stepFlat(1));
  els.allFlats.addEventListener('click', () => openFlats());
  els.buildingBtn.addEventListener('click', () => setMode('building'));
  els.modeToolbar.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-mode]');
    if (!button) return;
    setMode(button.dataset.mode);
  });
  els.roomChips.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-room-id]');
    if (!button) return;
    state.roomId = button.dataset.roomId;
    state.scene?.setRoom(state.roomId);
    paintRoomChips();
    syncUrl();
  });
  for (const closer of document.querySelectorAll('[data-close]')) {
    closer.addEventListener('click', () => {
      const id = closer.dataset.close;
      closeSheet(id);
      if (id === 'flatsSheet' && state.mode === 'flats') setMode('one-floor');
      if (id === 'nearbySheet' && state.mode === 'nearby') setMode('building');
    });
  }
  els.retryBtn.addEventListener('click', () => window.location.reload());
  window.addEventListener('resize', syncStageInset);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      for (const id of ['flatsSheet', 'nearbySheet', 'detailsSheet']) {
        if (!$(id).hidden) closeSheet(id);
      }
      return;
    }
    if (event.key !== 'Tab') return;
    const sheet = ['flatsSheet', 'nearbySheet', 'detailsSheet'].map($).find((item) => item && !item.hidden);
    if (!sheet) return;
    const focusable = [...sheet.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter((item) => !item.disabled && item.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || !sheet.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !sheet.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  });

}

function flat() {
  return state.project.flats.find((item) => item.id === state.flatId) ?? state.project.flats[0];
}

// ---------- streaming ----------

/**
 * Fetch one flat's room payload and merge it into the shell summary.
 * Cached; a flat is fetched at most once.
 */
async function ensureFlat(flatId) {
  const summary = state.project.flats.find((item) => item.id === flatId);
  if (!summary) throw new Error(`The flat "${flatId}" is not part of this project.`);
  if (summary.rooms) return summary;
  const cached = state.flatsLoaded.get(flatId);
  if (cached) return cached;
  const request = fetch(new URL(`../data/projects/${encodeURIComponent(state.project.slug)}/${encodeURIComponent(flatId)}.json`, import.meta.url), { cache: 'no-store' })
    .then(async (response) => {
      if (!response.ok) throw new Error(`Flat ${flatId} could not be loaded (server said ${response.status}).`);
      const payload = parseFlatPayload(await response.text(), state.project);
      // Merge in place: the scene and every cached reference keep pointing at
      // the same summary object.
      Object.assign(summary, payload);
      state.flatsLoaded.set(flatId, summary);
      return summary;
    })
    .catch((error) => {
      state.flatsLoaded.delete(flatId);
      throw error;
    });
  state.flatsLoaded.set(flatId, request);
  return request;
}

/**
 * Fetch every flat type used on a typical floor. The Project Spec repeats the
 * same flat types on each floor, so this is the floor payload — requested once,
 * and only when a view actually shows interiors.
 */
function ensureFloorFlats() {
  if (state.floorFlats) return state.floorFlats;
  state.floorFlats = Promise.all(state.project.tower.flatsPerFloor.map((id) => ensureFlat(id)))
    .catch((error) => {
      state.floorFlats = null;
      throw error;
    });
  return state.floorFlats;
}

function ensureAllFlats() {
  return Promise.all(state.project.flats.map((item) => ensureFlat(item.id)));
}

function paintProject() {
  const project = state.project;
  els.title.textContent = project.project.name;
  document.title = `${project.project.name} — planview`;
  els.posterName.textContent = project.project.name;
  els.posterMeta.textContent = `${project.project.developer} · ${project.project.area} · ${project.tower.floors} floors · ${project.project.status}`;
  els.posterFine.textContent = `${project.project.planStatus ?? 'True-to-plan 3D tour'}. ${project.project.description} Room sizes from the brochure; furniture indicative.`;
  const visit = `Hi, I'd like to book a visit at ${project.project.name}. I opened the tour: ${shareUrl()}`;
  els.errorWhatsapp.href = `https://wa.me/?text=${encodeURIComponent(visit)}`;
}

function paintPoster() {
  const project = state.project;
  const plate = project.tower.plate;
  const pad = 500;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `${-pad} ${-pad} ${plate.widthMm + pad * 2} ${plate.depthMm + pad * 2}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  const plateRect = document.createElementNS(SVG_NS, 'rect');
  plateRect.setAttribute('x', '0');
  plateRect.setAttribute('y', '0');
  plateRect.setAttribute('width', String(plate.widthMm));
  plateRect.setAttribute('height', String(plate.depthMm));
  plateRect.setAttribute('class', 'poster-plate');
  svg.append(plateRect);
  if (project.tower.core?.width > 0) {
    const core = document.createElementNS(SVG_NS, 'rect');
    core.setAttribute('x', String(project.tower.core.x));
    core.setAttribute('y', String(project.tower.core.y));
    core.setAttribute('width', String(project.tower.core.width));
    core.setAttribute('height', String(project.tower.core.depth));
    core.setAttribute('class', 'poster-flat core');
    svg.append(core);
  }
  for (const flatItem of project.flats) {
    const layout = flatItem.layout;
    if (!layout) continue;
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', String(layout.x));
    rect.setAttribute('y', String(layout.y));
    rect.setAttribute('width', String(layout.width));
    rect.setAttribute('height', String(layout.depth));
    rect.setAttribute('class', `poster-flat${flatItem.id === state.flatId ? ' active' : ''}`);
    svg.append(rect);
    const text = document.createElementNS(SVG_NS, 'text');
    text.setAttribute('x', String(layout.x + layout.width / 2));
    text.setAttribute('y', String(layout.y + layout.depth / 2));
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('font-size', '520');
    text.setAttribute('class', 'poster-label');
    text.textContent = flatItem.type;
    svg.append(text);
  }
  const north = document.createElementNS(SVG_NS, 'text');
  north.setAttribute('x', String(plate.widthMm - 200));
  north.setAttribute('y', String(-150));
  north.setAttribute('text-anchor', 'end');
  north.setAttribute('font-size', '500');
  north.setAttribute('class', 'poster-label');
  north.textContent = 'N ↑';
  svg.append(north);
  const scaleLine = document.createElementNS(SVG_NS, 'line');
  scaleLine.setAttribute('x1', '0');
  scaleLine.setAttribute('y1', String(plate.depthMm + 240));
  scaleLine.setAttribute('x2', String(Math.min(5000, plate.widthMm)));
  scaleLine.setAttribute('y2', String(plate.depthMm + 240));
  scaleLine.setAttribute('class', 'poster-scale-line');
  svg.append(scaleLine);
  const scaleLabel = document.createElementNS(SVG_NS, 'text');
  scaleLabel.setAttribute('x', String(Math.min(5000, plate.widthMm) / 2));
  scaleLabel.setAttribute('y', String(plate.depthMm + 480));
  scaleLabel.setAttribute('text-anchor', 'middle');
  scaleLabel.setAttribute('font-size', '420');
  scaleLabel.setAttribute('class', 'poster-label');
  scaleLabel.textContent = '5 m';
  svg.append(scaleLabel);
  els.posterPlan.replaceChildren(svg);
  const posterUrl = new URL(`../data/posters/${encodeURIComponent(slug)}.jpg`, import.meta.url).href;
  const photo = els.posterImage;
  photo.alt = `${project.project.name} tower`;
  photo.onload = () => {
    els.posterPhotoWrap.hidden = false;
    els.posterPlan.hidden = true;
  };
  photo.onerror = () => {
    els.posterPhotoWrap.hidden = true;
    els.posterPlan.hidden = false;
  };
  photo.src = posterUrl;
}

function paintFloorRail() {
  const project = state.project;
  els.floorRail.replaceChildren();
  // The Project Spec models real floors only; there is no separate terrace or
  // ground level, so the rail must not invent T/G aliases.
  for (let floor = project.tower.floors; floor >= 1; floor -= 1) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = String(floor);
    button.setAttribute('aria-label', `Floor ${floor}`);
    button.setAttribute('aria-pressed', String(floor - 1 === state.floor));
    button.addEventListener('click', () => setFloor(floor - 1));
    els.floorRail.append(button);
  }
}

function paintDetailsFacts() {
  const project = state.project;
  const body = els.detailsBody;
  body.replaceChildren();
  const grid = document.createElement('dl');
  grid.className = 'detail-grid';
  const rows = [
    ['Developer', project.project.developer],
    ['Area', project.project.area],
    ['Status', project.project.status],
    ['Floors', String(project.tower.floors)],
    ['Flats / floor', project.tower.flatsPerFloor.map((id) => project.flats.find((f) => f.id === id)?.type ?? id).join(' · ')],
    ['Plan source', project.project.source],
  ];
  for (const [key, value] of rows) {
    const wrap = document.createElement('div');
    const dt = document.createElement('dt');
    dt.textContent = key;
    const dd = document.createElement('dd');
    dd.textContent = value ?? '—';
    wrap.append(dt, dd);
    grid.append(wrap);
  }
  body.append(grid);

  const placeholder = document.createElement('p');
  placeholder.className = 'fine';
  placeholder.id = 'schedulePlaceholder';
  placeholder.textContent = 'Room schedules load when this panel opens.';
  body.append(placeholder);
}

async function openDetails() {
  if (!els.detailsSheet.hidden) {
    closeSheet('detailsSheet');
    return;
  }
  openSheet('detailsSheet');
  const placeholder = $('schedulePlaceholder');
  if (placeholder) placeholder.textContent = 'Loading room sizes…';
  try {
    await ensureAllFlats();
  } catch (error) {
    if (placeholder) placeholder.textContent = error.message;
    return;
  }
  placeholder?.remove();
  paintSchedules();
}

function paintSchedules() {
  const project = state.project;
  const existing = els.detailsBody.querySelector('.schedule');
  existing?.remove();
  const schedule = document.createElement('div');
  schedule.className = 'schedule';
  const heading = document.createElement('h3');
  heading.textContent = 'Room schedules';
  schedule.append(heading);
  for (const flatItem of project.flats) {
    const title = document.createElement('h4');
    title.textContent = `${flatItem.name} · ${flatItem.type} · ${flatItem.areaSqft ?? '—'} sq ft`;
    const list = document.createElement('ul');
    for (const room of flatItem.rooms ?? []) {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = room.name;
      const dims = document.createElement('span');
      dims.textContent = `${formatFtIn(room.rect.width)} × ${formatFtIn(room.rect.height)}`;
      li.append(name, dims);
      list.append(li);
    }
    schedule.append(title, list);
  }
  const provenance = document.createElement('p');
  provenance.className = 'fine';
  provenance.textContent = 'Artist’s impression, built from the brochure plan. Room sizes are as printed; furniture and room arrangement are indicative. Verify sizes with your architect before construction.';
  schedule.append(provenance);
  els.detailsBody.append(schedule);
}

function paintNearby() {
  const project = state.project;
  els.nearbyList.replaceChildren();
  for (const place of project.nearby ?? []) {
    const li = document.createElement('li');
    const name = document.createElement('strong');
    name.textContent = place.name;
    const kind = document.createElement('span');
    kind.className = 'kind';
    kind.textContent = place.kind;
    li.append(name, kind);
    els.nearbyList.append(li);
  }
  if (!(project.nearby ?? []).length) {
    const li = document.createElement('li');
    li.textContent = 'No nearby landmarks recorded for this project.';
    els.nearbyList.append(li);
  }
}

function syncStageInset() {
  // Reserve the space the flat bar and mode toolbar occupy, so the camera
  // frames the visible stage instead of hiding the model's base behind them.
  const bar = els.flatBar.hidden ? 0 : els.flatBar.offsetHeight + 10;
  const toolbar = els.modeToolbar.hidden ? 0 : els.modeToolbar.offsetHeight + 14;
  document.documentElement.style.setProperty('--tour-bottom-inset', `${bar + toolbar + 10}px`);
}

function paintFlatBar() {
  const project = state.project;
  const flatItem = flat();
  if (!flatItem) return;
  const hideForMode = state.mode === 'building' || state.mode === 'explode' || state.mode === 'nearby';
  els.flatBar.hidden = hideForMode || (!state.opened && hasWebGL2());
  els.flatName.textContent = `${flatItem.name} · Floor ${state.floor + 1}`;
  els.flatMeta.textContent = `${flatItem.type} · ${flatItem.areaSqft ?? '—'} sq ft · ${flatItem.facing ?? ''} facing`;
  paintRoomChips();
  syncStageInset();
}

function paintRoomChips() {
  const flatItem = flat();
  els.roomChips.replaceChildren();
  for (const room of flatItem.rooms ?? []) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'room-chip';
    button.dataset.roomId = room.id;
    button.setAttribute('aria-pressed', String(room.id === state.roomId));
    button.textContent = room.name;
    els.roomChips.append(button);
  }
}

function openFlats() {
  const project = state.project;
  els.flatsSub.textContent = `${project.tower.floors} floors · ${project.tower.flatsPerFloor.length} flats per floor · tap one to open it`;
  els.flatsList.replaceChildren();
  for (let floor = project.tower.floors - 1; floor >= 0; floor -= 1) {
    const section = document.createElement('div');
    section.className = 'flats-floor';
    const heading = document.createElement('h3');
    heading.textContent = `Floor ${floor + 1}`;
    section.append(heading);
    for (const id of project.tower.flatsPerFloor) {
      const flatItem = project.flats.find((item) => item.id === id);
      if (!flatItem) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'flat-card';
      const name = document.createElement('strong');
      name.textContent = flatItem.name;
      const meta = document.createElement('span');
      meta.textContent = `${flatItem.type} · ${flatItem.areaSqft ?? '—'} sq ft`;
      button.append(name, meta);
      button.addEventListener('click', () => {
        selectFlat(flatItem.id, floor);
        closeSheet('flatsSheet');
      });
      section.append(button);
    }
    els.flatsList.append(section);
  }
  openSheet('flatsSheet');
  state.mode = 'flats';
  paintModeToolbar();
}

async function selectFlat(flatId, floor) {
  state.flatId = flatId;
  state.floor = floor;
  state.roomId = null;
  try {
    await ensureFloorFlats();
    await ensureFlat(flatId);
  } catch (error) {
    toast(error.message);
    return;
  }
  state.scene?.showFloor(floor);
  state.scene?.setFlat(flatId);
  state.scene?.setMode('flat');
  state.mode = 'flat';
  paintFloorRail();
  paintFlatBar();
  paintModeToolbar();
  paintPoster();
  if (!state.scene) paintPlanSVG();
  syncUrl();
}

async function setFloor(floor) {
  state.floor = clamp(floor, 0, state.project.tower.floors - 1);
  state.roomId = null;
  try {
    await ensureFloorFlats();
  } catch (error) {
    toast(error.message);
    return;
  }
  if (state.scene) {
    state.scene.showFloor(state.floor);
    state.scene.setMode('one-floor');
    state.mode = 'one-floor';
  } else {
    paintPlanSVG();
  }
  paintFloorRail();
  paintFlatBar();
  paintModeToolbar();
  syncUrl();
}

function stepFlat(direction) {
  const project = state.project;
  const ids = project.tower.flatsPerFloor;
  const index = ids.indexOf(state.flatId);
  const next = (index + direction + ids.length) % ids.length;
  selectFlat(ids[next], state.floor);
}

async function setMode(mode) {
  if (!state.project) return;
  if (mode === 'reset') mode = 'building';
  if (mode === 'flats') {
    openFlats();
    return;
  }
  if (mode === 'nearby') {
    state.mode = 'nearby';
    state.scene?.setMode('nearby');
    openSheet('nearbySheet');
    paintModeToolbar();
    return;
  }
  if (mode === 'one-floor' || mode === 'flat' || mode === 'walk') {
    try {
      await ensureFloorFlats();
      if (mode === 'flat' || mode === 'walk') await ensureFlat(state.flatId);
      // First entry into an interior view: build only the active flat so the
      // flat bar responds immediately; the neighbours follow on the next idle
      // turn, after the camera has started moving.
      state.scene?.refreshActiveOnly?.(state.flatId);
      const scene = state.scene;
      window.setTimeout(() => scene?.refresh?.(), 260);
    } catch (error) {
      toast(error.message);
      return;
    }
  }
  state.mode = mode;
  closeSheet('nearbySheet');
  closeSheet('flatsSheet');
  if (mode === 'building') {
    state.scene?.setMode('building');
    els.flatBar.hidden = true;
  } else if (mode === 'one-floor') {
    state.scene?.setMode('one-floor');
    state.scene?.showFloor(state.floor);
    els.flatBar.hidden = false;
    paintFlatBar();
  } else if (mode === 'explode') {
    state.scene?.setMode('explode');
    els.flatBar.hidden = true;
  } else if (mode === 'flat') {
    state.scene?.setMode('flat');
    state.scene?.setFlat(state.flatId);
    els.flatBar.hidden = false;
    paintFlatBar();
  } else if (mode === 'walk') {
    state.scene?.setMode('walk');
    state.scene?.setFlat(state.flatId);
    els.flatBar.hidden = false;
    els.hint.hidden = false;
    els.hint.textContent = 'W A S D to walk · drag to look · Reset to leave';
    paintFlatBar();
  }
  paintModeToolbar();
  syncStageInset();
  syncUrl();
}

function paintModeToolbar() {
  for (const button of els.modeToolbar.querySelectorAll('button[data-mode]')) {
    const mode = button.dataset.mode === 'reset' ? 'building' : button.dataset.mode;
    button.setAttribute('aria-pressed', String(button.dataset.mode === state.mode || (mode === state.mode && button.dataset.mode !== 'reset')));
  }
}

function setSunUI(evening) {
  els.sunToggle.setAttribute('aria-pressed', String(evening));
  els.sunLabel.textContent = evening ? 'Evening' : 'Daylight';
}

// ---------- 3D ----------

async function open3D() {
  if (state.opened) return;
  if (!hasWebGL2()) {
    await enter2D();
    return;
  }
  els.loading.hidden = false;
  // The stage must be visible before the renderer measures it, or the first
  // camera framing is computed against a 1:1 viewport.
  els.poster.hidden = true;
  els.tourLayer.hidden = false;
  els.tourLayer.classList.add('ready');
  try {
    const { createProjectScene } = await import('./project-scene.js');
    state.scene = createProjectScene({
      container: els.tourLayer,
      project: state.project,
      state,
      onFlatPick: (flatId, floor) => selectFlat(flatId, floor),
    });
    state.scene.setSun(state.sun);
    state.opened = true;
    els.poster.hidden = true;
    els.tourLayer.hidden = false;
    els.floorRail.hidden = false;
    els.compassChip.hidden = false;
    els.modeToolbar.hidden = false;
    els.flatBar.hidden = false;
    els.loading.hidden = true;
    if (params.get('flat') || params.get('room') || params.get('floor')) {
      await ensureFloorFlats();
      await ensureFlat(state.flatId);
      if (state.pendingRoom && flat().rooms?.some((room) => room.id === state.pendingRoom)) {
        state.roomId = state.pendingRoom;
      }
      state.pendingRoom = null;
      state.scene.showFloor(state.floor);
      state.scene.setMode('flat');
      state.scene.setFlat(state.flatId);
      if (state.roomId) state.scene.setRoom(state.roomId);
      state.mode = 'flat';
    } else {
      state.scene.setMode('building');
      state.mode = 'building';
    }
    paintFloorRail();
    paintFlatBar();
    paintModeToolbar();
    syncStageInset();
    syncUrl();
    showHintOnce();
  } catch (error) {
    console.error(error);
    enter2D('3D could not start. Showing the floor plan.').catch(showFatal);
  }
}

async function enter2D(message) {
  state.opened = true;
  // Never leave a hidden 3D scene driving state behind the static plan.
  state.scene?.dispose?.();
  state.scene = null;
  // The static plan is a one-floor view: the flat bar and room chips stay
  // reachable, while the 3D-only modes are hidden.
  state.mode = 'one-floor';
  els.loading.hidden = true;
  els.poster.hidden = true;
  els.tourLayer.hidden = true;
  els.tourLayer.classList.remove('ready');
  els.planLayer.hidden = false;
  els.floorRail.hidden = false;
  els.modeToolbar.hidden = true;
  els.flatBar.hidden = false;
  // The plan has no light model; hide the sun control rather than fake it.
  els.sunToggle.hidden = true;
  try {
    await ensureFloorFlats();
    await ensureFlat(state.flatId);
  } catch (error) {
    toast(error.message);
  }
  if (state.pendingRoom && flat().rooms?.some((room) => room.id === state.pendingRoom)) {
    state.roomId = state.pendingRoom;
  }
  state.pendingRoom = null;
  paintFlatBar();
  paintPlanSVG();
  syncStageInset();
  showHintOnce();
  if (message) toast(message);
}

function hasWebGL2() {
  try {
    return Boolean(document.createElement('canvas').getContext('webgl2'));
  } catch {
    return false;
  }
}

function paintPlanSVG() {
  const project = state.project;
  const plate = project.tower.plate;
  const pad = 400;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'plan-svg');
  svg.setAttribute('viewBox', `${-pad} ${-pad} ${plate.widthMm + pad * 2} ${plate.depthMm + pad * 2}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('role', 'group');
  svg.setAttribute('aria-label', `Floor ${state.floor + 1} plan`);

  const plateRect = document.createElementNS(SVG_NS, 'rect');
  plateRect.setAttribute('x', '0');
  plateRect.setAttribute('y', '0');
  plateRect.setAttribute('width', String(plate.widthMm));
  plateRect.setAttribute('height', String(plate.depthMm));
  plateRect.setAttribute('class', 'poster-plate');
  svg.append(plateRect);

  for (const flatItem of project.flats) {
    const layout = flatItem.layout;
    if (!layout) continue;
    const active = flatItem.id === state.flatId;
    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('role', 'button');
    g.setAttribute('tabindex', '0');
    g.setAttribute('aria-label', `${flatItem.name}, ${flatItem.type}`);
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', String(layout.x));
    rect.setAttribute('y', String(layout.y));
    rect.setAttribute('width', String(layout.width));
    rect.setAttribute('height', String(layout.depth));
    rect.setAttribute('class', `plan-room${active ? ' active' : ''}`);
    g.append(rect);
    const label = document.createElementNS(SVG_NS, 'text');
    label.setAttribute('x', String(layout.x + layout.width / 2));
    label.setAttribute('y', String(layout.y + layout.depth / 2));
    label.setAttribute('text-anchor', 'middle');
    label.setAttribute('font-size', '520');
    label.setAttribute('class', 'plan-label');
    label.textContent = flatItem.type;
    g.append(label);
    g.addEventListener('click', () => selectFlat(flatItem.id, state.floor));
    g.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        selectFlat(flatItem.id, state.floor);
      }
    });
    svg.append(g);
  }
  if (state.flatId) {
    const flatItem = flat();
    const layout = flatItem.layout;
    for (const room of flatItem.rooms ?? []) {
      const rect = document.createElementNS(SVG_NS, 'rect');
      rect.setAttribute('x', String(layout.x + room.rect.x));
      rect.setAttribute('y', String(layout.y + room.rect.y));
      rect.setAttribute('width', String(room.rect.width));
      rect.setAttribute('height', String(room.rect.height));
      rect.setAttribute('class', 'plan-room');
      rect.setAttribute('fill', 'none');
      rect.setAttribute('stroke', 'var(--line-strong)');
      svg.append(rect);
      const label = document.createElementNS(SVG_NS, 'text');
      label.setAttribute('x', String(layout.x + room.rect.x + room.rect.width / 2));
      label.setAttribute('y', String(layout.y + room.rect.y + room.rect.height / 2));
      label.setAttribute('text-anchor', 'middle');
      label.setAttribute('font-size', '360');
      label.setAttribute('class', 'plan-label');
      label.textContent = room.name;
      svg.append(label);
    }
  }
  const north = document.createElementNS(SVG_NS, 'text');
  north.setAttribute('x', String(plate.widthMm - 150));
  north.setAttribute('y', String(-150));
  north.setAttribute('text-anchor', 'end');
  north.setAttribute('font-size', '420');
  north.setAttribute('class', 'plan-label');
  north.textContent = 'N ↑';
  svg.append(north);
  els.planLayer.replaceChildren(svg);
}

// ---------- chrome ----------

function shareUrl() {
  const url = new URL(window.location.href);
  url.search = '';
  url.searchParams.set('project', state.project.slug);
  url.searchParams.set('floor', String(state.floor + 1));
  url.searchParams.set('flat', state.flatId);
  if (state.roomId) url.searchParams.set('room', state.roomId);
  url.searchParams.set('sun', state.sun);
  return url.toString();
}

function syncUrl() {
  if (!state.project) return;
  window.history.replaceState(null, '', shareUrl());
}

async function share() {
  const url = shareUrl();
  try {
    if (navigator.share) {
      await navigator.share({ title: state.project.project.name, url });
      return;
    }
    await navigator.clipboard.writeText(url);
    toast('Link copied. Send it on WhatsApp.');
  } catch (error) {
    if (error?.name === 'AbortError') return;
    window.prompt('Copy this link to share on WhatsApp:', url);
  }
}

// ---------- sheets (focus-trapped dialogs) ----------

let sheetReturnFocus = null;

function openSheet(id) {
  const sheet = $(id);
  if (!sheet || !sheet.hidden) return;
  sheetReturnFocus = document.activeElement;
  sheet.hidden = false;
  const first = sheet.querySelector('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
  first?.focus();
}

function closeSheet(id) {
  const sheet = $(id);
  if (!sheet || sheet.hidden) return;
  sheet.hidden = true;
  if (sheetReturnFocus?.isConnected) sheetReturnFocus.focus();
  sheetReturnFocus = null;
}

function showHintOnce() {
  let seen = false;
  try {
    seen = window.sessionStorage.getItem('planview:project-hint') === '1';
    window.sessionStorage.setItem('planview:project-hint', '1');
  } catch {
    seen = false;
  }
  if (seen) return;
  els.hint.hidden = false;
  window.setTimeout(() => {
    if (state.mode !== 'walk') els.hint.hidden = true;
  }, 5000);
}

let toastTimer = 0;
function toast(message) {
  els.toast.textContent = message;
  els.toast.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    els.toast.hidden = true;
  }, 3200);
}

function showFatal(error) {
  console.error(error);
  els.errorMessage.textContent = `${error?.message || 'Something interrupted the project data.'} Nothing about this project has been changed.`;
  els.errorScreen.hidden = false;
  els.loading.hidden = true;
  els.errorWhatsapp.href = 'https://wa.me/?text=' + encodeURIComponent('Hi, I could not open the project tour. Could you send the floor plan?');
}

void mmToMeters;
