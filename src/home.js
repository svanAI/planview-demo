// Home page: draw the featured project's floor plate and three project cards.

const SVG_NS = 'http://www.w3.org/2000/svg';

async function main() {
  let registry = [];
  try {
    registry = (await (await fetch(new URL('../data/projects/index.json', import.meta.url))).json()).projects ?? [];
  } catch {
    registry = [];
  }
  const featured = registry.find((item) => item.slug === 'srk-river-front') ?? registry[0];
  if (featured?.tour) {
    try {
      const project = await (await fetch(new URL(`../data/projects/${featured.slug}/shell.json`, import.meta.url))).json();
      const plate = document.getElementById('heroPlate');
      const poster = new Image();
      poster.alt = `${project.project.name} tower`;
      poster.className = 'hero-image';
      poster.onload = () => {
        if (!plate) return;
        plate.classList.add('has-photo');
        plate.replaceChildren(poster);
      };
      poster.onerror = () => drawPlate(project);
      poster.src = new URL(`../data/posters/${featured.slug}-hero.jpg`, import.meta.url).href;
      const hero = document.getElementById('heroTour');
      if (hero) hero.href = `./tour.html?project=${encodeURIComponent(featured.slug)}`;
    } catch {
      /* the static hero copy stands without the drawing */
    }
  }
  renderFeatured(registry);
}

function drawPlate(project) {
  const plate = project.tower.plate;
  const pad = 400;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `${-pad} ${-pad} ${plate.widthMm + pad * 2} ${plate.depthMm + pad * 2}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  const base = document.createElementNS(SVG_NS, 'rect');
  base.setAttribute('x', '0');
  base.setAttribute('y', '0');
  base.setAttribute('width', String(plate.widthMm));
  base.setAttribute('height', String(plate.depthMm));
  base.setAttribute('class', 'plate');
  base.setAttribute('rx', '400');
  svg.append(base);
  project.flats.forEach((flat, index) => {
    const layout = flat.layout;
    if (!layout) return;
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', String(layout.x));
    rect.setAttribute('y', String(layout.y));
    rect.setAttribute('width', String(layout.width));
    rect.setAttribute('height', String(layout.depth));
    rect.setAttribute('rx', '300');
    rect.setAttribute('class', `flat${index % 2 ? ' alt' : ''}`);
    svg.append(rect);
    const label = document.createElementNS(SVG_NS, 'text');
    label.setAttribute('x', String(layout.x + layout.width / 2));
    label.setAttribute('y', String(layout.y + layout.depth / 2));
    label.setAttribute('text-anchor', 'middle');
    label.setAttribute('class', 'label');
    label.textContent = flat.type;
    svg.append(label);
  });
  if (project.tower.core?.width > 0) {
    const core = document.createElementNS(SVG_NS, 'rect');
    core.setAttribute('x', String(project.tower.core.x));
    core.setAttribute('y', String(project.tower.core.y));
    core.setAttribute('width', String(project.tower.core.width));
    core.setAttribute('height', String(project.tower.core.depth));
    core.setAttribute('rx', '200');
    core.setAttribute('class', 'core');
    svg.append(core);
  }
  document.getElementById('heroPlate')?.replaceChildren(svg);
}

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
    card.append(meta, name, dev, go);
    target.append(card);
  }
}

main();
