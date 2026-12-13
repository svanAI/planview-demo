// Project tour entry: still-first poster, pre-warmed Three.js, mode/HUD orchestration,
// 3D flat pins, sunrise-to-dusk solar scrubber, eye-level Room & Minimap Walk,
// focus-trapped sheets, and 2D fallback.

import { parseProjectShell, parseFlatPayload, formatFtIn, mmToMeters } from '@planview/spec';
import {
  compassLabel,
  formatSolarTime,
  solarEnvironment,
  solarLabel,
  SUN_DAY_MINUTES,
  SUN_EVENING_MINUTES,
} from './solar.js';
import { whatsappUrl } from './booking.js';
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
  flatPins: $('flatPins'),
  planLayer: $('planLayer'),
  loading: $('loading3d'),
  hudCompassScale: $('hudCompassScale'),
  compassChip: $('compassChip'),
  compassArrow: $('compassArrow'),
  scaleLine: $('scaleLine'),
  scaleLabel: $('scaleLabel'),
  sunHud: $('sunHud'),
  sunToggle: $('sunToggle'),
  sunLabel: $('sunLabel'),
  sunPopover: $('sunPopover'),
  sunRange: $('sunRange'),
  sunTimeReadout: $('sunTimeReadout'),
  sunBearingReadout: $('sunBearingReadout'),
  walkMinimap: $('walkMinimap'),
  minimapSvg: $('minimapSvg'),
  walkStick: $('walkStick'),
  walkStickKnob: $('walkStickKnob'),
  floorRail: $('floorRail'),
  hint: $('hint'),
  hintText: $('hintText'),
  modeToolbar: $('modeToolbar'),
  flatBar: $('flatBar'),
  flatName: $('flatName'),
  flatMeta: $('flatMeta'),
  prevFlat: $('prevFlat'),
  nextFlat: $('nextFlat'),
  allFlats: $('allFlatsBtn'),
  buildingBtn: $('buildingBtn'),
  furnishBtn: $('furnishBtn'),
  exitWalkBtn: $('exitWalkBtn'),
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

function initialSunState() {
  const raw = params.get('sun');
  if (raw === 'evening') return { sun: 'evening', sunMinutes: SUN_EVENING_MINUTES };
  const num = Number(raw);
  if (raw && Number.isFinite(num) && num >= 390 && num <= 1170) {
    return { sun: String(Math.round(num)), sunMinutes: Math.round(num) };
  }
  return { sun: 'day', sunMinutes: SUN_DAY_MINUTES };
}

const initSun = initialSunState();
const state = {
  project: null,
  mode: 'building',
  floor: 0,
  flatId: null,
  roomId: null,
  sun: initSun.sun,
  sunMinutes: initSun.sunMinutes,
  furnished: true,
  opened: false,
  scene: null,
  flatsLoaded: new Map(),
  floorFlats: null,
};

let lastWalkKey = '';

init().catch(showFatal);

async function init() {
  const response = await fetch(new URL(`../data/projects/${encodeURIComponent(slug)}/shell.json`, import.meta.url), { cache: 'no-store' });
  if (!response.ok) throw new Error(`The project could not be loaded (server said ${response.status}).`);
  state.project = parseProjectShell(await response.text());
  const project = state.project;

  const urlFloor = Number(params.get('floor'));
  if (Number.isInteger(urlFloor) && urlFloor >= 1 && urlFloor <= project.tower.floors) state.floor = urlFloor - 1;
  const urlFlat = params.get('flat');
  if (urlFlat && project.flats.some((flatItem) => flatItem.id === urlFlat)) state.flatId = urlFlat;
  if (!state.flatId) state.flatId = project.tower.flatsPerFloor[0];
  state.pendingRoom = params.get('room') || null;

  paintProject();
  paintPoster();
  paintFloorRail();
  paintDetailsFacts();
  paintNearby();
  syncSunUI(state.sunMinutes);

  els.openBtn.addEventListener('click', open3D);
  els.openBtn.disabled = false;
  els.detailsBtn.addEventListener('click', () => {
    openDetails().catch(showFatal);
  });
  els.shareBtn.addEventListener('click', share);

  // Continuous sunrise-to-dusk solar HUD
  els.sunToggle.addEventListener('click', () => {
    const opening = els.sunPopover.hidden;
    els.sunPopover.hidden = !opening;
    els.sunToggle.setAttribute('aria-expanded', String(opening));
  });
  els.sunRange.addEventListener('input', () => {
    applySolarMinutes(Number(els.sunRange.value), { immediate: false });
  });
  els.sunRange.addEventListener('change', () => {
    applySolarMinutes(Number(els.sunRange.value), { immediate: true });
    syncUrl();
  });
  for (const presetBtn of document.querySelectorAll('.sun-preset')) {
    presetBtn.addEventListener('click', () => {
      applySolarMinutes(Number(presetBtn.dataset.minutes), { immediate: true });
      syncUrl();
    });
  }
  document.addEventListener('pointerdown', (event) => {
    if (!els.sunPopover.hidden && !els.sunHud.contains(event.target)) {
      els.sunPopover.hidden = true;
      els.sunToggle.setAttribute('aria-expanded', 'false');
    }
  });

  els.prevFlat.addEventListener('click', () => stepFlat(-1));
  els.nextFlat.addEventListener('click', () => stepFlat(1));
  els.allFlats.addEventListener('click', () => openFlats());
  els.buildingBtn.addEventListener('click', () => setMode('building'));
  els.exitWalkBtn.addEventListener('click', () => setMode('flat'));
  els.furnishBtn.addEventListener('click', () => {
    state.furnished = !state.furnished;
    paintFurnishBtn();
    state.scene?.setFurnished(state.furnished);
  });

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

  bindWalkStick();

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
      if (!els.sunPopover.hidden) {
        els.sunPopover.hidden = true;
        els.sunToggle.setAttribute('aria-expanded', 'false');
        return;
      }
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

  // Warm the Three.js scene module silently during idle time while viewing poster
  // (never instantiates WebGL or fetches flat JSON until the buyer taps Open in 3D).
  if (!navigator.connection?.saveData) {
    const prewarm = () => { void import('./project-scene.js'); };
    if (window.requestIdleCallback) window.requestIdleCallback(prewarm, { timeout: 1800 });
    else window.setTimeout(prewarm, 900);
  }
}

function flat() {
  return state.project.flats.find((item) => item.id === state.flatId) ?? state.project.flats[0];
}

// ---------- streaming ----------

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
  els.errorWhatsapp.href = whatsappUrl(visit);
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

function scrollActiveFloorIntoView() {
  const rail = els.floorRail;
  if (!rail || rail.hidden) return;
  const active = rail.querySelector('[aria-pressed="true"]');
  if (active) {
    rail.scrollTop = Math.max(0, active.offsetTop - rail.clientHeight / 2 + active.clientHeight / 2);
  }
}

function paintFloorRail() {
  const project = state.project;
  els.floorRail.replaceChildren();
  for (let floor = project.tower.floors; floor >= 1; floor -= 1) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = String(floor);
    button.setAttribute('aria-label', `Floor ${floor}`);
    button.setAttribute('aria-pressed', String(floor - 1 === state.floor));
    button.addEventListener('click', () => setFloor(floor - 1));
    els.floorRail.append(button);
  }
  requestAnimationFrame(scrollActiveFloorIntoView);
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
  const bar = els.flatBar.hidden ? 0 : els.flatBar.offsetHeight + 10;
  const toolbar = els.modeToolbar.hidden ? 0 : els.modeToolbar.offsetHeight + 14;
  document.documentElement.style.setProperty('--tour-bottom-inset', `${bar + toolbar + 10}px`);
}

function paintFurnishBtn() {
  els.furnishBtn.setAttribute('aria-pressed', String(state.furnished));
  els.furnishBtn.textContent = state.furnished ? 'Furnished' : 'Empty';
}

function paintFlatBar() {
  const flatItem = flat();
  if (!flatItem) return;
  const hideForMode = state.mode === 'building' || state.mode === 'explode' || state.mode === 'nearby';
  els.flatBar.hidden = hideForMode || (!state.opened && hasWebGL2());
  els.flatName.textContent = `${flatItem.name} · Floor ${state.floor + 1}`;
  els.flatMeta.textContent = `${flatItem.type} · ${flatItem.areaSqft ?? '—'} sq ft · ${flatItem.facing ?? ''} facing`;
  els.exitWalkBtn.hidden = state.mode !== 'walk';
  paintFurnishBtn();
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
  state.mode = 'flat';
  state.scene?.showFloor(floor);
  state.scene?.setFlat(flatId);
  state.scene?.setMode('flat');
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
    state.mode = 'one-floor';
    state.scene.showFloor(state.floor);
    state.scene.setMode('one-floor');
  } else {
    paintPlanSVG();
  }
  paintFloorRail();
  paintFlatBar();
  paintModeToolbar();
  syncUrl();
}

function stepFlat(direction) {
  const ids = state.project.tower.flatsPerFloor;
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

  const isWalk = mode === 'walk';
  els.floorRail.hidden = isWalk || !state.opened;
  if (!els.floorRail.hidden) requestAnimationFrame(scrollActiveFloorIntoView);
  els.sunHud.classList.toggle('walk-dock', isWalk);
  els.walkMinimap.hidden = !isWalk;
  els.walkStick.hidden = !isWalk;

  if (mode === 'building') {
    state.scene?.setMode('building');
    els.flatBar.hidden = true;
    els.flatPins.hidden = true;
    els.hint.hidden = true;
  } else if (mode === 'one-floor') {
    state.scene?.setMode('one-floor');
    state.scene?.showFloor(state.floor);
    els.flatBar.hidden = false;
    els.flatPins.hidden = false;
    els.hint.hidden = true;
    paintFlatBar();
  } else if (mode === 'explode') {
    state.scene?.setMode('explode');
    els.flatBar.hidden = true;
    els.flatPins.hidden = true;
    els.hint.hidden = true;
  } else if (mode === 'flat') {
    state.scene?.setFlat(state.flatId);
    state.scene?.setMode('flat');
    els.flatBar.hidden = false;
    els.flatPins.hidden = true;
    els.hint.hidden = true;
    paintFlatBar();
  } else if (mode === 'walk') {
    state.scene?.setFlat(state.flatId, { preserveWalk: true });
    state.scene?.setMode('walk');
    els.flatBar.hidden = false;
    els.flatPins.hidden = true;
    els.hint.hidden = true;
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

function syncSunUI(minutes) {
  const northDeg = state.project?.focus?.northDeg ?? 0;
  const env = solarEnvironment(minutes, northDeg);
  const label = solarLabel(minutes);
  state.sunMinutes = Math.round(minutes);
  state.sun = Math.abs(state.sunMinutes - SUN_DAY_MINUTES) <= 5
    ? 'day'
    : Math.abs(state.sunMinutes - SUN_EVENING_MINUTES) <= 5
      ? 'evening'
      : String(state.sunMinutes);
  els.sunLabel.textContent = label;
  els.sunToggle.setAttribute('aria-pressed', String(state.sun !== 'day'));
  els.sunRange.value = String(state.sunMinutes);
  els.sunTimeReadout.textContent = env.timeText;
  els.sunBearingReadout.textContent = `${label} · ${Math.round(env.azDeg)}° ${compassLabel(env.azDeg)}`;
  for (const presetBtn of document.querySelectorAll('.sun-preset')) {
    const m = Number(presetBtn.dataset.minutes);
    presetBtn.setAttribute('aria-pressed', String(Math.abs(state.sunMinutes - m) <= 10));
  }
}

function applySolarMinutes(minutes, { immediate = false } = {}) {
  syncSunUI(minutes);
  state.scene?.setSolarMinutes(minutes, { immediate });
  if (!state.scene) paintPlanSVG();
}

// ---------- Dynamic HUD, Flat Pins, Walk Minimap & Stick ----------

function handleHudUpdate({ compassDeg, scaleMeters, scalePx, flatPins }) {
  els.compassArrow.style.transform = `rotate(${-compassDeg.toFixed(1)}deg)`;
  els.scaleLine.style.width = `${clamp(scalePx, 36, 120)}px`;
  els.scaleLabel.textContent = `${scaleMeters} m`;

  if (state.mode !== 'one-floor' || !flatPins?.length) {
    els.flatPins.hidden = true;
    return;
  }
  els.flatPins.hidden = false;
  const existing = new Map([...els.flatPins.children].map((n) => [n.dataset.flatId, n]));
  const nextChildren = [];
  for (const pin of flatPins) {
    const flatItem = state.project.flats.find((f) => f.id === pin.id);
    if (!flatItem || !pin.visible) continue;
    let btn = existing.get(pin.id);
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'flat-pin';
      btn.dataset.flatId = pin.id;
      const numMatch = /\bFlat\s+([A-Za-z0-9]+)/i.exec(flatItem.name);
      const badge = document.createElement('span');
      badge.className = 'flat-pin-badge';
      badge.textContent = numMatch ? numMatch[1] : flatItem.name.slice(0, 2);
      const text = document.createElement('span');
      text.textContent = flatItem.type;
      const meta = document.createElement('span');
      meta.className = 'flat-pin-meta';
      meta.textContent = flatItem.areaSqft ? `${flatItem.areaSqft} sq ft` : '';
      btn.append(badge, text, meta);
      btn.addEventListener('click', () => selectFlat(pin.id, state.floor));
    }
    btn.setAttribute('aria-pressed', String(pin.active));
    btn.style.transform = `translate(${pin.x.toFixed(1)}px, ${pin.y.toFixed(1)}px) translate(-50%, -100%)`;
    nextChildren.push(btn);
  }
  els.flatPins.replaceChildren(...nextChildren);
}

function handleWalkUpdate(walkState) {
  if (!walkState) {
    els.walkMinimap.hidden = true;
    lastWalkKey = '';
    return;
  }
  els.walkMinimap.hidden = false;
  if (walkState.roomId && walkState.roomId !== state.roomId) {
    state.roomId = walkState.roomId;
    paintRoomChips();
  }

  const { grid, rooms, furnished, lx, lz, yaw } = walkState;
  if (!grid) return;

  const key = `${state.flatId}:${furnished}:${rooms.length}`;
  if (key !== lastWalkKey) {
    lastWalkKey = key;
    const svg = els.minimapSvg;
    const pad = 0.3;
    const vx = grid.minX - pad;
    const vz = grid.minZ - pad;
    const vw = grid.maxX - grid.minX + pad * 2;
    const vh = grid.maxZ - grid.minZ + pad * 2;
    svg.setAttribute('viewBox', `${vx.toFixed(2)} ${vz.toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}`);
    svg.replaceChildren();

    for (const room of rooms) {
      const r = document.createElementNS(SVG_NS, 'rect');
      r.setAttribute('x', mmToMeters(room.rect.x).toFixed(2));
      r.setAttribute('y', mmToMeters(room.rect.y).toFixed(2));
      r.setAttribute('width', mmToMeters(room.rect.width).toFixed(2));
      r.setAttribute('height', mmToMeters(room.rect.height).toFixed(2));
      r.setAttribute('data-minimap-room', room.id);
      r.setAttribute('class', `minimap-room${room.id === walkState.roomId ? ' active' : ''}`);
      r.addEventListener('click', () => {
        state.roomId = room.id;
        state.scene?.setRoom(room.id);
        paintRoomChips();
        syncUrl();
      });
      svg.append(r);
    }
    for (const fb of grid.furnBoxes) {
      if (!fb.fixed && !furnished) continue;
      const fr = document.createElementNS(SVG_NS, 'rect');
      fr.setAttribute('x', fb.minX.toFixed(2));
      fr.setAttribute('y', fb.minZ.toFixed(2));
      fr.setAttribute('width', (fb.maxX - fb.minX).toFixed(2));
      fr.setAttribute('height', (fb.maxZ - fb.minZ).toFixed(2));
      fr.setAttribute('class', 'minimap-furn');
      svg.append(fr);
    }
    for (const wall of grid.walls) {
      const wr = document.createElementNS(SVG_NS, 'rect');
      wr.setAttribute('x', wall.minX.toFixed(2));
      wr.setAttribute('y', wall.minZ.toFixed(2));
      wr.setAttribute('width', Math.max(0.06, wall.maxX - wall.minX).toFixed(2));
      wr.setAttribute('height', Math.max(0.06, wall.maxZ - wall.minZ).toFixed(2));
      wr.setAttribute('class', 'minimap-wall');
      svg.append(wr);
    }

    const agent = document.createElementNS(SVG_NS, 'g');
    agent.setAttribute('id', 'minimapAgent');
    const cone = document.createElementNS(SVG_NS, 'path');
    cone.setAttribute('d', 'M0 0 L-0.95 1.7 A1.95 1.95 0 0 1 0.95 1.7 Z');
    cone.setAttribute('class', 'minimap-fov');
    const dot = document.createElementNS(SVG_NS, 'circle');
    dot.setAttribute('r', '0.24');
    dot.setAttribute('class', 'minimap-dot');
    agent.append(cone, dot);
    svg.append(agent);
  }

  for (const r of els.minimapSvg.querySelectorAll('[data-minimap-room]')) {
    r.classList.toggle('active', r.getAttribute('data-minimap-room') === walkState.roomId);
  }
  const agent = $('minimapAgent');
  if (agent) {
    const deg = -(yaw * 180) / Math.PI;
    agent.setAttribute('transform', `translate(${lx.toFixed(2)} ${lz.toFixed(2)}) rotate(${deg.toFixed(1)})`);
  }
}

function bindWalkStick() {
  const pad = els.walkStick;
  const knob = els.walkStickKnob;
  let activePointer = null;
  const maxR = 32;

  const updateStick = (clientX, clientY) => {
    const rect = pad.getBoundingClientRect();
    let dx = (clientX - (rect.left + rect.width / 2)) / maxR;
    let dy = -(clientY - (rect.top + rect.height / 2)) / maxR;
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    const x = Math.abs(dx) < 0.14 ? 0 : dx;
    const y = Math.abs(dy) < 0.14 ? 0 : dy;
    knob.style.transform = `translate(${(x * maxR).toFixed(1)}px, ${(-y * maxR).toFixed(1)}px)`;
    state.scene?.setStick(x, y);
  };

  const resetStick = () => {
    activePointer = null;
    knob.style.transform = 'translate(0px, 0px)';
    state.scene?.setStick(0, 0);
  };

  pad.addEventListener('pointerdown', (event) => {
    event.stopPropagation();
    activePointer = event.pointerId;
    pad.setPointerCapture(event.pointerId);
    updateStick(event.clientX, event.clientY);
  });
  pad.addEventListener('pointermove', (event) => {
    if (event.pointerId !== activePointer) return;
    event.stopPropagation();
    updateStick(event.clientX, event.clientY);
  });
  pad.addEventListener('pointerup', (event) => {
    if (event.pointerId === activePointer) resetStick();
  });
  pad.addEventListener('pointercancel', resetStick);
}

// ---------- 3D Boot & 2D Fallback ----------

async function open3D() {
  if (state.opened) return;
  if (!hasWebGL2()) {
    await enter2D();
    return;
  }
  els.loading.hidden = false;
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
      onHudUpdate: handleHudUpdate,
      onWalkUpdate: handleWalkUpdate,
    });
    state.scene.setSolarMinutes(state.sunMinutes, { immediate: true });
    state.opened = true;
    els.poster.hidden = true;
    els.tourLayer.hidden = false;
    els.floorRail.hidden = false;
    els.hudCompassScale.hidden = false;
    els.sunHud.hidden = false;
    els.modeToolbar.hidden = false;
    els.loading.hidden = true;

    if (params.get('flat') || params.get('room') || params.get('floor')) {
      await ensureFloorFlats();
      await ensureFlat(state.flatId);
      if (state.pendingRoom && flat().rooms?.some((room) => room.id === state.pendingRoom)) {
        state.roomId = state.pendingRoom;
      }
      state.pendingRoom = null;
      state.mode = 'flat';
      state.scene.showFloor(state.floor);
      state.scene.setFlat(state.flatId);
      state.scene.setMode('flat');
      if (state.roomId) state.scene.setRoom(state.roomId);
      els.flatBar.hidden = false;
    } else {
      state.mode = 'building';
      state.scene.setMode('building');
      els.flatBar.hidden = true;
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
  state.scene?.dispose?.();
  state.scene = null;
  state.mode = 'one-floor';
  els.loading.hidden = true;
  els.poster.hidden = true;
  els.tourLayer.hidden = true;
  els.tourLayer.classList.remove('ready');
  els.planLayer.hidden = false;
  els.floorRail.hidden = false;
  els.modeToolbar.hidden = true;
  els.flatBar.hidden = false;
  els.hudCompassScale.hidden = true;
  els.sunHud.hidden = true;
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
    els.hint.hidden = true;
  }, 4500);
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
  els.errorWhatsapp.href = whatsappUrl('Hi, I could not open the project tour. Could you send the floor plan?');
}
