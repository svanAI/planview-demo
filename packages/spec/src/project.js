// Project Spec (schemaVersion 2): one authored document for a whole Project —
// tower, floors and every Flat. A build step splits it into runtime files; the
// split is derived, never a second truth (ADR-0005).

import { SpecError, validateSpec } from './validate.js';

export const PROJECT_SCHEMA_VERSION = 2;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = (v) => typeof v === 'number' && Number.isInteger(v) && Number.isFinite(v);
const isText = (v) => typeof v === 'string' && v.trim().length > 0;

/**
 * Validate a Project Spec.
 * @param {unknown} value
 * @returns {{ ok: true } | { ok: false, errors: string[] }}
 */
export function validateProject(value) {
  return validateProjectValue(value, false);
}

/**
 * Validate a Project shell (the runtime file without room payloads).
 * Every flat is a summary: id, name, type, area, facing, layout and room count.
 * @param {unknown} value
 * @returns {{ ok: true } | { ok: false, errors: string[] }}
 */
export function validateProjectShell(value) {
  return validateProjectValue(value, true);
}

function validateProjectValue(value, shell) {
  /** @type {string[]} */
  const errors = [];
  if (!isObject(value)) return { ok: false, errors: ['The Project Spec must be a JSON object.'] };
  if (value.schemaVersion !== PROJECT_SCHEMA_VERSION) {
    errors.push(`Unknown Project schema version ${JSON.stringify(value.schemaVersion)} — this build reads version ${PROJECT_SCHEMA_VERSION}.`);
  }
  const project = /** @type {any} */ (value.project);
  if (!isObject(project) || !isText(project.name)) {
    errors.push('The Project needs a name.');
  }
  if (!isText(value.slug)) errors.push('The Project needs a slug (used in the tour link).');
  if (!isInt(value.defaultCeilingHeightMm) || value.defaultCeilingHeightMm <= 0) {
    errors.push('The Project needs a default ceiling height in whole millimetres greater than zero.');
  }

  const focus = /** @type {any} */ (value.focus);
  if (!isObject(focus)) {
    errors.push('The Project needs an orientation block (north angle and verification).');
  } else {
    if (!isInt(focus.northDeg) || focus.northDeg < 0 || focus.northDeg > 360) {
      errors.push('The orientation needs a north angle between 0 and 360 degrees.');
    }
    if (focus.verified !== true) {
      errors.push('The north arrow has not been verified for this Project.');
    }
  }

  const tower = /** @type {any} */ (value.tower);
  let plate = null;
  if (!isObject(tower)) {
    errors.push('The Project needs a tower block (floors, floor plate, flats per floor).');
  } else {
    if (!isInt(tower.floors) || tower.floors < 1) errors.push('The tower needs at least one floor.');
    if (!isInt(tower.floorHeightMm) || tower.floorHeightMm <= 0) {
      errors.push('The floor height must be a whole number of millimetres greater than zero.');
    }
    if (!isObject(tower.plate) || !isInt(tower.plate.widthMm) || !isInt(tower.plate.depthMm) || tower.plate.widthMm <= 0 || tower.plate.depthMm <= 0) {
      errors.push('The floor plate needs positive width and depth in millimetres.');
    } else {
      plate = tower.plate;
    }
    if (!Array.isArray(tower.flatsPerFloor) || tower.flatsPerFloor.length === 0) {
      errors.push('The tower needs at least one flat per floor.');
    }
  }

  const flats = value.flats;
  const byId = new Map();
  if (!Array.isArray(flats) || flats.length === 0) {
    errors.push('The Project needs at least one Flat.');
  } else {
    flats.forEach((flat, index) => {
      const where = `Flat ${index + 1}`;
      if (!isObject(flat)) {
        errors.push(`${where} must be an object.`);
        return;
      }
      if (!isText(flat.id)) errors.push(`${where} needs an id.`);
      else if (byId.has(flat.id)) errors.push(`${where} reuses the flat id "${flat.id}".`);
      else byId.set(flat.id, flat);
      if (!isText(flat.name)) errors.push(`${where} needs a name.`);
      if (shell) {
        // A shell flat is a summary: no rooms yet, but enough to render the
        // plate, the flat bar and the flats sheet.
        if (flat.type !== undefined && !isText(flat.type)) {
          errors.push(`${where}'s type, when present, must be text.`);
        }
        if (flat.areaSqft !== undefined && !(typeof flat.areaSqft === 'number' && flat.areaSqft > 0)) {
          errors.push(`${where}'s area, when present, must be a positive number of square feet.`);
        }
        if (flat.roomCount !== undefined && (!isInt(flat.roomCount) || flat.roomCount < 1)) {
          errors.push(`${where} needs a room count of at least one when it is present.`);
        }
      } else {
        // Validate the flat's rooms/openings through the Flat Spec validator.
        const probe = {
          schemaVersion: 1,
          project: { name: 'Project' },
          flat: { id: flat.id || `flat-${index}`, name: flat.name || `Flat ${index}`, position: 'preview' },
          orientation: { northDeg: 0, verified: true },
          defaultCeilingHeightMm: value.defaultCeilingHeightMm,
          rooms: flat.rooms,
          openings: flat.openings ?? [],
        };
        const verdict = validateSpec(probe);
        if (!verdict.ok) {
          for (const error of verdict.errors) errors.push(`${where} (${flat.id ?? index}): ${error}`);
        }
      }
      if (flat.layout && plate) {
        const { x, y, width, depth } = flat.layout;
        if (![x, y, width, depth].every(isInt) || width <= 0 || depth <= 0) {
          errors.push(`${where} needs an integer layout (x, y, width, depth) in millimetres.`);
        } else if (x < 0 || y < 0 || x + width > plate.widthMm || y + depth > plate.depthMm) {
          errors.push(`${where}'s layout sits outside the floor plate.`);
        }
      } else {
        errors.push(`${where} needs a layout on the floor plate.`);
      }
    });
  }
  if (tower && Array.isArray(tower.flatsPerFloor)) {
    for (const id of tower.flatsPerFloor) {
      if (!byId.has(id)) errors.push(`The tower references an unknown flat "${id}".`);
    }
  }
  if (tower && Array.isArray(tower.floors) === false && plate) {
    // no-op: floors is a count, handled above
  }
  return errors.length ? { ok: false, errors } : { ok: true };
}

/**
 * Parse and validate Project Spec text.
 * @param {string} text
 */
export function parseProject(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new SpecError(`The Project file is not valid JSON: ${error.message}`);
  }
  const verdict = validateProject(value);
  if (!verdict.ok) throw new SpecError(verdict.errors[0]);
  return value;
}

/**
 * Parse and validate a Project shell (manifest) file.
 * @param {string} text
 */
export function parseProjectShell(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new SpecError(`The Project file is not valid JSON: ${error.message}`);
  }
  const verdict = validateProjectShell(value);
  if (!verdict.ok) throw new SpecError(verdict.errors[0]);
  return value;
}

/**
 * Validate one flat payload from a runtime file against its Project shell.
 * The payload carries rooms and openings; everything else comes from the shell.
 * @param {unknown} flat
 * @param {any} project
 * @returns {{ ok: true } | { ok: false, errors: string[] }}
 */
export function validateFlatPayload(flat, project) {
  if (!isObject(flat)) return { ok: false, errors: ['The flat file must be a JSON object.'] };
  const summary = project.flats.find((item) => item.id === flat.id);
  if (!summary) {
    return { ok: false, errors: [`The flat "${flat.id ?? 'unknown'}" is not part of ${project.project.name}.`] };
  }
  const probe = {
    schemaVersion: 1,
    project: { name: project.project.name },
    flat: {
      id: flat.id,
      name: flat.name,
      position: `${project.tower.name} · floor plan`,
      areaSqft: flat.areaSqft,
    },
    orientation: project.focus,
    defaultCeilingHeightMm: project.defaultCeilingHeightMm,
    rooms: flat.rooms,
    openings: flat.openings ?? [],
  };
  const verdict = validateSpec(probe);
  if (!verdict.ok) return verdict;
  // The layout is authored in the shell; a payload cannot move its own flat.
  if (summary.layout && flat.layout && JSON.stringify(summary.layout) !== JSON.stringify(flat.layout)) {
    return { ok: false, errors: [`The flat "${flat.id}" has a layout that does not match its Project shell.`] };
  }
  return { ok: true };
}

/**
 * Parse one flat payload from text and validate it against the shell.
 * @param {string} text
 * @param {any} project
 */
export function parseFlatPayload(text, project) {
  let value;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new SpecError(`The flat file is not valid JSON: ${error.message}`);
  }
  const verdict = validateFlatPayload(value, project);
  if (!verdict.ok) throw new SpecError(verdict.errors[0]);
  return value;
}

/**
 * Split a Project into runtime pieces: the project shell plus one file per flat.
 * The shell carries flat summaries only, so a building view never downloads a
 * room. Deterministic; used by the build step.
 * @param {any} project
 */
export function splitProject(project) {
  const shell = {
    schemaVersion: project.schemaVersion,
    slug: project.slug,
    project: project.project,
    focus: project.focus,
    tower: project.tower,
    defaultCeilingHeightMm: project.defaultCeilingHeightMm,
    nearby: project.nearby ?? [],
    flats: project.flats.map((flat) => ({
      id: flat.id,
      name: flat.name,
      type: flat.type,
      areaSqft: flat.areaSqft,
      facing: flat.facing,
      layout: flat.layout,
      roomCount: Array.isArray(flat.rooms) ? flat.rooms.length : 0,
    })),
  };
  const flats = Object.fromEntries(
    project.flats.map((flat) => [flat.id, { ...flat, slug: project.slug }]),
  );
  return { shell, flats };
}
