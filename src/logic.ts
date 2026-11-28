// 盤とルールの純粋な部分（DOM に触らない。アプリと scripts/audit.ts の両方が使う）。
//
// 盤は文字列の行: '.' 空き / '#' 石 / 'o' 花 / 'S' スタート / 'G' ゴール。
// 解は 'U' 'D' 'L' 'R' の列（スタートから）。

export interface Board {
  n: number;
  stone: Uint8Array;
  flower: Uint8Array;
  s: number;
  g: number;
  nFlowers: number;
}

export function parseBoard(rows: string[]): Board {
  const n = rows.length;
  const stone = new Uint8Array(n * n);
  const flower = new Uint8Array(n * n);
  let s = -1;
  let g = -1;
  let nFlowers = 0;
  rows.forEach((row, r) => {
    if (row.length !== n) throw new Error(`盤が正方形でない: ${row}`);
    for (let c = 0; c < n; c++) {
      const ch = row[c]!;
      const i = r * n + c;
      if (ch === '#') stone[i] = 1;
      else if (ch === 'o') {
        flower[i] = 1;
        nFlowers++;
      } else if (ch === 'S') s = i;
      else if (ch === 'G') g = i;
    }
  });
  if (s < 0 || g < 0) throw new Error('S か G が無い');
  return { n, stone, flower, s, g, nFlowers };
}

export function formatBoard(b: Board): string[] {
  const rows: string[] = [];
  for (let r = 0; r < b.n; r++) {
    let row = '';
    for (let c = 0; c < b.n; c++) {
      const i = r * b.n + c;
      row += i === b.s ? 'S' : i === b.g ? 'G' : b.stone[i] ? '#' : b.flower[i] ? 'o' : '.';
    }
    rows.push(row);
  }
  return rows;
}

export const rc = (n: number, i: number): [number, number] => [Math.floor(i / n), i % n];

/** 上下左右（盤の外は除く）。順序は U R D L 固定。 */
export function neighbors(n: number, i: number): number[] {
  const r = Math.floor(i / n);
  const c = i % n;
  const out: number[] = [];
  if (r > 0) out.push(i - n);
  if (c < n - 1) out.push(i + 1);
  if (r < n - 1) out.push(i + n);
  if (c > 0) out.push(i - 1);
  return out;
}

export const adjacent = (n: number, a: number, b: number): boolean => {
  const d = Math.abs(a - b);
  if (d === n) return true;
  return d === 1 && Math.floor(a / n) === Math.floor(b / n);
};

export function solToPath(b: Board, sol: string): number[] {
  const p = [b.s];
  for (const ch of sol) {
    const cur = p[p.length - 1]!;
    p.push(ch === 'U' ? cur - b.n : ch === 'D' ? cur + b.n : ch === 'L' ? cur - 1 : cur + 1);
  }
  return p;
}

export function pathToSol(n: number, path: number[]): string {
  let s = '';
  for (let k = 1; k < path.length; k++) {
    const d = path[k]! - path[k - 1]!;
    s += d === -n ? 'U' : d === n ? 'D' : d === -1 ? 'L' : 'R';
  }
  return s;
}

export function flowersLeft(b: Board, path: number[]): number {
  let got = 0;
  for (const i of path) if (b.flower[i]) got++;
  return b.nFlowers - got;
}

export type Step = 'ok' | 'retract' | 'stone' | 'used' | 'goal' | 'far' | 'none';

/** 線の頭 path[last] から cell へ進めるか。 */
export function stepKind(b: Board, path: number[], cell: number): Step {
  if (cell < 0 || cell >= b.n * b.n) return 'none';
  if (path.length === 0) return cell === b.s ? 'ok' : 'far';
  const head = path[path.length - 1]!;
  if (cell === head) return 'none';
  if (!adjacent(b.n, head, cell)) return 'far';
  if (path.length >= 2 && path[path.length - 2] === cell) return 'retract';
  if (b.stone[cell]) return 'stone';
  if (path.includes(cell)) return 'used';
  if (cell === b.g && flowersLeft(b, path) > 0) return 'goal';
  return 'ok';
}

export const isWin = (b: Board, path: number[]): boolean =>
  path.length > 0 && path[path.length - 1] === b.g && flowersLeft(b, path) === 0;

/** 頭から先へ進める手が 1 つも無い（もどるしかない）。 */
export function isStuck(b: Board, path: number[]): boolean {
  if (path.length === 0 || isWin(b, path)) return false;
  const head = path[path.length - 1]!;
  return !neighbors(b.n, head).some((c) => stepKind(b, path, c) === 'ok');
}

/** ヒント: 正解との共通部分まで線を縮め（keep）、その先の cells 個を示す。 */
export function hintFor(sol: number[], path: number[], k = 3): { keep: number; cells: number[] } {
  let m = 0;
  while (m < path.length && m < sol.length && path[m] === sol[m]) m++;
  return { keep: m, cells: sol.slice(m, m + k) };
}

/** 盤上の座標（セル単位、左上が 0,0）→ セル番号。マスの縁（margin 割）に入ったら null（斜めに角を切って隣へ飛ばないように）。 */
/** 縁の捨て幅。マスが小さい盤（8×8 以上: 375 幅で 42px 以下）は狭くして、指が当たる芯を残す（0.12 → 0.08 で 76% → 84%）。 */
export const edgeMargin = (n: number): number => (n >= 8 ? 0.08 : 0.12);

export function cellAt(n: number, x: number, y: number, margin = edgeMargin(n)): number | null {
  if (x < 0 || y < 0 || x >= n || y >= n) return null;
  const c = Math.floor(x);
  const r = Math.floor(y);
  const fx = x - c;
  const fy = y - r;
  if (fx < margin || fx > 1 - margin || fy < margin || fy > 1 - margin) return null;
  return r * n + c;
}

/** 線分 (x0,y0)→(x1,y1) が通ったマスを順に（重複なし）返す。 */
export function cellsAlong(n: number, x0: number, y0: number, x1: number, y1: number, margin = edgeMargin(n)): number[] {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(1, Math.ceil(dist / 0.1));
  const out: number[] = [];
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    const c = cellAt(n, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, margin);
    if (c !== null && out[out.length - 1] !== c) out.push(c);
  }
  return out;
}

/** 保存した線が、この盤で本当に通れる線か（スタートから、隣どうし、石なし、重なりなし、ゴールは最後だけ）。 */
export function validLine(b: Board, p: unknown): p is number[] {
  if (!Array.isArray(p) || !p.length || p[0] !== b.s) return false;
  const seen = new Set<number>();
  for (let k = 0; k < p.length; k++) {
    const c = p[k];
    if (!Number.isInteger(c) || c < 0 || c >= b.n * b.n || b.stone[c] || seen.has(c)) return false;
    if (k > 0 && !adjacent(b.n, p[k - 1] as number, c)) return false;
    if (c === b.g && k !== p.length - 1) return false;
    seen.add(c);
  }
  return true;
}
