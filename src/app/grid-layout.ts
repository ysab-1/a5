/**
 * Every moment, whether it has 1 capture or 9, fills the same footprint (924 x 738 in the
 * 1440-wide design). Fewer captures get bigger cells, laid out on one of three "master" grids:
 *
 *   master 3 -> 3 x 3 grid, cells 292 x 230   (5, 6, 7, 8 and 9 captures)
 *   master 2 -> 2 x 2 grid, cells 450 x 357   (2, 3 and 4 captures)
 *   master 1 -> 1 x 1 grid, cell  924 x 738   (1 capture)
 *
 * A cell is always two "fine" columns wide. Using fine columns (6 for master 3, 4 for master 2,
 * 2 for master 1) lets a row sit half a cell off the grid, e.g. to center 2 cells above 3.
 * `col` is the 1-based fine column where a cell starts.
 */
export interface Slot {
  row: number;
  col: number;
}

export interface GridLayout {
  master: 1 | 2 | 3;
  rows: number;
  /** number of fine columns across the footprint */
  fineCols: number;
  /** one slot per capture, in reading order (this is also the numbering order) */
  slots: Slot[];
}

/** Footprint shared by every layout (design pixels). */
export const FOOTPRINT_W = 924;
export const FOOTPRINT_H = 738;
export const GRID_GAP = 24;

/** Cell size for each master grid (design pixels). */
export const CELL: Record<1 | 2 | 3, { w: number; h: number }> = {
  3: { w: 292, h: 230 },
  2: { w: 450, h: 357 },
  1: { w: 924, h: 738 },
};

/** rows of fine-column start positions; the row number is the index + 1 */
function build(master: 1 | 2 | 3, rows: number[][]): GridLayout {
  const slots: Slot[] = [];
  rows.forEach((cols, r) => cols.forEach((col) => slots.push({ row: r + 1, col })));
  return { master, rows: rows.length, fineCols: master * 2, slots };
}

const LAYOUTS: Record<number, GridLayout> = {
  // 1 x 1
  1: build(1, [[1]]),
  // 2 x 2: a diagonal, so the two captures still span the whole footprint
  2: build(2, [[1], [3]]),
  // 2 x 2: two on top, one centered underneath
  3: build(2, [[1, 3], [2]]),
  4: build(2, [[1, 3], [1, 3]]),
  // 3 x 3: like the five on a die
  5: build(3, [[1, 5], [3], [1, 5]]),
  // 3 x 3: two columns of three, like the six on a die
  6: build(3, [[1, 5], [1, 5], [1, 5]]),
  // 3 x 3: rows of 2 / 3 / 2, each row centered
  7: build(3, [[2, 4], [1, 3, 5], [2, 4]]),
  // 3 x 3: a frame around an empty center
  8: build(3, [[1, 3, 5], [1, 5], [1, 3, 5]]),
  9: build(3, [[1, 3, 5], [1, 3, 5], [1, 3, 5]]),
};

export function layoutFor(count: number): GridLayout {
  return LAYOUTS[Math.min(9, Math.max(1, Math.round(count)))];
}

export interface LayoutRow {
  row: number;
  /** 1-based number of the first capture in this row */
  start: number;
  /** how many captures are in this row */
  count: number;
}

/** The rows that actually hold captures, with where their numbering starts. */
export function rowsOf(layout: GridLayout): LayoutRow[] {
  const out: LayoutRow[] = [];
  layout.slots.forEach((s, i) => {
    const last = out[out.length - 1];
    if (last && last.row === s.row) last.count++;
    else out.push({ row: s.row, start: i + 1, count: 1 });
  });
  return out;
}
