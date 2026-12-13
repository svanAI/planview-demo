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
  living: 0xe6d3b2,
  dining: 0xe7d8bd,
  kitchen: 0xe2d6c0,
  bedroom: 0xe9dcc4,
  bath: 0xdde3e1,
  balcony: 0xccd0c0,
  utility: 0xe4ddcd,
  corridor: 0xe6dabf,
};
