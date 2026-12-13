// Public surface of the Spec package. Parsing, validation and dimension
// formatting for every consumer: trace tool, 3D tour, 2D fallback, CLI.

export {
  SCHEMA_VERSION,
  ROOM_KINDS,
  OPENING_TYPES,
  ORIENTATION_SIDES,
  OPENING_DEFAULTS,
  wallLengthFor,
  wallSpanFor,
  SpecError,
  validateSpec,
  assertValidSpec,
  parseSpec,
} from './validate.js';

export {
  PROJECT_SCHEMA_VERSION,
  validateProject,
  validateProjectShell,
  parseProject,
  parseProjectShell,
  validateFlatPayload,
  parseFlatPayload,
  splitProject,
} from './project.js';

export {
  MM_PER_INCH,
  MM_PER_FOOT,
  mmToFtIn,
  formatFtIn,
  parseFtIn,
  formatMeters,
  mmToMeters,
} from './units.js';
