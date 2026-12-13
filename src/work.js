// Work page: the 10 researched projects plus the Pristinia demo, with honest
// plan status from the registry.

import { whatsappUrl } from './booking.js';

const dataUrl = (path) => new URL(`../${path.replace(/^\/+/, '')}`, import.meta.url).href;

const IMAGES = {
  'srk-river-front': '/data/posters/srk-river-front-hero.jpg',
  'jubilee-shubha-tulasi': '/data/posters/jubilee-shubha-tulasi-hero.jpg',
  'pristinia-2bhk': '/data/posters/pristinia-2bhk-hero.jpg',
  'aishwarya-varamala': '/data/posters/aishwarya-varamala-hero.jpg',
  'ramky-one-genext': '/data/posters/ramky-one-genext-hero.jpg',
  'csr-ashvattha': '/data/posters/csr-ashvattha-hero.jpg',
  'vasavi-metropolis': '/data/posters/vasavi-metropolis-hero.jpg',
  'vasavi-crown-east': '/data/posters/vasavi-crown-east-hero.jpg',
  'sathvais-ashok-jubilant': '/data/posters/sathvais-ashok-jubilant-hero.jpg',
  'megha-sreevenam': '/data/posters/megha-sreevenam-hero.jpg',
};

async function main() {
  const target = document.getElementById('workList');
  let registry = [];
  try {
    registry = (await (await fetch(dataUrl('data/projects/index.json'))).json()).projects ?? [];
  } catch {
    target.innerHTML = '<p class="work-loading">The project list could not be loaded. Please try again.</p>';
    return;
  }
  target.replaceChildren();
  const areas = [...new Set(registry.map((item) => item.area))];
  const filterHost = document.getElementById('workFilters');
  let activeArea = 'All';

  function applyFilter() {
    for (const card of target.querySelectorAll('.project-card')) {
      card.hidden = activeArea !== 'All' && card.dataset.area !== activeArea;
    }
  }

  if (filterHost) {
    filterHost.replaceChildren();
    for (const area of ['All', ...areas]) {
      const count = area === 'All' ? registry.length : registry.filter((item) => item.area === area).length;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'work-filter';
      button.setAttribute('aria-pressed', String(area === activeArea));
      button.textContent = `${area} · ${count}`;
      button.addEventListener('click', () => {
        activeArea = area;
        for (const other of filterHost.querySelectorAll('.work-filter')) {
          other.setAttribute('aria-pressed', String(other === button));
        }
        applyFilter();
      });
      filterHost.append(button);
    }
  }

  for (const item of registry) {
    const card = document.createElement('article');
    card.className = 'project-card';
    card.dataset.area = item.area;

    const thumb = document.createElement('div');
    thumb.className = 'project-thumb';
    if (IMAGES[item.slug]) {
      const img = document.createElement('img');
      img.src = dataUrl(IMAGES[item.slug]);
      img.alt = `${item.name} plan`;
      img.loading = 'lazy';
      thumb.append(img);
    } else {
      card.classList.add('no-image');
      const ph = document.createElement('span');
      ph.className = 'placeholder';
      ph.textContent = 'Plan not published yet';
      thumb.append(ph);
    }

    const body = document.createElement('div');
    body.className = 'project-body';
    const area = document.createElement('p');
    area.className = 'project-area';
    area.textContent = item.area;
    const name = document.createElement('h2');
    name.textContent = item.name;
    const dev = document.createElement('p');
    dev.className = 'project-dev';
    dev.textContent = `${item.developer} · ${item.status}`;
    const facts = document.createElement('ul');
    facts.className = 'project-facts';
    for (const fact of [item.type, item.tour ? 'Eye-level walk' : 'Awaiting sized plan']) {
      const li = document.createElement('li');
      li.textContent = fact;
      facts.append(li);
    }
    const plan = document.createElement('p');
    plan.className = 'project-plan';
    const tag = document.createElement('span');
    tag.className = `tag ${item.tour ? 'ready' : 'pending'}`;
    tag.textContent = item.tour ? 'Tour ready' : 'Plan pending';
    plan.append(tag, document.createTextNode(item.planStatus));
    const actions = document.createElement('div');
    actions.className = 'project-actions';
    if (item.tour) {
      const open = document.createElement('a');
      open.className = 'cta';
      open.href = `./tour.html?project=${encodeURIComponent(item.slug)}`;
      open.textContent = 'Open tour';
      actions.append(open);
    } else {
      const ask = document.createElement('a');
      ask.className = 'pill';
      ask.href = whatsappUrl(`Hi planview, can you share the floor plan and tour for ${item.name} (${item.area})?`);
      ask.target = '_blank';
      ask.rel = 'noopener';
      ask.textContent = 'Ask for this plan';
      actions.append(ask);
    }
    const source = document.createElement('p');
    source.className = 'project-source';
    source.textContent = `Source: ${item.source} · captured 2026-12-13`;

    body.append(area, name, dev, facts, plan, actions, source);
    card.append(thumb, body);
    target.append(card);
  }
}

main();
