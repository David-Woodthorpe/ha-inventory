/**
 * A small QR code encoder for printed labels: byte mode, error correction
 * level M (about 15% of the code can be damaged), versions 1–10. That holds up
 * to 213 bytes, far more than a label link needs.
 */

/** Per version: error-correction bytes per block, then [block count, data bytes per block] groups. */
const VERSIONS: Array<{ ec: number; groups: Array<[number, number]>; align: number[] }> = [
  { ec: 10, groups: [[1, 16]], align: [] },
  { ec: 16, groups: [[1, 28]], align: [6, 18] },
  { ec: 26, groups: [[1, 44]], align: [6, 22] },
  { ec: 18, groups: [[2, 32]], align: [6, 26] },
  { ec: 24, groups: [[2, 43]], align: [6, 30] },
  { ec: 16, groups: [[4, 27]], align: [6, 34] },
  { ec: 18, groups: [[4, 31]], align: [6, 22, 38] },
  { ec: 22, groups: [[2, 38], [2, 39]], align: [6, 24, 42] },
  { ec: 22, groups: [[3, 36], [2, 37]], align: [6, 26, 46] },
  { ec: 26, groups: [[4, 43], [1, 44]], align: [6, 28, 50] }
];

const MASKS: Array<(x: number, y: number) => boolean> = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0
];

/** Multiply in GF(2^8) with the QR polynomial 0x11d. */
function multiply(a: number, b: number): number {
  let result = 0;
  for (let bit = 7; bit >= 0; bit -= 1) {
    result = (result << 1) ^ ((result >>> 7) * 0x11d);
    result ^= ((b >>> bit) & 1) * a;
  }
  return result;
}

function generatorPolynomial(degree: number): number[] {
  const poly = new Array<number>(degree).fill(0);
  poly[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i += 1) {
    for (let j = 0; j < degree; j += 1) {
      poly[j] = multiply(poly[j], root);
      if (j + 1 < degree) poly[j] ^= poly[j + 1];
    }
    root = multiply(root, 2);
  }
  return poly;
}

function errorCorrection(data: number[], generator: number[]): number[] {
  const remainder = new Array<number>(generator.length).fill(0);
  for (const byte of data) {
    const factor = byte ^ remainder.shift()!;
    remainder.push(0);
    generator.forEach((coefficient, index) => {
      remainder[index] ^= multiply(coefficient, factor);
    });
  }
  return remainder;
}

function dataCapacity(version: number): number {
  return VERSIONS[version - 1].groups.reduce((sum, [count, size]) => sum + count * size, 0);
}

function codewords(bytes: Uint8Array, version: number): number[] {
  const { ec, groups } = VERSIONS[version - 1];
  const capacity = dataCapacity(version);
  const bits: number[] = [];
  const push = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, version < 10 ? 8 : 16);
  bytes.forEach((byte) => push(byte, 8));
  push(0, Math.min(4, capacity * 8 - bits.length));
  while (bits.length % 8) bits.push(0);

  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11) data.push(pad);

  const generator = generatorPolynomial(ec);
  const blocks: number[][] = [];
  let offset = 0;
  for (const [count, size] of groups) {
    for (let i = 0; i < count; i += 1) {
      blocks.push(data.slice(offset, offset + size));
      offset += size;
    }
  }
  const corrections = blocks.map((block) => errorCorrection(block, generator));

  const result: number[] = [];
  const longest = Math.max(...blocks.map((block) => block.length));
  for (let i = 0; i < longest; i += 1) {
    for (const block of blocks) if (i < block.length) result.push(block[i]);
  }
  for (let i = 0; i < ec; i += 1) {
    for (const block of corrections) result.push(block[i]);
  }
  return result;
}

function penalty(grid: boolean[][]): number {
  const size = grid.length;
  let score = 0;
  let dark = 0;
  const lines = [...grid, ...grid.map((_, x) => grid.map((row) => row[x]))];
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= size; i += 1) {
      if (i < size && line[i] === line[i - 1]) run += 1;
      else {
        if (run >= 5) score += run - 2;
        run = 1;
      }
    }
    const text = line.map((cell) => (cell ? '1' : '0')).join('');
    for (let i = 0; i + 11 <= size; i += 1) {
      const part = text.slice(i, i + 11);
      if (part === '10111010000' || part === '00001011101') score += 40;
    }
  }
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (grid[y][x]) dark += 1;
      if (
        x + 1 < size &&
        y + 1 < size &&
        grid[y][x] === grid[y][x + 1] &&
        grid[y][x] === grid[y + 1][x] &&
        grid[y][x] === grid[y + 1][x + 1]
      ) {
        score += 3;
      }
    }
  }
  return score + Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5) * 10;
}

/** Append `length` BCH check bits to `value`. */
function withCheckBits(value: number, generator: number, length: number): number {
  let remainder = value;
  for (let i = 0; i < length; i += 1) {
    remainder = (remainder << 1) ^ ((remainder >>> (length - 1)) * generator);
  }
  return (value << length) | remainder;
}

/** Encode text as a square grid of modules, true meaning dark. No quiet zone is included. */
export function qrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  let version = 1;
  while (
    version <= VERSIONS.length &&
    4 + (version < 10 ? 8 : 16) + bytes.length * 8 > dataCapacity(version) * 8
  ) {
    version += 1;
  }
  if (version > VERSIONS.length) throw new RangeError('Text is too long for a QR label');

  const size = version * 4 + 17;
  const grid = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const reserved = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const set = (x: number, y: number, dark: boolean) => {
    grid[y][x] = dark;
    reserved[y][x] = true;
  };

  for (let i = 0; i < size; i += 1) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const ring = Math.max(Math.abs(dx), Math.abs(dy));
        set(x, y, ring !== 2 && ring !== 4);
      }
    }
  }
  const { align } = VERSIONS[version - 1];
  const last = align.length - 1;
  align.forEach((cy, row) => {
    align.forEach((cx, column) => {
      // The three corners already hold finder patterns.
      if ((row === 0 && column === 0) || (row === 0 && column === last) || (row === last && column === 0)) return;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    });
  });
  if (version >= 7) {
    const bits = withCheckBits(version, 0x1f25, 12);
    for (let i = 0; i < 18; i += 1) {
      const dark = ((bits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, dark);
      set(b, a, dark);
    }
  }

  const drawFormat = (mask: number) => {
    // Level M is 0b00, so the mask number is the whole five-bit value.
    const bits = withCheckBits(mask, 0x537, 10) ^ 0x5412;
    const bit = (i: number) => ((bits >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i += 1) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i += 1) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i += 1) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i += 1) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  drawFormat(0);

  const stream = codewords(bytes, version);
  let index = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step += 1) {
      const y = upward ? size - 1 - step : step;
      for (const x of [right, right - 1]) {
        if (reserved[y][x]) continue;
        // Bits past the end are the version's unused remainder and stay light.
        grid[y][x] = (((stream[index >>> 3] ?? 0) >>> (7 - (index & 7))) & 1) === 1;
        index += 1;
      }
    }
    upward = !upward;
  }

  const applyMask = (mask: number) => {
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        if (!reserved[y][x] && MASKS[mask](x, y)) grid[y][x] = !grid[y][x];
      }
    }
  };
  let best = 0;
  let bestScore = Infinity;
  for (let mask = 0; mask < MASKS.length; mask += 1) {
    applyMask(mask);
    drawFormat(mask);
    const score = penalty(grid);
    if (score < bestScore) {
      best = mask;
      bestScore = score;
    }
    applyMask(mask); // Masking twice restores the original.
  }
  applyMask(best);
  drawFormat(best);
  return grid;
}

/** SVG path data for the dark modules, with the four-module quiet zone scanners need. */
export function qrSvg(text: string): { size: number; path: string } {
  const grid = qrMatrix(text);
  let path = '';
  grid.forEach((row, y) => {
    for (let x = 0; x < row.length; x += 1) {
      if (!row[x]) continue;
      const start = x;
      while (row[x + 1]) x += 1;
      const width = x - start + 1;
      path += `M${start + 4} ${y + 4}h${width}v1h-${width}z`;
    }
  });
  return { size: grid.length + 8, path };
}
