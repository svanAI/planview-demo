// Home page: architectural plate SVG hero, interactive 2D solar shadow study,
// featured project cards with poster stills, and Cal.com builder booking.

import { calComDirectUrl, calComEmbedUrl, CONTACT_EMAIL, mailtoHref } from './booking.js';
import { compassLabel, formatSolarTime, solarEnvironment, solarLabel } from './solar.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

async function main() {
  initCalScheduler();
  initLightStudy();

  let registry = [];
  try {
    registry = (await (await fetch(new URL('../data/projects/index.json', import.meta.url))).json()).projects ?? [];
  } catch {
    registry = [];
  }
  const featured = registry.find((item) => item.slug === 'srk-river-front') ?? registry[0];
  if (featured?.tour) {
    try {
      const shellUrl = new URL(`../data/projects/${featured.slug}/shell.json`, import.meta.url);
      const project = await (await fetch(shellUrl)).json();
      const firstFlatId = project.tower?.flatsPerFloor?.[0] ?? project.flats?.[0]?.id;
      let flatDetail = null;
      if (firstFlatId) {
        try {
          flatDetail = await (await fetch(new URL(`../data/projects/${featured.slug}/${firstFlatId}.json`, import.meta.url))).json();
        } catch {
          flatDetail = null;
        }
      }
      drawArchitecturalPlate(project, flatDetail);
      const hero = document.getElementById('heroTour');
      if (hero) hero.href = `./tour.html?project=${encodeURIComponent(featured.slug)}`;
    } catch {
      drawFallbackPlate();
    }
  } else {
    drawFallbackPlate();
  }
  renderFeatured(registry);
}

function svgEl(tag, attrs = {}, text = '') {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (text) node.textContent = text;
  return node;
}

function drawFallbackPlate() {
  const host = document.getElementById('heroPlate');
  if (!host) return;
  const svg = svgEl('svg', { viewBox: '-60 -60 520 380', preserveAspectRatio: 'xMidYMid meet', role: 'img', 'aria-label': 'Sample architectural floor plan' });
  svg.append(
    svgEl('rect', { x: 0, y: 0, width: 400, height: 260, rx: 10, class: 'plate' }),
    svgEl('rect', { x: 16, y: 16, width: 170, height: 228, rx: 6, class: 'flat' }),
    svgEl('rect', { x: 214, y: 16, width: 170, height: 228, rx: 6, class: 'flat alt' }),
    svgEl('rect', { x: 192, y: 80, width: 16, height: 100, rx: 3, class: 'core' }),
    svgEl('text', { x: 100, y: 130, 'text-anchor': 'middle', 'font-size': 16, class: 'label' }, '3 BHK WEST'),
    svgEl('text', { x: 298, y: 130, 'text-anchor': 'middle', 'font-size': 16, class: 'label' }, '2 BHK EAST'),
  );
  host.replaceChildren(svg);
}

function drawArchitecturalPlate(project, flatDetail) {
  const host = document.getElementById('heroPlate');
  if (!host || !project?.tower?.plate) return;
  const plate = project.tower.plate;
  const pad = 1200;
  const vbW = plate.widthMm + pad * 2;
  const vbH = plate.depthMm + pad * 2;
  const svg = svgEl('svg', {
    viewBox: `${-pad} ${-pad} ${vbW} ${vbH}`,
    preserveAspectRatio: 'xMidYMid meet',
    role: 'img',
    'aria-label': `${project.project.name} typical floor plate drawing`,
  });

  // Outer floor plate & architectural grid ticks
  svg.append(svgEl('rect', { x: 0, y: 0, width: plate.widthMm, height: plate.depthMm, rx: 240, class: 'plate' }));

  // Dimension header line across width
  const widthFt = Math.round(plate.widthMm / 304.8);
  const depthFt = Math.round(plate.depthMm / 304.8);
  svg.append(
    svgEl('line', { x1: 0, y1: -420, x2: plate.widthMm, y2: -420, class: 'dim-line', 'stroke-width': 35 }),
    svgEl('line', { x1: 0, y1: -560, x2: 0, y2: -280, class: 'dim-line', 'stroke-width': 35 }),
    svgEl('line', { x1: plate.widthMm, y1: -560, x2: plate.widthMm, y2: -280, class: 'dim-line', 'stroke-width': 35 }),
    svgEl('text', { x: plate.widthMm / 2, y: -620, 'text-anchor': 'middle', 'font-size': 480, class: 'label' }, `${widthFt}'-0" × ${depthFt}'-0" TYPICAL FLOOR`),
  );

  project.flats.forEach((flat, index) => {
    const l = flat.layout;
    if (!l) return;
    const isHeroFlat = index === 0;
    svg.append(svgEl('rect', {
      x: l.x,
      y: l.y,
      width: l.width,
      height: l.depth,
      rx: 180,
      class: isHeroFlat ? 'sun-fill' : `flat${index % 2 ? ' alt' : ''}`,
      'stroke-width': isHeroFlat ? 55 : 32,
    }));

    if (isHeroFlat && Array.isArray(flatDetail?.rooms)) {
      for (const room of flatDetail.rooms) {
        const rx = l.x + room.rect.x;
        const ry = l.y + room.rect.y;
        svg.append(svgEl('rect', {
          x: rx,
          y: ry,
          width: room.rect.width,
          height: room.rect.height,
          fill: 'rgba(255,253,249,0.52)',
          stroke: '#4a443c',
          'stroke-width': 28,
        }));
        if (room.rect.width >= 1500 && room.rect.height >= 1100) {
          const compact = room.rect.width < 2200;
          svg.append(svgEl('text', {
            x: rx + room.rect.width / 2,
            y: ry + room.rect.height / 2 + (compact ? 95 : 120),
            'text-anchor': 'middle',
            'font-size': compact ? 260 : 340,
            class: 'label',
          }, room.name.split(' ')[0].toUpperCase()));
        }
      }
    } else {
      svg.append(svgEl('text', {
        x: l.x + l.width / 2,
        y: l.y + l.depth / 2 + 140,
        'text-anchor': 'middle',
        'font-size': 460,
        class: 'label',
      }, flat.type));
    }
  });

  if (project.tower.core?.width > 0) {
    const c = project.tower.core;
    svg.append(svgEl('rect', { x: c.x, y: c.y, width: c.width, height: c.depth, rx: 140, class: 'core', 'stroke-width': 35 }));
  }

  // Verified North arrow top-right + 5m paper scale bar bottom-left
  const nx = plate.widthMm + 480;
  svg.append(
    svgEl('circle', { cx: nx, cy: 520, r: 460, fill: '#fffdf9', stroke: '#4a443c', 'stroke-width': 35 }),
    svgEl('polygon', { points: `${nx},140 ${nx + 170},640 ${nx},520 ${nx - 170},640`, fill: '#9a3324' }),
    svgEl('text', { x: nx, y: -80, 'text-anchor': 'middle', 'font-size': 400, class: 'label' }, 'N'),
  );
  const scaleW = Math.min(5000, plate.widthMm * 0.45);
  const sy = plate.depthMm + 520;
  svg.append(
    svgEl('line', { x1: 0, y1: sy, x2: scaleW, y2: sy, stroke: '#1c1a17', 'stroke-width': 80 }),
    svgEl('text', { x: 0, y: sy + 520, 'font-size': 420, class: 'label' }, `${Math.round(scaleW / 1000)} m SCALE · ${(project.focus?.northDeg ?? 0)}° N`),
  );

  host.replaceChildren(svg);
}

// ---------- Interactive 2D Solar Shadow Study ("Know the light") ----------

function initLightStudy() {
  const canvas = document.getElementById('lightCanvas');
  const slider = document.getElementById('homeSunSlider');
  const timeEl = document.getElementById('homeSunTime');
  const metaEl = document.getElementById('homeSunMeta');
  const cards = [...document.querySelectorAll('[data-light-min]')];
  if (!canvas || !slider) return;

  let currentMin = Number(slider.value) || 600;

  const paintSun = (minutes) => {
    currentMin = Number(minutes);
    slider.value = String(currentMin);
    const env = solarEnvironment(currentMin, 0);
    const label = solarLabel(currentMin);
    if (timeEl) timeEl.textContent = formatSolarTime(currentMin);
    if (metaEl) metaEl.textContent = `${label} · ${Math.round(env.altDeg)}° alt · ${Math.round(env.azDeg)}° ${compassLabel(env.azDeg)}`;
    for (const c of cards) {
      c.setAttribute('aria-pressed', String(Math.abs(currentMin - Number(c.dataset.lightMin)) <= 12));
    }
    drawSolarScene(canvas, currentMin, env);
  };

  slider.addEventListener('input', () => paintSun(Number(slider.value)));
  for (const card of cards) {
    card.addEventListener('click', () => paintSun(Number(card.dataset.lightMin)));
  }
  window.addEventListener('resize', () => drawSolarScene(canvas, currentMin, solarEnvironment(currentMin, 0)), { passive: true });
  paintSun(currentMin);
}

function drawSolarScene(canvas, minutes, env) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = Math.max(320, Math.round(rect.width || 520));
  const cssH = Math.round(cssW * (400 / 520));
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }
  ctx.setTransform(dpr * (cssW / 520), 0, 0, dpr * (cssW / 520), 0, 0);
  const W = 520;
  const H = 400;

  // Background subtly warms near golden evening
  const warmMix = Math.max(0, Math.min(1, (minutes - 900) / 180));
  ctx.fillStyle = warmMix > 0.25 ? '#f6ecdf' : '#f4f0e9';
  ctx.fillRect(0, 0, W, H);

  // Subtle architectural grid
  ctx.strokeStyle = 'rgba(207, 196, 179, 0.35)';
  ctx.lineWidth = 0.75;
  for (let gx = 40; gx < W; gx += 40) {
    ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, H); ctx.stroke();
  }
  for (let gy = 40; gy < H; gy += 40) {
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke();
  }

  // Sun projection vector in plan (screen -Y = North, +X = East)
  const rad = (env.azDeg * Math.PI) / 180;
  const sx = Math.sin(rad);
  const sy = -Math.cos(rad);
  const effAlt = Math.max(10, env.altDeg);
  const shadowScale = Math.min(3.2, 1 / Math.tan((effAlt * Math.PI) / 180));

  const castShadow = (bx, by, bw, bh, heightUnits, alpha) => {
    const dx = -sx * heightUnits * shadowScale;
    const dy = -sy * heightUnits * shadowScale;
    ctx.save();
    ctx.fillStyle = `rgba(38, 32, 24, ${alpha.toFixed(3)})`;
    // Hull connecting 4 base corners to offset top corners cleanly
    const c = [[bx, by], [bx + bw, by], [bx + bw, by + bh], [bx, by + bh]];
    const t = c.map(([x, y]) => [x + dx, y + dy]);
    for (let i = 0; i < 4; i += 1) {
      const n = (i + 1) % 4;
      ctx.beginPath();
      ctx.moveTo(c[i][0], c[i][1]);
      ctx.lineTo(c[n][0], c[n][1]);
      ctx.lineTo(t[n][0], t[n][1]);
      ctx.lineTo(t[i][0], t[i][1]);
      ctx.closePath();
      ctx.fill();
    }
    ctx.beginPath();
    t.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  // Neighbour towers flanking West and East (cast real morning/evening shadows across site)
  const westTower = { x: 42, y: 120, w: 64, h: 170, z: 36 };
  const eastTower = { x: 414, y: 105, w: 66, h: 180, z: 34 };
  const homeBox = { x: 168, y: 112, w: 184, h: 176, z: 22 };

  // Plot boundary outline
  ctx.strokeStyle = '#9c9281';
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = 1;
  ctx.strokeRect(142, 86, 236, 228);
  ctx.setLineDash([]);

  // Cast neighbour & home shadows first
  castShadow(westTower.x, westTower.y, westTower.w, westTower.h, westTower.z, 0.14);
  castShadow(eastTower.x, eastTower.y, eastTower.w, eastTower.h, eastTower.z, 0.14);
  castShadow(homeBox.x, homeBox.y, homeBox.w, homeBox.h, homeBox.z, 0.19);

  // Draw neighbour blocks
  for (const [nb, label] of [[westTower, 'NEIGHBOUR W'], [eastTower, 'NEIGHBOUR E']]) {
    ctx.fillStyle = '#e4dccd';
    ctx.strokeStyle = '#9c9281';
    ctx.lineWidth = 1;
    ctx.fillRect(nb.x, nb.y, nb.w, nb.h);
    ctx.strokeRect(nb.x, nb.y, nb.w, nb.h);
    ctx.fillStyle = '#6a6255';
    ctx.font = '600 9px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(label, nb.x + nb.w / 2, nb.y - 8);
  }

  // Sunlit face beam entering East/West/South windows inside the flat
  const sunFromWest = sx < -0.25;
  const sunFromEast = sx > 0.25;
  const beamAlpha = Math.max(0.08, Math.min(0.42, 0.45 - env.altDeg / 140));

  // Main home flat plan cutout
  ctx.fillStyle = '#fffdf9';
  ctx.strokeStyle = '#1c1a17';
  ctx.lineWidth = 2.4;
  ctx.fillRect(homeBox.x, homeBox.y, homeBox.w, homeBox.h);

  // Living + West Balcony room glow during evening light
  if (sunFromWest) {
    ctx.fillStyle = `rgba(217, 118, 42, ${(beamAlpha * 0.95).toFixed(2)})`;
    ctx.fillRect(homeBox.x + 2, homeBox.y + 2, 92, 172);
  } else if (sunFromEast) {
    ctx.fillStyle = `rgba(217, 118, 42, ${(beamAlpha * 0.85).toFixed(2)})`;
    ctx.fillRect(homeBox.x + 96, homeBox.y + 2, 86, 172);
  }

  // Interior walls & rooms
  ctx.strokeRect(homeBox.x, homeBox.y, homeBox.w, homeBox.h);
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  // Vertical partition
  ctx.moveTo(homeBox.x + 96, homeBox.y);
  ctx.lineTo(homeBox.x + 96, homeBox.y + homeBox.h);
  // Living / Balcony horizontal partition
  ctx.moveTo(homeBox.x, homeBox.y + 124);
  ctx.lineTo(homeBox.x + 96, homeBox.y + 124);
  // Master / Kitchen partition
  ctx.moveTo(homeBox.x + 96, homeBox.y + 92);
  ctx.lineTo(homeBox.x + homeBox.w, homeBox.y + 92);
  ctx.stroke();

  // Room labels
  ctx.fillStyle = '#1c1a17';
  ctx.font = '600 10px ui-monospace, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('LIVING', homeBox.x + 48, homeBox.y + 66);
  ctx.fillText('WEST BALCONY', homeBox.x + 48, homeBox.y + 154);
  ctx.fillText('BEDROOM (E)', homeBox.x + 140, homeBox.y + 50);
  ctx.fillText('KITCHEN (E)', homeBox.x + 140, homeBox.y + 138);

  // Solar arc + live sun dot around plot
  const cx = W / 2;
  const cy = H / 2 + 12;
  const arcR = 162;
  ctx.strokeStyle = 'rgba(217, 118, 42, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  for (let m = 390; m <= 1110; m += 15) {
    const p = solarEnvironment(m, 0);
    const pr = (p.azDeg * Math.PI) / 180;
    const px = cx + Math.sin(pr) * arcR;
    const py = cy - Math.cos(pr) * (arcR * 0.78);
    if (m === 390) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // Active Sun dot + ray arrow pointing inward
  const sunX = cx + sx * arcR;
  const sunY = cy + sy * (arcR * 0.78);
  ctx.strokeStyle = '#d9762a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(sunX, sunY);
  ctx.lineTo(cx + sx * 96, cy + sy * 82);
  ctx.stroke();

  ctx.fillStyle = '#d9762a';
  ctx.strokeStyle = '#fffdf9';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(sunX, sunY, 8.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Verified North badge top-right
  ctx.fillStyle = '#fffdf9';
  ctx.strokeStyle = '#cfc4b3';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(W - 36, 36, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#9a3324';
  ctx.beginPath();
  ctx.moveTo(W - 36, 22);
  ctx.lineTo(W - 31, 34);
  ctx.lineTo(W - 41, 34);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#1c1a17';
  ctx.font = '700 9px ui-monospace, Menlo, monospace';
  ctx.fillText('N', W - 36, 46);
}

// ---------- Featured Projects ----------

function renderFeatured(registry) {
  const target = document.getElementById('homeProjects');
  if (!target) return;
  const picks = [
    ...registry.filter((item) => item.tour),
    ...registry.filter((item) => !item.tour),
  ].slice(0, 3);
  target.replaceChildren();
  for (const item of picks) {
    const card = document.createElement(item.tour ? 'a' : 'div');
    card.className = 'work-card';
    if (item.tour) card.href = `./tour.html?project=${encodeURIComponent(item.slug)}`;

    if (item.tour) {
      const thumb = document.createElement('img');
      thumb.className = 'work-card-thumb';
      thumb.alt = `${item.name} 3D building view`;
      thumb.loading = 'lazy';
      thumb.src = new URL(`../data/posters/${encodeURIComponent(item.slug)}-hero.jpg`, import.meta.url).href;
      card.append(thumb);
    }

    const body = document.createElement('div');
    body.className = 'work-card-body';
    const meta = document.createElement('p');
    meta.className = 'meta';
    meta.textContent = `${item.area} · ${item.status}`;
    const name = document.createElement('h3');
    name.textContent = item.name;
    const dev = document.createElement('p');
    dev.textContent = `${item.developer} · ${item.type}`;
    const go = document.createElement('span');
    go.className = 'go';
    go.textContent = item.tour ? 'Open the tour →' : 'Plan pending';
    body.append(meta, name, dev, go);
    card.append(body);
    target.append(card);
  }
}

// ---------- Cal.com Builder Scheduler (Lazy-loaded matching mainWebsite) ----------

function initCalScheduler() {
  const direct = document.getElementById('calDirectLink');
  if (direct) direct.href = calComDirectUrl();
  const frame = document.getElementById('calFrame');
  if (!frame) return;
  const embedSrc = calComEmbedUrl(undefined, 'light');
  if (!embedSrc) return;

  const mount = () => {
    if (!frame.src) frame.src = embedSrc;
  };
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        mount();
        io.disconnect();
      }
    }, { rootMargin: '400px 0px' });
    io.observe(frame);
  } else {
    mount();
  }
  for (const trigger of document.querySelectorAll('a[href="#contact"]')) {
    trigger.addEventListener('click', mount);
  }
  const emailLink = document.querySelector('.closing-links a[href^="mailto:"]');
  if (emailLink) emailLink.href = mailtoHref(`3D walkthrough (${CONTACT_EMAIL})`);
}

main();
