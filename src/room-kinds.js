// Room-kind vocabulary and the per-kind display values every surface uses.
// Kind ids come from the Spec package; adding one is a single edit here plus a
// furniture case in the 3D scene.

export const KIND_ORDER = [
  'living',
  'dining',
  'kitchen',
  'bedroom',
  'bath',
  'balcony',
  'utility',
  'corridor',
];

/** Fill colours for the interactive 2D plan and the trace canvas. */
export const KIND_FILL_2D = {
  living: '#f6efdf',
  dining: '#f7f1e4',
  kitchen: '#f5efe0',
  bedroom: '#f8f2e7',
  bath: '#e9eeec',
  balcony: '#e7ebdd',
  utility: '#efe9dc',
  corridor: '#f4eddd',
};

/** Floor tints for the 3D tour. */
export const FLOOR_COLOR_3D = {
  living: 0xd8bd96,
  dining: 0xd2b58b,
  kitchen: 0xcfd1c9,
  bedroom: 0xc7a273,
  bath: 0xd6dedb,
  balcony: 0xb8b6a6,
  utility: 0xd0ccc0,
  corridor: 0xd6bf9e,
};
