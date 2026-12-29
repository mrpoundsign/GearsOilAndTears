export interface QrSvgOptions {
  size?: number;
  fg?: string;
  bg?: string;
  quietZone?: number;
  label?: string;
}

interface VersionSpec {
  version: number;
  size: number;
  totalDataBytes: number;
  ecPerBlock: number;
  blocks: number;
  dataPerBlock: number;
  alignCenter: number;
}

// ISO/IEC 18004 Error Correction Level L, Versions 1..6 (up to 134 UTF-8 bytes)
const VERSION_SPECS: readonly VersionSpec[] = [
  { version: 1, size: 21, totalDataBytes: 19, ecPerBlock: 7, blocks: 1, dataPerBlock: 19, alignCenter: 0 },
  { version: 2, size: 25, totalDataBytes: 34, ecPerBlock: 10, blocks: 1, dataPerBlock: 34, alignCenter: 18 },
  { version: 3, size: 29, totalDataBytes: 55, ecPerBlock: 15, blocks: 1, dataPerBlock: 55, alignCenter: 22 },
  { version: 4, size: 33, totalDataBytes: 80, ecPerBlock: 20, blocks: 1, dataPerBlock: 80, alignCenter: 26 },
  { version: 5, size: 37, totalDataBytes: 108, ecPerBlock: 26, blocks: 1, dataPerBlock: 108, alignCenter: 30 },
  { version: 6, size: 41, totalDataBytes: 136, ecPerBlock: 18, blocks: 2, dataPerBlock: 68, alignCenter: 34 },
];

// GF(256) lookup tables with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(function initGfTables() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ res[0];
    res.copyWithin(0, 1);
    res[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j++) {
        res[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return res;
}

function selectVersion(byteLen: number): VersionSpec {
  // Byte mode overhead for V1..V9: 4 mode bits + 8 length bits + 4 terminator bits = 16 bits (2 bytes)
  const needed = byteLen + 2;
  for (const spec of VERSION_SPECS) {
    if (needed <= spec.totalDataBytes) {
      return spec;
    }
  }
  throw new Error(`QR payload too long (${byteLen} bytes; max 134 bytes for version 6 L)`);
}

function encodeDataCodewords(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const bits: number[] = [];
  const pushBits = (val: number, count: number) => {
    for (let i = count - 1; i >= 0; i--) {
      bits.push((val >> i) & 1);
    }
  };

  // Mode 0100 = byte mode
  pushBits(0b0100, 4);
  // Character count (8 bits for versions 1..9)
  pushBits(bytes.length, 8);
  // Payload bytes
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bytes[i], 8);
  }
  // Terminator (up to 4 zero bits)
  const maxBits = spec.totalDataBytes * 8;
  const term = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < term; i++) bits.push(0);
  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = new Uint8Array(spec.totalDataBytes);
  const dataLen = bits.length / 8;
  for (let i = 0; i < dataLen; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) {
      b = (b << 1) | bits[i * 8 + j];
    }
    codewords[i] = b;
  }

  // Alternating pad bytes 0xEC, 0x11
  for (let i = dataLen; i < spec.totalDataBytes; i++) {
    codewords[i] = (i - dataLen) % 2 === 0 ? 0xec : 0x11;
  }
  return codewords;
}

function interleaveWithEc(data: Uint8Array, spec: VersionSpec): Uint8Array {
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];

  for (let b = 0; b < spec.blocks; b++) {
    const start = b * spec.dataPerBlock;
    const block = data.subarray(start, start + spec.dataPerBlock);
    dataBlocks.push(block);
    ecBlocks.push(rsEncode(block, spec.ecPerBlock));
  }

  const out: number[] = [];
  for (let i = 0; i < spec.dataPerBlock; i++) {
    for (const blk of dataBlocks) out.push(blk[i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const blk of ecBlocks) out.push(blk[i]);
  }
  return new Uint8Array(out);
}

// ISO/IEC 18004 format information for EC level L (0b01) + mask (0..7)
export function computeFormatBits(mask: number): number {
  const data = (0b01 << 3) | (mask & 0x7);
  let d = data << 10;
  const gen = 0x537;
  for (let bit = 14; bit >= 10; bit--) {
    if ((d >> bit) & 1) {
      d ^= gen << (bit - 10);
    }
  }
  const raw = (data << 10) | d;
  return raw ^ 0x5412;
}

function maskBit(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    case 7:
    default:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
  }
}

function createMatrix(size: number): { modules: boolean[][]; isFunc: boolean[][] } {
  const modules: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const isFunc: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  return { modules, isFunc };
}

function setFuncModule(
  modules: boolean[][],
  isFunc: boolean[][],
  row: number,
  col: number,
  val: boolean,
): void {
  const size = modules.length;
  if (row < 0 || col < 0 || row >= size || col >= size) return;
  modules[row][col] = val;
  isFunc[row][col] = true;
}

function drawFinder(modules: boolean[][], isFunc: boolean[][], top: number, left: number): void {
  for (let r = -1; r <= 7; r++) {
    for (let c = -1; c <= 7; c++) {
      const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
      const inBorder = inOuter && (r === 0 || r === 6 || c === 0 || c === 6);
      const inCore = r >= 2 && r <= 4 && c >= 2 && c <= 4;
      setFuncModule(modules, isFunc, top + r, left + c, inBorder || inCore);
    }
  }
}

function drawAlignment(modules: boolean[][], isFunc: boolean[][], cr: number, cc: number): void {
  for (let r = -2; r <= 2; r++) {
    for (let c = -2; c <= 2; c++) {
      const dark = Math.max(Math.abs(r), Math.abs(c)) !== 1;
      setFuncModule(modules, isFunc, cr + r, cc + c, dark);
    }
  }
}

function drawFormatInfo(modules: boolean[][], isFunc: boolean[][], formatBits: number): void {
  const size = modules.length;
  const bitAt = (i: number) => ((formatBits >> i) & 1) === 1;

  // Copy 1: around top-left finder
  const topLeftRow = [8, 8, 8, 8, 8, 8, 8, 8, 7, 5, 4, 3, 2, 1, 0];
  const topLeftCol = [0, 1, 2, 3, 4, 5, 7, 8, 8, 8, 8, 8, 8, 8, 8];
  for (let i = 0; i < 15; i++) {
    setFuncModule(modules, isFunc, topLeftRow[i], topLeftCol[i], bitAt(14 - i));
  }

  // Copy 2: bottom-left vertical + top-right horizontal
  for (let i = 0; i < 7; i++) {
    setFuncModule(modules, isFunc, size - 1 - i, 8, bitAt(14 - i));
  }
  for (let i = 0; i < 8; i++) {
    setFuncModule(modules, isFunc, 8, size - 8 + i, bitAt(7 - i));
  }
}

function placeDataBits(modules: boolean[][], isFunc: boolean[][], stream: Uint8Array): void {
  const size = modules.length;
  const totalBits = stream.length * 8;
  let bitIdx = 0;
  let upward = true;

  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // Skip vertical timing column
    for (let step = 0; step < size; step++) {
      const row = upward ? size - 1 - step : step;
      for (let lr = 0; lr < 2; lr++) {
        const col = right - lr;
        if (isFunc[row][col]) continue;
        let bit = false;
        if (bitIdx < totalBits) {
          bit = ((stream[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1) === 1;
          bitIdx++;
        }
        modules[row][col] = bit;
      }
    }
    upward = !upward;
  }
}

function evaluatePenalty(modules: boolean[][]): number {
  const size = modules.length;
  let penalty = 0;

  // Rule 1: runs of >= 5 identical modules in rows/cols
  const scoreRun = (count: number) => (count >= 5 ? 3 + (count - 5) : 0);
  for (let r = 0; r < size; r++) {
    let run = 1;
    for (let c = 1; c < size; c++) {
      if (modules[r][c] === modules[r][c - 1]) run++;
      else {
        penalty += scoreRun(run);
        run = 1;
      }
    }
    penalty += scoreRun(run);
  }
  for (let c = 0; c < size; c++) {
    let run = 1;
    for (let r = 1; r < size; r++) {
      if (modules[r][c] === modules[r - 1][c]) run++;
      else {
        penalty += scoreRun(run);
        run = 1;
      }
    }
    penalty += scoreRun(run);
  }

  // Rule 2: 2x2 identical blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r][c];
      if (modules[r][c + 1] === v && modules[r + 1][c] === v && modules[r + 1][c + 1] === v) {
        penalty += 3;
      }
    }
  }

  // Rule 3: finder-like 1:1:3:1:1 patterns
  const patA = [true, false, true, true, true, false, true, false, false, false, false];
  const patB = [false, false, false, false, true, false, true, true, true, false, true];
  const matches = (line: boolean[], start: number, pat: boolean[]) => {
    for (let i = 0; i < 11; i++) {
      if (line[start + i] !== pat[i]) return false;
    }
    return true;
  };
  for (let r = 0; r < size; r++) {
    for (let c = 0; c <= size - 11; c++) {
      if (matches(modules[r], c, patA) || matches(modules[r], c, patB)) penalty += 40;
    }
  }
  const colBuf = new Array<boolean>(size);
  for (let c = 0; c < size; c++) {
    for (let r = 0; r < size; r++) colBuf[r] = modules[r][c];
    for (let r = 0; r <= size - 11; r++) {
      if (matches(colBuf, r, patA) || matches(colBuf, r, patB)) penalty += 40;
    }
  }

  // Rule 4: dark module balance
  let dark = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) dark++;
    }
  }
  const total = size * size;
  const pct = (dark * 100) / total;
  const steps = Math.floor(Math.abs(pct - 50) / 5);
  penalty += steps * 10;

  return penalty;
}

export interface QrMatrixResult {
  version: number;
  size: number;
  mask: number;
  modules: boolean[][];
}

export function encodeQrMatrix(text: string): QrMatrixResult {
  if (text.length === 0) {
    throw new Error("QR payload cannot be empty");
  }
  const bytes = new TextEncoder().encode(text);
  const spec = selectVersion(bytes.length);
  const dataCodewords = encodeDataCodewords(bytes, spec);
  const stream = interleaveWithEc(dataCodewords, spec);

  const { modules: base, isFunc } = createMatrix(spec.size);

  // Finder patterns + separators
  drawFinder(base, isFunc, 0, 0);
  drawFinder(base, isFunc, 0, spec.size - 7);
  drawFinder(base, isFunc, spec.size - 7, 0);

  // Timing patterns
  for (let i = 8; i < spec.size - 8; i++) {
    const dark = i % 2 === 0;
    setFuncModule(base, isFunc, 6, i, dark);
    setFuncModule(base, isFunc, i, 6, dark);
  }

  // Alignment pattern (V2..V6 have a single interior alignment square)
  if (spec.alignCenter > 0) {
    drawAlignment(base, isFunc, spec.alignCenter, spec.alignCenter);
  }

  // Mandatory dark module
  setFuncModule(base, isFunc, 4 * spec.version + 9, 8, true);

  // Reserve format info cells before placing data
  drawFormatInfo(base, isFunc, 0);

  placeDataBits(base, isFunc, stream);

  let bestMask = 0;
  let bestPenalty = Number.POSITIVE_INFINITY;
  let bestModules = base;

  for (let mask = 0; mask < 8; mask++) {
    const cand = base.map((row) => row.slice());
    for (let r = 0; r < spec.size; r++) {
      for (let c = 0; c < spec.size; c++) {
        if (!isFunc[r][c] && maskBit(mask, r, c)) {
          cand[r][c] = !cand[r][c];
        }
      }
    }
    const fmt = computeFormatBits(mask);
    const fmtFunc = isFunc.map((row) => row.slice());
    drawFormatInfo(cand, fmtFunc, fmt);

    const pen = evaluatePenalty(cand);
    if (pen < bestPenalty) {
      bestPenalty = pen;
      bestMask = mask;
      bestModules = cand;
    }
  }

  return {
    version: spec.version,
    size: spec.size,
    mask: bestMask,
    modules: bestModules,
  };
}

function escapeAttr(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function renderQrSvg(data: string, opts: QrSvgOptions = {}): string {
  const { size = 220, fg = "#0c121b", bg = "#ffffff", quietZone = 4, label = "Join code QR" } = opts;
  const qr = encodeQrMatrix(data);
  const total = qr.size + quietZone * 2;
  const rects: string[] = [];

  for (let r = 0; r < qr.size; r++) {
    let runStart = -1;
    for (let c = 0; c <= qr.size; c++) {
      const dark = c < qr.size && qr.modules[r][c];
      if (dark && runStart < 0) {
        runStart = c;
      } else if (!dark && runStart >= 0) {
        const len = c - runStart;
        rects.push(`<rect x="${runStart + quietZone}" y="${r + quietZone}" width="${len}" height="1" fill="${escapeAttr(fg)}"/>`);
        runStart = -1;
      }
    }
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${size}" height="${size}" shape-rendering="crispEdges" role="img" aria-label="${escapeAttr(label)}">`,
    `<rect x="0" y="0" width="${total}" height="${total}" fill="${escapeAttr(bg)}"/>`,
    rects.join(""),
    `</svg>`,
  ].join("");
}
