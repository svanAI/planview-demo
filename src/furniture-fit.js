// "Will my bed fit?" — an honest footprint check, no clearance theatre.
// A bed fits when its whole frame sits inside the room in either orientation.
// We then report how much space is left at the foot, because that is what a
// buyer actually feels.

import { formatFtIn } from '@planview/spec';

export const BEDS = {
  single: { id: 'single', name: 'Single', widthMm: 915, lengthMm: 1905 },
  queen: { id: 'queen', name: 'Queen', widthMm: 1524, lengthMm: 2032 },
  king: { id: 'king', name: 'King', widthMm: 1829, lengthMm: 2032 },
};

const TIGHT_FOOT_MM = 600;

/**
 * @param {{ sizeMm: { width: number, height: number } }} room
 * @param {{ widthMm: number, lengthMm: number, name: string }} bed
 * @returns {{ fits: boolean, orientation: 'upright'|'sideways'|null, footSpaceMm: number, message: string }}
 */
export function fitBed(room, bed) {
  const { width, height } = room.sizeMm;
  const footSpaceFor = (alongMm) => alongMm - bed.lengthMm - 0;

  // Upright: bed length runs along the room's width.
  if (bed.lengthMm <= width && bed.widthMm <= height) {
    const footSpaceMm = footSpaceFor(width);
    return {
      fits: true,
      orientation: 'upright',
      footSpaceMm,
      message: fitMessage(bed, footSpaceMm),
    };
  }
  // Sideways: bed length runs along the room's height.
  if (bed.lengthMm <= height && bed.widthMm <= width) {
    const footSpaceMm = footSpaceFor(height);
    return {
      fits: true,
      orientation: 'sideways',
      footSpaceMm,
      message: fitMessage(bed, footSpaceMm),
    };
  }
  return {
    fits: false,
    orientation: null,
    footSpaceMm: 0,
    message: `No — a ${bed.name.toLowerCase()} bed (${formatFtIn(bed.widthMm)} × ${formatFtIn(bed.lengthMm)}) does not fit in this room.`,
  };
}

function fitMessage(bed, footSpaceMm) {
  const head = `Yes — a ${bed.name.toLowerCase()} bed (${formatFtIn(bed.widthMm)} × ${formatFtIn(bed.lengthMm)}) fits`;
  if (footSpaceMm < TIGHT_FOOT_MM) {
    return `${head}, but leaves only ${formatFtIn(Math.max(0, footSpaceMm))} at the foot.`;
  }
  return `${head}, with ${formatFtIn(footSpaceMm)} left at the foot.`;
}

/**
 * Where to draw the bed, centred in the room, in plan millimetres.
 * @param {{ rect: { x: number, y: number, width: number, height: number }, center: { x: number, y: number } }} room
 * @param {{ widthMm: number, lengthMm: number }} bed
 * @param {'upright'|'sideways'} orientation
 */
export function bedFootprint(room, bed, orientation) {
  const alongX = orientation === 'upright' ? bed.lengthMm : bed.widthMm;
  const alongY = orientation === 'upright' ? bed.widthMm : bed.lengthMm;
  return {
    x: room.center.x - alongX / 2,
    y: room.center.y - alongY / 2,
    width: alongX,
    height: alongY,
  };
}
