// The one room-navigation model. Both the 3D tour and the 2D fallback read
// rooms, labels, sun exposure and selection from here — no surface hand-syncs
// its own room list (Spec is the source of truth).

import { formatFtIn } from '@planview/spec';
import { KIND_ORDER } from './room-kinds.js';

/**
 * Geographic bearing (clockwise from north) of a room side's outward normal,
 * given the plan's verified north angle.
 * @param {'north'|'south'|'east'|'west'} side
 * @param {number} northDeg
 */
export function sideBearing(side, northDeg) {
  const base = { north: 0, east: 90, south: 180, west: 270 }[side] ?? 0;
  return (base + northDeg) % 360;
}

const inRange = (bearing, from, to) => {
  const wrapped = (bearing + 360) % 360;
  return wrapped >= from && wrapped <= to;
};

/**
 * Build the navigation model for one Spec.
 * Rooms are ordered for the chip rail (living spaces first), labelled with
 * ft/in dimensions, and annotated with which rooms receive morning/evening sun
 * (from verified orientation + window sides).
 * @param {any} spec a validated Spec
 */
export function createNavigation(spec) {
  const northDeg = spec.orientation?.northDeg ?? 0;

  const rooms = spec.rooms.map((room, index) => {
    const { x, y, width, height } = room.rect;
    return {
      id: room.id,
      name: room.name,
      kind: room.kind,
      rect: room.rect,
      index,
      center: { x: x + width / 2, y: y + height / 2 },
      sizeMm: { width, height },
      label: `${formatFtIn(width)} × ${formatFtIn(height)}`,
      morningSun: false,
      eveningSun: false,
    };
  });

  const byId = new Map(rooms.map((room) => [room.id, room]));

  for (const opening of spec.openings ?? []) {
    if (opening.type !== 'window' && opening.type !== 'balcony') continue;
    const room = byId.get(opening.roomId);
    if (!room) continue;
    const bearing = sideBearing(opening.side, northDeg);
    // A window's outward normal: morning = east-ish, evening = west-ish.
    if (inRange(bearing, 22.5, 157.5)) room.morningSun = true;
    if (inRange(bearing, 202.5, 337.5)) room.eveningSun = true;
  }

  const order = [...rooms].sort((a, b) => {
    const byKind = KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind);
    return byKind !== 0 ? byKind : a.index - b.index;
  });

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const room of rooms) {
    minX = Math.min(minX, room.rect.x);
    minY = Math.min(minY, room.rect.y);
    maxX = Math.max(maxX, room.rect.x + room.rect.width);
    maxY = Math.max(maxY, room.rect.y + room.rect.height);
  }
  const flatBounds = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };

  const defaultRoomId = (order.find((room) => room.kind === 'living') ?? order[0]).id;
  let selectedId = defaultRoomId;
  const listeners = new Set();

  function notify() {
    for (const listener of listeners) listener(selectedId);
  }

  return {
    rooms,
    order,
    byId,
    flatBounds,
    northDeg,
    defaultRoomId,
    get selectedId() {
      return selectedId;
    },
    get selected() {
      return byId.get(selectedId);
    },
    /** Select a Room by id; unknown ids are ignored (deep-link safety). */
    select(id) {
      if (!byId.has(id) || id === selectedId) return false;
      selectedId = id;
      notify();
      return true;
    },
    subscribe(listener) {
      listeners.add(listener);
      listener(selectedId);
      return () => listeners.delete(listener);
    },
  };
}
