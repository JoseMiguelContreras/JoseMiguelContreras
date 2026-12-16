// A 5x7 pixel font for the header name, with accents drawn in two rows above
// the letter so names like "José" or "Durán" keep their marks.
const G = {
  A: '.###.|#...#|#...#|#####|#...#|#...#|#...#',
  B: '####.|#...#|#...#|####.|#...#|#...#|####.',
  C: '.###.|#...#|#....|#....|#....|#...#|.###.',
  D: '####.|#...#|#...#|#...#|#...#|#...#|####.',
  E: '#####|#....|#....|####.|#....|#....|#####',
  F: '#####|#....|#....|####.|#....|#....|#....',
  G: '.###.|#...#|#....|#.###|#...#|#...#|.####',
  H: '#...#|#...#|#...#|#####|#...#|#...#|#...#',
  I: '.###.|..#..|..#..|..#..|..#..|..#..|.###.',
  J: '..###|...#.|...#.|...#.|...#.|#..#.|.##..',
  K: '#...#|#..#.|#.#..|##...|#.#..|#..#.|#...#',
  L: '#....|#....|#....|#....|#....|#....|#####',
  M: '#...#|##.##|#.#.#|#.#.#|#...#|#...#|#...#',
  N: '#...#|#...#|##..#|#.#.#|#..##|#...#|#...#',
  O: '.###.|#...#|#...#|#...#|#...#|#...#|.###.',
  P: '####.|#...#|#...#|####.|#....|#....|#....',
  Q: '.###.|#...#|#...#|#...#|#.#.#|#..#.|.##.#',
  R: '####.|#...#|#...#|####.|#.#..|#..#.|#...#',
  S: '.####|#....|#....|.###.|....#|....#|####.',
  T: '#####|..#..|..#..|..#..|..#..|..#..|..#..',
  U: '#...#|#...#|#...#|#...#|#...#|#...#|.###.',
  V: '#...#|#...#|#...#|#...#|#...#|.#.#.|..#..',
  W: '#...#|#...#|#...#|#.#.#|#.#.#|#.#.#|.#.#.',
  X: '#...#|#...#|.#.#.|..#..|.#.#.|#...#|#...#',
  Y: '#...#|#...#|.#.#.|..#..|..#..|..#..|..#..',
  Z: '#####|....#|...#.|..#..|.#...|#....|#####',
  0: '.###.|#...#|#..##|#.#.#|##..#|#...#|.###.',
  1: '..#..|.##..|..#..|..#..|..#..|..#..|.###.',
  2: '.###.|#...#|....#|...#.|..#..|.#...|#####',
  3: '#####|...#.|..#..|...#.|....#|#...#|.###.',
  4: '...#.|..##.|.#.#.|#..#.|#####|...#.|...#.',
  5: '#####|#....|####.|....#|....#|#...#|.###.',
  6: '..##.|.#...|#....|####.|#...#|#...#|.###.',
  7: '#####|....#|...#.|..#..|.#...|.#...|.#...',
  8: '.###.|#...#|#...#|.###.|#...#|#...#|.###.',
  9: '.###.|#...#|#...#|.####|....#|...#.|.##..',
  '-': '.....|.....|.....|.###.|.....|.....|.....',
  '.': '.....|.....|.....|.....|.....|.....|..#..',
  "'": '..#..|..#..|.....|.....|.....|.....|.....',
  '!': '..#..|..#..|..#..|..#..|..#..|.....|..#..',
  '?': '.###.|#...#|....#|...#.|..#..|.....|..#..',
  '&': '.##..|#..#.|.##..|.#...|#.#.#|#..#.|.##.#',
  ' ': '.....|.....|.....|.....|.....|.....|.....',
};

// combining mark -> two rows drawn above the letter
const MARKS = {
  '́': ['...#.', '..#..'], // acute
  '̀': ['.#...', '..#..'], // grave
  '̂': ['..#..', '.#.#.'], // circumflex
  '̃': ['.##.#', '#..#.'], // tilde
  '̈': ['.....', '.#.#.'], // diaeresis
};

export const GLYPH_W = 5;
export const LINE_ROWS = 10; // 2 accent rows + 1 spacer row + 7 letter rows

/** Split text into letters, each { base, marks }. */
function letters(text) {
  const out = [];
  for (const ch of String(text).toUpperCase().normalize('NFD')) {
    if (MARKS[ch] && out.length) out[out.length - 1].marks.push(ch);
    else if (/\p{M}/u.test(ch)) continue;
    else out.push({ base: G[ch] ? ch : '?', marks: [] });
  }
  return out;
}

export const lineCols = (text) => Math.max(0, letters(text).length * (GLYPH_W + 1) - 1);

/** Greedy word wrap so no line is wider than maxCols grid columns. */
export function wrapName(text, maxCols) {
  const words = String(text).trim().split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (lineCols(next) <= maxCols || !line) line = next;
    else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Lit cells for one line, as [col, row] relative to the line's top-left (row 0 = first accent row). */
export function lineCells(text) {
  const cells = [];
  letters(text).forEach(({ base, marks }, i) => {
    const x0 = i * (GLYPH_W + 1);
    G[base].split('|').forEach((row, r) => {
      [...row].forEach((c, col) => c === '#' && cells.push([x0 + col, r + 3]));
    });
    for (const m of marks) {
      MARKS[m].forEach((row, r) => [...row].forEach((c, col) => c === '#' && cells.push([x0 + col, r])));
    }
  });
  return cells;
}
