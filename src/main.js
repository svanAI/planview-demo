// Buyer tour entry. Boots the Spec, paints the interactive 2D plan
// immediately, upgrades to 3D when WebGL2 exists, and wires every control to
// the one navigation model and the session-only state.

import { parseSpec, SpecError } from '@planview/spec';
import { createNavigation } from './navigation.js';
import { createSessionState } from './session-state.js';
import { createPlan2D } from './fallback-2d.js';
import { buildShareUrl, parseShareState } from './share-link.js';
import { fitBed, bedFootprint, BEDS } from './furniture-fit.js';
import { clamp } from './util.js';

const $ = (id) => document.getElementById(id);

const els = {
  app: $('app'),
  topbar: $('flatTitle'),
  stage: $('stage'),
  planLayer: $('planLayer'),
  tourLayer: $('tourLayer'),
  dimCallout: $('dimCallout'),
  dimRoom: $('dimRoom'),
  dimValue: $('dimValue'),
  modeBanner: $('modeBanner'),
  hint: $('hint'),
  loading: $('loading'),
  roomChips: $('roomChips'),
  sunToggle: $('sunToggle'),
  sunLabel: $('sunLabel'),
  quizChip: $('quizChip'),
  quizSheet: $('quizSheet'),
  quizClose: $('quizClose'),
  quizRoomLine: $('quizRoomLine'),
  quizAnswer: $('quizAnswer'),
  bookVisit: $('bookVisit'),
  shareBtn: $('shareBtn'),
  backBtn: $('backBtn'),
  errorScreen: $('errorScreen'),
  errorMessage: $('errorMessage'),
  errorWhatsapp: $('errorWhatsapp'),
  retryBtn: $('retryBtn'),
  toast: $('toast'),
};

let spec;
let nav;
let session;
let plan;
let tour = null;
let quizOpen = false;
let bedChoice = 'queen';
let hintTimer = 0;

init().catch(showFatal);

async function init() {
  const response = await fetch(new URL('../data/spec.json', import.meta.url), { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`The plan could not be loaded (server said ${response.status}).`);
  }
  spec = parseSpec(await response.text());
  nav = createNavigation(spec);

  const share = parseShareState(window.location.search);
  const sameFlat = !share.unit || share.unit === spec.flat.id;
  session = createSessionState(sameFlat && share.sun ? share.sun : 'day');
  if (sameFlat && share.room && nav.byId.has(share.room)) {
    nav.select(share.room);
  }

  paintTitle();
  paintContactLinks();

  plan = createPlan2D({
    container: els.planLayer,
    spec,
    nav,
    onSelectRoom: selectRoom,
  });

  buildRoomChips();
  wireControls();

  nav.subscribe(onSelection);
  session.subscribe(onSessionChange);
  onSessionChange();
  onSelection(nav.selectedId);

  await start3D();
}

function paintTitle() {
  const area = spec.flat.areaSqft ? ` · ${formatNumber(spec.flat.areaSqft)} sq ft` : '';
  const type = spec.flat.type ? ` · ${spec.flat.type}` : '';
  els.topbar.innerHTML = '';
  const strong = document.createElement('strong');
  strong.textContent = spec.flat.name;
  const quiet = document.createElement('span');
  quiet.className = 'quiet';
  quiet.textContent = `${type}${area}`;
  els.topbar.append(strong, quiet);
  document.title = `${spec.flat.name} · ${spec.project.name} — planview`;
}

function paintContactLinks() {
  const viewLink = buildShareUrl(
    { unitId: spec.flat.id, roomId: nav.selectedId, sun: session.sun },
    `${window.location.origin}/`,
  );
  const visitMessage = `Hi, I'd like to book a visit for flat ${spec.flat.name} at ${spec.project.name}. I opened the tour: ${viewLink}`;
  els.bookVisit.href = `https://wa.me/?text=${encodeURIComponent(visitMessage)}`;

  const escapeMessage = `Hi, I could not open the tour link for flat ${spec.flat.name} at ${spec.project.name}. Could you send the floor plan?`;
  els.errorWhatsapp.href = `https://wa.me/?text=${encodeURIComponent(escapeMessage)}`;
}

function buildRoomChips() {
  els.roomChips.replaceChildren();
  for (const room of nav.order) {
    const chip = document.createElement('button');
    chip.className = 'chip';
    chip.type = 'button';
    chip.setAttribute('aria-pressed', 'false');
    chip.dataset.roomId = room.id;
    chip.textContent = room.name;
    chip.addEventListener('click', () => selectRoom(room.id));
    els.roomChips.append(chip);
  }
}

function wireControls() {
  els.sunToggle.addEventListener('click', () => session.toggleSun());
  els.quizChip.addEventListener('click', openQuiz);
  els.quizClose.addEventListener('click', closeQuiz);
  els.shareBtn.addEventListener('click', share);
  els.backBtn.addEventListener('click', () => {
    if (window.history.length > 1) window.history.back();
    else toast('Use your browser back button to return to the brochure.');
  });
  els.retryBtn.addEventListener('click', () => window.location.reload());

  for (const input of els.quizSheet.querySelectorAll('input[name="bed"]')) {
    input.addEventListener('change', () => {
      if (!input.checked) return;
      bedChoice = input.value;
      session.setAnswer(nav.selectedId, bedChoice);
      refreshQuiz();
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && quizOpen) closeQuiz();
  });

  // Keep keyboard focus inside the quiz sheet while it is open.
  els.quizSheet.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const focusable = els.quizSheet.querySelectorAll('button, input');
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
}

function selectRoom(roomId) {
  nav.select(roomId);
}

function onSelection(roomId) {
  const room = nav.byId.get(roomId);
  if (!room) return;
  els.dimRoom.textContent = room.name;
  els.dimValue.textContent = room.label;
  els.dimCallout.hidden = false;
  if (!tour) els.dimCallout.style.transform = 'translate3d(0, 0, 0)';

  for (const chip of els.roomChips.children) {
    const active = chip.dataset.roomId === roomId;
    chip.setAttribute('aria-pressed', String(active));
    if (active) chip.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  plan?.setSelected(roomId);
  if (tour) tour.selectRoom(roomId);
  if (quizOpen) refreshQuiz();
  syncUrl();
}

function onSessionChange() {
  plan?.setSun(session.sun);
  tour?.setSun(session.sun);
  const evening = session.sun === 'evening';
  els.sunToggle.setAttribute('aria-pressed', String(evening));
  els.sunLabel.textContent = evening ? 'Evening' : 'Daylight';
  if (quizOpen) refreshQuiz();
  syncUrl();
}

function syncUrl() {
  if (!spec || !nav || !session) return;
  const url = buildShareUrl({ unitId: spec.flat.id, roomId: nav.selectedId, sun: session.sun });
  window.history.replaceState(null, '', url);
}

// ---------- 3D upgrade / 2D fallback ----------

async function start3D() {
  if (!hasWebGL2()) {
    enter2D('2D plan mode — same flat, same numbers');
    return;
  }
  try {
    const module = await import('./scene.js');
    tour = module.createTour3D({
      container: els.tourLayer,
      spec,
      nav,
      onSelectRoom: selectRoom,
    });
    tour.setSun(session.sun, { animate: false });
    if (nav.selectedId !== nav.defaultRoomId) {
      tour.selectRoom(nav.selectedId, { animate: false });
    } else {
      // Whole-Flat cold open with one gentle camera settle (D40).
      tour.showFlat({ animate: true, settle: true });
    }
    tour.onAfterRender(positionCallout);
    maybeShowHint();

    els.tourLayer.classList.add('ready');
    els.tourLayer.removeAttribute('aria-hidden');
    els.planLayer.hidden = true;
    els.loading.hidden = true;
    els.modeBanner.hidden = true;

    tour.element.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      enter2D('3D paused — showing the 2D plan. Tap to reload 3D.');
      els.modeBanner.addEventListener('click', () => window.location.reload(), { once: true });
      els.modeBanner.style.cursor = 'pointer';
    });
    positionCallout();
  } catch (error) {
    console.error(error);
    enter2D('3D could not start — showing the same flat as a 2D plan.');
  }
}

function enter2D(message) {
  els.tourLayer.hidden = true;
  els.planLayer.hidden = false;
  els.loading.hidden = true;
  els.modeBanner.textContent = message;
  els.modeBanner.hidden = false;
  els.dimCallout.style.transform = 'translate3d(0, 0, 0)';
  if (tour) {
    tour.dispose?.();
    tour = null;
  }
}

function hasWebGL2() {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2'));
  } catch {
    return false;
  }
}

function positionCallout() {
  if (!tour) return;
  const point = tour.screenPosition(nav.selectedId);
  if (!point || !point.visible) {
    els.dimCallout.style.transform = 'translate3d(0, 0, 0)';
    return;
  }
  const maxX = Math.max(12, els.stage.clientWidth - 190);
  const maxY = Math.max(12, els.stage.clientHeight - 70);
  const x = clamp(point.x - 40, 12, maxX);
  const y = clamp(point.y - 58, 12, maxY);
  els.dimCallout.style.transform = `translate3d(${x - 16}px, ${y - 16}px, 0)`;
}

// ---------- Quiz ----------

function openQuiz() {
  quizOpen = true;
  els.quizSheet.hidden = false;
  const stored = session.getAnswer(nav.selectedId);
  if (stored) bedChoice = stored.bedId;
  setRadio(bedChoice);
  refreshQuiz();
  els.quizClose.focus();
}

function closeQuiz() {
  quizOpen = false;
  els.quizSheet.hidden = true;
  plan?.showBed(null);
  tour?.clearBed?.();
  els.quizChip.focus();
}

function setRadio(bedId) {
  for (const input of els.quizSheet.querySelectorAll('input[name="bed"]')) {
    input.checked = input.value === bedId;
  }
}

function refreshQuiz() {
  if (!quizOpen) return;
  const room = nav.selected;
  const bedId = session.getAnswer(room.id)?.bedId ?? bedChoice;
  setRadio(bedId);
  const bed = BEDS[bedId] ?? BEDS.queen;
  const result = fitBed(room, bed);
  els.quizRoomLine.textContent = `Checking ${room.name} — ${room.label}.`;
  els.quizAnswer.textContent = result.message;
  els.quizAnswer.classList.toggle('yes', result.fits);
  els.quizAnswer.classList.toggle('no', !result.fits);

  if (result.fits) {
    const footprint = bedFootprint(room, bed, result.orientation);
    plan?.showBed(footprint);
    tour?.showBed(room.id, bed, footprint);
  } else {
    plan?.showBed(null);
    tour?.clearBed?.();
  }
}

// ---------- Chrome ----------

function maybeShowHint() {
  let seen = false;
  try {
    seen = window.sessionStorage.getItem('planview:hint') === '1';
    window.sessionStorage.setItem('planview:hint', '1');
  } catch {
    seen = false;
  }
  if (seen) return;
  els.hint.hidden = false;
  hintTimer = window.setTimeout(() => {
    els.hint.hidden = true;
  }, 6000);
}

async function share() {
  const url = buildShareUrl({ unitId: spec.flat.id, roomId: nav.selectedId, sun: session.sun });
  const title = `${spec.flat.name} — ${spec.project.name}`;
  try {
    if (navigator.share) {
      await navigator.share({ title, text: 'See this flat exactly as it is planned.', url });
      return;
    }
    await navigator.clipboard.writeText(url);
    toast('Link copied — send it on WhatsApp.');
  } catch (error) {
    if (error?.name === 'AbortError') return;
    window.prompt('Copy this link to share on WhatsApp:', url);
  }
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
  const escape = 'Hi, I could not open the tour link. Could you send the floor plan?';
  els.errorWhatsapp.href = `https://wa.me/?text=${encodeURIComponent(escape)}`;
  const message = error instanceof SpecError
    ? error.message
    : error?.message || 'Something interrupted the plan.';
  els.errorMessage.textContent = `${message} The tour has not loaded — nothing about this flat has been changed.`;
  els.errorScreen.hidden = false;
  els.loading.hidden = true;
}

window.addEventListener('resize', () => {
  if (tour) {
    tour.resize();
    positionCallout();
  }
});

const formatNumber = (n) => new Intl.NumberFormat('en-IN').format(n);
