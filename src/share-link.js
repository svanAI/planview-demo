// The shareable view. The URL carries the Flat id, the Room view and the sun
// state — nothing else. Quiz answers are session-only and must never appear
// here (asserted at the browser seam).

/**
 * @param {{ unitId: string, roomId: string, sun: 'day'|'evening' }} view
 * @param {string} [base] absolute page URL (defaults to the current page)
 */
export function buildShareUrl({ unitId, roomId, sun }, base) {
  const url = new URL(base ?? window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('unit', unitId);
  url.searchParams.set('room', roomId);
  url.searchParams.set('sun', sun);
  return url.toString();
}

/**
 * Read only the three permitted parameters; anything else in the query is
 * ignored and never round-trips.
 * @param {string} search
 */
export function parseShareState(search) {
  const params = new URLSearchParams(search);
  const sun = params.get('sun');
  return {
    unit: params.get('unit'),
    room: params.get('room'),
    sun: sun === 'day' || sun === 'evening' ? sun : null,
  };
}
