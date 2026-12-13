// The Spec validator — the only place that decides whether a Spec is usable.
// Everything that consumes a Spec (3D tour, 2D fallback, trace tool, CLI)
// goes through this module, so "valid" means the same thing everywhere.

export const SCHEMA_VERSION = 1;

export const ROOM_KINDS = [
  'living',
  'dining',
  'kitchen',
  'bedroom',
  'bath',
  'balcony',
  'utility',
  'corridor',
];

export const OPENING_TYPES = ['door', 'window', 'balcony'];
export const ORIENTATION_SIDES = ['north', 'south', 'east', 'west'];

/** Spec-contract defaults, used by every consumer that renders an opening. */
export const OPENING_DEFAULTS = {
  door: { heightMm: 2100, sillMm: 0 },
  window: { heightMm: 1350, sillMm: 900 },
  balcony: { heightMm: 2400, sillMm: 0 },
};

/**
 * Length of a Room's wall on one side, in millimetres.
 * @param {{ rect: { width: number, height: number } }} room
 * @param {'north'|'south'|'east'|'west'} side
 */
export function wallLengthFor(room, side) {
  return side === 'north' || side === 'south' ? room.rect.width : room.rect.height;
}

/**
 * Where an opening sits on a Room's wall, in plan millimetres.
 * offsetMm is from the wall's start corner (west end for north/south walls,
 * north end for east/west walls).
 * @param {{ rect: { x: number, y: number, width: number, height: number } }} room
 * @param {'north'|'south'|'east'|'west'} side
 * @param {number} offsetMm
 * @param {number} widthMm
 */
export function wallSpanFor(room, side, offsetMm = 0, widthMm = 0) {
  const { x, y, width, height } = room.rect;
  const horizontal = side === 'north' || side === 'south';
  const fixed = side === 'north'
    ? y
    : side === 'south'
      ? y + height
      : side === 'west'
        ? x
        : x + width;
  const start = (horizontal ? x : y) + offsetMm;
  return { horizontal, fixed, start, end: start + widthMm };
}

/** A validation failure with a plain-language message and a machine path. */
export class SpecError extends Error {
  /**
   * @param {string} message
   * @param {string} [path]
   */
  constructor(message, path = '') {
    super(message);
    this.name = 'SpecError';
    this.path = path;
  }
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInteger = (v) => typeof v === 'number' && Number.isInteger(v) && Number.isFinite(v);
const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);
const isNonEmptyString = (v) => typeof v === 'string' && v.trim().length > 0;

/**
 * Validate an unknown value as a Spec.
 * Returns a verdict; it never throws, so a UI can render the first error.
 * @param {unknown} value
 * @returns {{ ok: true } | { ok: false, errors: string[] }}
 */
export function validateSpec(value) {
  /** @type {string[]} */
  const errors = [];

  if (!isObject(value)) {
    return { ok: false, errors: ['The Spec must be a JSON object, not a list or a bare value.'] };
  }

  if (value.schemaVersion !== SCHEMA_VERSION) {
    errors.push(
      `Unknown schema version ${JSON.stringify(value.schemaVersion)} — this build reads version ${SCHEMA_VERSION}. Re-save the Spec with a matching tool.`,
    );
  }

  const project = /** @type {Record<string, any>} */ (value.project);
  if (!isObject(project)) {
    errors.push('The Spec is missing its project block (project name and developer).');
  } else if (!isNonEmptyString(project.name)) {
    errors.push('The project needs a name so the demo can say which project it shows.');
  }

  const flat = /** @type {Record<string, any>} */ (value.flat);
  let flatCaption = 'the flat';
  if (!isObject(flat)) {
    errors.push('The Spec is missing its flat block (id, name and position).');
  } else {
    if (isNonEmptyString(flat.name)) flatCaption = `the flat "${flat.name.trim()}"`;
    if (!isNonEmptyString(flat.id)) {
      errors.push('The flat needs an id (used in the shareable link).');
    }
    if (!isNonEmptyString(flat.name)) {
      errors.push('The flat needs a name, e.g. "A-1204".');
    }
    if (!isNonEmptyString(flat.position)) {
      errors.push('The flat needs its position in the building (e.g. "Tower A, 12th floor, north-east").');
    }
    if (flat.areaSqft !== undefined && !(isNumber(flat.areaSqft) && flat.areaSqft > 0)) {
      errors.push('The flat\'s area, when present, must be a positive number of square feet.');
    }
  }

  const orientation = /** @type {Record<string, any>} */ (value.orientation);
  if (!isObject(orientation)) {
    errors.push(
      'The Spec has no orientation. Draw the north arrow on the plan and confirm it in the trace tool before saving.',
    );
  } else {
    if (!isNumber(orientation.northDeg) || orientation.northDeg < 0 || orientation.northDeg > 360) {
      errors.push('The orientation needs a north angle between 0 and 360 degrees.');
    }
    if (orientation.verified !== true) {
      errors.push(
        'The north arrow has not been verified. Complete the north-arrow check before saving, so sunlight and orientation stay honest.',
      );
    }
  }

  checkDimension(value.defaultCeilingHeightMm, 'The default ceiling height', errors);

  const rooms = value.rooms;
  /** @type {Set<string>} */
  const roomIds = new Set();
  /** @type {Map<string, any>} */
  const roomsById = new Map();

  if (!Array.isArray(rooms) || rooms.length === 0) {
    errors.push('The Spec needs at least one room.');
  } else {
    rooms.forEach((room, index) => {
      const where = `Room ${index + 1}`;
      if (!isObject(room)) {
        errors.push(`${where} must be an object with a name and a rectangle.`);
        return;
      }
      if (!isNonEmptyString(room.id)) {
        errors.push(`${where} needs an id.`);
      } else if (roomIds.has(room.id)) {
        errors.push(`${where} reuses the room id "${room.id}" — duplicate room ids are not allowed.`);
      } else {
        roomIds.add(room.id);
        roomsById.set(room.id, room);
      }
      if (!isNonEmptyString(room.name)) {
        errors.push(`${where}${isNonEmptyString(room.id) ? ` ("${room.id}")` : ''} needs a name, e.g. "Living".`);
      }
      if (!ROOM_KINDS.includes(room.kind)) {
        errors.push(
          `${where}${isNonEmptyString(room.name) ? ` ("${room.name}")` : ''} needs a kind — one of ${ROOM_KINDS.join(', ')}.`,
        );
      }
      const label = `Room ${index + 1}${isNonEmptyString(room.name) ? ` ("${room.name}")` : ''}`;
      checkRect(room.rect, label, errors);
      if (room.ceilingHeightMm !== undefined) {
        checkDimension(room.ceilingHeightMm, `${label}'s ceiling height`, errors);
      }
    });
  }

  const openings = value.openings;
  if (openings !== undefined && !Array.isArray(openings)) {
    errors.push('"openings" must be a list of doors, windows and balconies.');
  } else if (Array.isArray(openings)) {
    /** @type {Set<string>} */
    const openingIds = new Set();
    openings.forEach((opening, index) => {
      const where = `Opening ${index + 1}`;
      if (!isObject(opening)) {
        errors.push(`${where} must be an object with a type, a room and a position.`);
        return;
      }
      if (!isNonEmptyString(opening.id)) {
        errors.push(`${where} needs an id.`);
      } else if (openingIds.has(opening.id)) {
        errors.push(`${where} reuses the opening id "${opening.id}" — duplicate opening ids are not allowed.`);
      } else {
        openingIds.add(opening.id);
      }
      if (!OPENING_TYPES.includes(opening.type)) {
        errors.push(`${where} must be a door, a window or a balcony (got ${JSON.stringify(opening.type)}).`);
      }
      if (!ORIENTATION_SIDES.includes(opening.side)) {
        errors.push(`${where} must sit on one side of its room: north, south, east or west.`);
      }
      if (!isNonEmptyString(opening.roomId) || !roomIds.has(opening.roomId)) {
        errors.push(
          `${where} points at an unknown room ${JSON.stringify(opening.roomId)} — openings must belong to a room in this Spec.`,
        );
      }
      checkNonNegativeInteger(opening.offsetMm, `${where}'s offset`, errors);
      checkDimension(opening.widthMm, `${where}'s width`, errors);
      if (opening.heightMm !== undefined) {
        checkDimension(opening.heightMm, `${where}'s height`, errors);
      }
      if (opening.sillMm !== undefined) {
        checkNonNegativeInteger(opening.sillMm, `${where}'s sill height`, errors);
      }

      // Does the opening actually fit on the wall it names?
      const room = roomsById.get(opening.roomId);
      if (room && isObject(room.rect) && isInteger(opening.offsetMm) && isInteger(opening.widthMm)) {
        const wallLength = wallLengthFor(room, opening.side);
        if (isInteger(wallLength) && opening.offsetMm + opening.widthMm > wallLength) {
          errors.push(
            `${where} runs past the end of the ${opening.side} wall of "${room.name}" — it does not fit (wall ${wallLength} mm, opening ends at ${opening.offsetMm + opening.widthMm} mm).`,
          );
        }
      }
    });
  }

  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}

/**
 * Validate and return the Spec, throwing the first plain-language error.
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function assertValidSpec(value) {
  const verdict = validateSpec(value);
  if (!verdict.ok) {
    throw new SpecError(verdict.errors[0]);
  }
  return value;
}

/**
 * Parse Spec text (as read from a file or the network) and validate it.
 * @param {string} text
 * @returns {any}
 */
export function parseSpec(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new SpecError(`The Spec file is not valid JSON: ${error.message}`);
  }
  return assertValidSpec(value);
}

function checkRect(rect, label, errors) {
  if (!isObject(rect)) {
    errors.push(`${label} needs a rectangle (x, y, width, height in millimetres).`);
    return;
  }
  checkNonNegativeInteger(rect.x, `${label}'s x position`, errors);
  checkNonNegativeInteger(rect.y, `${label}'s y position`, errors);
  checkDimension(rect.width, `${label}'s width`, errors);
  checkDimension(rect.height, `${label}'s height`, errors);
}

function checkDimension(value, label, errors) {
  if (!isInteger(value)) {
    errors.push(`${label} must be a whole number of millimetres (got ${describe(value)}).`);
  } else if (value < 0) {
    errors.push(`${label} cannot be negative (got ${value} mm).`);
  } else if (value === 0) {
    errors.push(`${label} must be greater than zero (got 0 mm).`);
  }
}

function checkNonNegativeInteger(value, label, errors) {
  if (!isInteger(value)) {
    errors.push(`${label} must be a whole number of millimetres (got ${describe(value)}).`);
  } else if (value < 0) {
    errors.push(`${label} cannot be negative (got ${value} mm).`);
  }
}

function describe(value) {
  if (value === undefined) return 'nothing';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return `"${value}"`;
  return JSON.stringify(value);
}
