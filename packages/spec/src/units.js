// Dimension display and parsing — ADR-0001.
//
// Every dimension in a Spec is stored as an integer number of millimetres.
// Feet/inches and metres exist here only as display formatting (and, at
// intake, as text an operator types). Nothing else in the codebase may
// convert dimensions ad hoc.

export const MM_PER_INCH = 25.4;
export const MM_PER_FOOT = 304.8;

/**
 * Split a millimetre count into whole feet and whole inches.
 * Display rounds to the nearest inch; storage is never rounded.
 * @param {number} mm
 * @returns {{ feet: number, inches: number }}
 */
export function mmToFtIn(mm) {
  const totalInches = Math.round(mm / MM_PER_INCH);
  return {
    feet: Math.floor(totalInches / 12),
    inches: totalInches % 12,
  };
}

/**
 * Format a millimetre count the way an Indian brochure writes it: 12'6".
 * @param {number} mm
 * @returns {string}
 */
export function formatFtIn(mm) {
  const { feet, inches } = mmToFtIn(mm);
  return `${feet}'${inches}"`;
}

const FT_IN_PATTERN = new RegExp(
  String.raw`^\s*(?:(\d+(?:\.\d+)?)\s*(?:'|′|ft|feet|foot)\s*(?:(\d+(?:\.\d+)?)\s*(?:"|″|in|inch|inches)?)?|(\d+(?:\.\d+)?)\s*(?:"|″|in|inch|inches))\s*$`,
  'i',
);

const UNIT_HINT = `Write it like 12'6", 12 ft 6 in, or 6".`;

/**
 * Parse feet/inches text (as written on a brochure) into integer millimetres.
 * Inches may be fractional; the result is rounded to the nearest millimetre.
 * @param {string} text
 * @returns {number} integer millimetres
 */
export function parseFtIn(text) {
  const raw = String(text ?? '').trim();
  const match = FT_IN_PATTERN.exec(raw);
  if (!match) {
    throw new Error(`Could not read "${raw}" as feet and inches. ${UNIT_HINT}`);
  }
  const [, feetText, inchesText, inchesOnlyText] = match;
  let totalInches;
  if (inchesOnlyText !== undefined) {
    totalInches = Number(inchesOnlyText);
  } else {
    totalInches = Number(feetText) * 12 + (inchesText === undefined ? 0 : Number(inchesText));
  }
  if (!Number.isFinite(totalInches) || totalInches < 0) {
    throw new Error(`Could not read "${raw}" as feet and inches. ${UNIT_HINT}`);
  }
  return Math.round(totalInches * MM_PER_INCH);
}

/**
 * Format a millimetre count in metres, for markets that do not speak feet.
 * @param {number} mm
 * @returns {string}
 */
export function formatMeters(mm) {
  const metres = Math.round((mm / 1000) * 100) / 100;
  return `${metres} m`;
}

/**
 * Exact millimetres → metres. The only conversion the renderers use
 * (ADR-0001: no ad-hoc conversion elsewhere).
 * @param {number} mm
 * @returns {number}
 */
export function mmToMeters(mm) {
  return mm / 1000;
}
