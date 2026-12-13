// Interactive 2D plan — built from the same Spec and the same navigation
// model as the 3D tour. It is both the no-WebGL2 fallback and the immediate
// first paint while 3D loads (D26: never a blank spinner).

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * @param {{
 *   container: HTMLElement,
 *   spec: any,
 *   nav: ReturnType<import('./navigation.js').createNavigation>,
 *   onSelectRoom?: (roomId: string) => void,
 * }} options
 */
export function createPlan2D({ container, spec, nav, onSelectRoom }) {
  const bounds = nav.flatBounds;
  const pad = 500;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'plan-svg');
  svg.setAttribute('viewBox', `${bounds.x - pad} ${bounds.y - pad} ${bounds.width + pad * 2} ${bounds.height + pad * 2}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('role', 'group');
  svg.setAttribute('aria-label', 'Floor plan of the flat');

  /** @type {Map<string, SVGRectElement>} */
  const roomRects = new Map();

  for (const room of nav.rooms) {
    const { x, y, width, height } = room.rect;
    const group = document.createElementNS(SVG_NS, 'g');
    group.setAttribute('role', 'button');
    group.setAttribute('tabindex', '0');
    group.setAttribute('aria-label', `${room.name}, ${room.label}`);
    group.dataset.roomId = room.id;

    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', String(x));
    rect.setAttribute('y', String(y));
    rect.setAttribute('width', String(width));
    rect.setAttribute('height', String(height));
    rect.setAttribute('class', `plan-room kind-${room.kind}`);
    rect.dataset.roomId = room.id;
    roomRects.set(room.id, rect);

    const narrow = width < 1700;
    const nameSize = narrow ? 240 : 320;
    const showDims = width > 1600 && height > 1600;
    let lines = [room.name];
    if (narrow && room.name.includes(' ')) {
      const words = room.name.split(' ');
      const split = Math.ceil(words.length / 2);
      lines = [words.slice(0, split).join(' '), words.slice(split).join(' ')];
    }
    group.append(rect);
    const lineHeight = nameSize * 1.1;
    const blockCenter = y + height / 2 - (showDims ? 120 : 0);
    lines.forEach((line, index) => {
      const text = document.createElementNS(SVG_NS, 'text');
      text.setAttribute('x', String(x + width / 2));
      text.setAttribute('y', String(blockCenter + (index - (lines.length - 1) / 2) * lineHeight));
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('dominant-baseline', 'middle');
      text.setAttribute('class', 'plan-label');
      text.setAttribute('font-size', String(nameSize));
      text.textContent = line;
      group.append(text);
    });

    if (showDims) {
      const dims = document.createElementNS(SVG_NS, 'text');
      dims.setAttribute('x', String(x + width / 2));
      dims.setAttribute('y', String(y + height / 2 + 260));
      dims.setAttribute('text-anchor', 'middle');
      dims.setAttribute('class', 'plan-dim');
      dims.setAttribute('font-size', '240');
      dims.textContent = room.label;
      group.append(dims);
    }

    group.addEventListener('click', () => onSelectRoom?.(room.id));
    group.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onSelectRoom?.(room.id);
      }
    });

    svg.append(group);
  }

  // North arrow in the top-right of the plan.
  const north = document.createElementNS(SVG_NS, 'g');
  north.setAttribute('class', 'plan-north');
  const northX = bounds.x + bounds.width + 250;
  const northY = bounds.y + 340;
  const northText = document.createElementNS(SVG_NS, 'text');
  northText.setAttribute('x', northX);
  northText.setAttribute('y', northY - 150);
  northText.setAttribute('text-anchor', 'middle');
  northText.setAttribute('font-size', '280');
  northText.setAttribute('class', 'plan-label');
  northText.textContent = 'N';
  const arrow = document.createElementNS(SVG_NS, 'path');
  arrow.setAttribute('d', `M ${northX} ${northY - 40} l 110 210 l -110 -60 l -110 60 Z`);
  arrow.setAttribute('fill', 'var(--ink-soft)');
  north.append(northText, arrow);
  svg.append(north);

  // Sun marker: which side the light comes from (orientation-derived).
  const sunMarker = document.createElementNS(SVG_NS, 'text');
  sunMarker.setAttribute('font-size', '280');
  sunMarker.setAttribute('class', 'plan-dim');
  sunMarker.setAttribute('text-anchor', 'middle');
  sunMarker.setAttribute('x', String(bounds.x + bounds.width / 2));
  sunMarker.setAttribute('y', String(bounds.y + bounds.height + 430));
  svg.append(sunMarker);

  // Bed overlay for the quiz.
  let bedRect = null;

  container.replaceChildren(svg);

  let selectedId = nav.selectedId;

  function paint() {
    for (const [id, rect] of roomRects) {
      rect.classList.toggle('active', id === selectedId);
    }
  }
  paint();

  return {
    element: svg,
    setSelected(id) {
      selectedId = id;
      paint();
    },
    setSun(state) {
      for (const room of nav.rooms) {
        const rect = roomRects.get(room.id);
        if (!rect) continue;
        const lit = state === 'evening' ? room.eveningSun : room.morningSun;
        rect.classList.toggle('plan-room-evening', state === 'evening' && lit);
        rect.classList.toggle('plan-room-morning', state === 'day' && lit);
      }
      sunMarker.textContent = state === 'evening' ? '☀ evening sun from the west' : '☀ morning sun from the east';
      svg.classList.toggle('is-evening', state === 'evening');
    },
    showBed(footprint) {
      if (bedRect) {
        bedRect.remove();
        bedRect = null;
      }
      if (!footprint) return;
      bedRect = document.createElementNS(SVG_NS, 'rect');
      bedRect.setAttribute('x', String(footprint.x));
      bedRect.setAttribute('y', String(footprint.y));
      bedRect.setAttribute('width', String(footprint.width));
      bedRect.setAttribute('height', String(footprint.height));
      bedRect.setAttribute('class', 'plan-bed');
      bedRect.setAttribute('rx', '60');
      svg.append(bedRect);
    },
    destroy() {
      svg.remove();
    },
  };
}
