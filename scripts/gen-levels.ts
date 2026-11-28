// 面の生成。  npm run levels   → src/levels.json を書く
//
// 手筋を先に決める: まず正解の道（スタート→ゴール）を作り、その道の外のマスに石、道の上のマスに花を
// 置いていく。別の解が残っているあいだ、「別の解を殺す石か花」を足し、唯一解になったら、
// 要らない石と花を外して切り詰める。レベル番号 + 試行番号 → シード（決定的）。
import { writeFileSync } from 'node:fs';
import { formatBoard, neighbors, pathToSol, type Board } from '../src/logic.ts';
import { countA, exactRate } from './solver.ts';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const levelSeed = (ordinal: number, attempt: number): number =>
  (Math.imul(ordinal + 1, 0x9e3779b1) ^ Math.imul(attempt + 1, 0x85ebca6b)) >>> 0;

export interface WorldPlan {
  name: string;
  n: number;
  /** 道の長さの下限（盤の何割） */
  minFill: number;
  /** 道が自分の体に触れるのを嫌う強さ（大きいほど細い道） */
  touch: number;
  /** 最初に置く石の割合（道の外のマスのうち） */
  pStone: number;
  /** 最初に置く花の割合（道の中のマスのうち） */
  pFlower: number;
  /** 解を殺す手に、石を選ぶ重み（残りは花） */
  wStone: number;
  /** 切り詰めで、各手がかりを外してみる確率 */
  strip: number;
}
export const WORLDS: WorldPlan[] = [
  { name: 'はじまりの にわ', n: 4, minFill: 0.6, touch: 1.5, pStone: 0.5, pFlower: 0.5, wStone: 0.5, strip: 0.2 },
  { name: 'ちいさな はたけ', n: 5, minFill: 0.6, touch: 1.5, pStone: 0.45, pFlower: 0.4, wStone: 0.5, strip: 0.4 },
  { name: 'こみち', n: 6, minFill: 0.6, touch: 1.5, pStone: 0.4, pFlower: 0.35, wStone: 0.5, strip: 0.6 },
  { name: 'ぬまの ほとり', n: 6, minFill: 0.55, touch: 1.5, pStone: 0.3, pFlower: 0.3, wStone: 0.45, strip: 0.9 },
  { name: 'いしだたみ', n: 7, minFill: 0.55, touch: 1.5, pStone: 0.35, pFlower: 0.3, wStone: 0.5, strip: 0.8 },
  { name: 'まよいみち', n: 7, minFill: 0.55, touch: 1.5, pStone: 0.25, pFlower: 0.25, wStone: 0.4, strip: 1 },
  { name: 'たかい おか', n: 8, minFill: 0.55, touch: 1.5, pStone: 0.3, pFlower: 0.25, wStone: 0.45, strip: 1 },
  { name: 'ひみつの はなぞの', n: 9, minFill: 0.55, touch: 1.5, pStone: 0.25, pFlower: 0.2, wStone: 0.4, strip: 1 },
];
export const PER_WORLD = 5;
const BUDGET = 400_000;
const FAILWHY = { same: 0, abort: 0, fin: 0, iter: 0, path: 0 };
void FAILWHY;

export interface Puzzle {
  n: number;
  rows: string[];
  sol: string;
  nodes: number;
  wrongDepth: number;
  rateLog: number;
  stones: number;
  flowers: number;
  score: number;
}

function randomPath(n: number, rng: () => number, minLen: number, lam: number): number[] | null {
  const N = n * n;
  for (let tries = 0; tries < 30; tries++) {
    const start = Math.floor(rng() * N);
    const seen = new Uint8Array(N);
    const p = [start];
    seen[start] = 1;
    for (;;) {
      const u = p[p.length - 1]!;
      const cand = neighbors(n, u).filter((v) => !seen[v]);
      if (!cand.length) break;
      // 自分の体に触れる隣は選びにくくする（触れると、同じマスを順違いに通る別解ができやすい）。行き先の少ない隣は少し優先。
      const deg = cand.map((v) => neighbors(n, v).filter((w) => !seen[w]).length);
      const wts = cand.map((v, k) => {
        const contacts = neighbors(n, v).filter((w) => seen[w] && w !== u).length;
        return Math.exp(-lam * contacts) * (deg[k]! <= 1 ? 1.6 : 1);
      });
      let x = rng() * wts.reduce((a, v) => a + v, 0);
      let pick = cand[cand.length - 1]!;
      for (let k = 0; k < cand.length; k++) {
        x -= wts[k]!;
        if (x <= 0) {
          pick = cand[k]!;
          break;
        }
      }
      seen[pick] = 1;
      p.push(pick);
    }
    if (p.length >= minLen) return p;
  }
  return null;
}

const shuffle = <T>(a: T[], rng: () => number): T[] => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
};

export const scoreOf = (nodes: number, wrongDepth: number, rateLog: number): number =>
  rateLog + 1.5 * Math.log10(nodes + 1) + 0.25 * wrongDepth;

export function makePuzzle(plan: WorldPlan, seed: number): Puzzle | null {
  const rng = mulberry32(seed);
  const n = plan.n;
  const N = n * n;
  const path = randomPath(n, rng, Math.ceil(N * plan.minFill), plan.touch);
  if (!path) { FAILWHY.path++; return null; }
  // 長すぎる道は途中で切って、ゴールの位置をばらけさせる
  const maxLen = Math.max(Math.ceil(N * plan.minFill), Math.floor(N * (0.6 + rng() * 0.35)));
  const sol = path.slice(0, Math.min(path.length, maxLen));
  const onPath = new Uint8Array(N);
  for (const i of sol) onPath[i] = 1;
  const stone = new Uint8Array(N);
  const flower = new Uint8Array(N);
  const s = sol[0]!;
  const g = sol[sol.length - 1]!;
  for (let i = 0; i < N; i++) {
    if (!onPath[i] && rng() < plan.pStone) stone[i] = 1;
    if (onPath[i] && i !== s && i !== g && rng() < plan.pFlower) flower[i] = 1;
  }
  const mk = (): Board => ({ n, stone, flower, s, g, nFlowers: flower.reduce((a, v) => a + v, 0) });

  // 別の解が残るあいだ、それを殺す石か花を足す
  for (let iter = 0; iter < 200; iter++) {
    const r = countA(mk(), 2, 12, BUDGET);
    if (r.aborted) { FAILWHY.abort++; return null; }
    if (r.count <= 1) break;
    let stoneC: number[] = [];
    let flowerC: number[] = [];
    for (const alt of shuffle(r.sols.filter((q) => q.length !== sol.length || q.some((v, k) => v !== sol[k])), rng)) {
      const altSet = new Set(alt);
      stoneC = alt.filter((v) => !onPath[v]);
      flowerC = sol.filter((v) => v !== s && v !== g && !flower[v] && !altSet.has(v));
      if (stoneC.length || flowerC.length) break;
    }
    if (!stoneC.length && !flowerC.length) { FAILWHY.same++; return null; } // 同じマスの順違いは、印では区別できない
    const useStone = stoneC.length > 0 && (!flowerC.length || rng() < plan.wStone);
    if (useStone) stone[stoneC[Math.floor(rng() * stoneC.length)]!] = 1;
    else flower[flowerC[Math.floor(rng() * flowerC.length)]!] = 1;
  }
  let fin = countA(mk(), 2, 2, BUDGET);
  if (fin.aborted || fin.count !== 1) { FAILWHY.fin++; return null; }

  // 切り詰め: 手がかりを外しても唯一解のままなら外す
  const clues: [Uint8Array, number][] = [];
  for (let i = 0; i < N; i++) {
    if (stone[i]) clues.push([stone, i]);
    if (flower[i]) clues.push([flower, i]);
  }
  for (const [arr, i] of shuffle(clues, rng)) {
    if (rng() >= plan.strip) continue;
    arr[i] = 0;
    const r = countA(mk(), 2, 2, BUDGET);
    if (r.aborted || r.count !== 1) arr[i] = 1;
  }
  const b = mk();
  fin = countA(b, 2, 2);
  if (fin.count !== 1) return null;
  const solPath = fin.sols[0]!;
  const rate = exactRate(b, solPath);
  return {
    n,
    rows: formatBoard(b),
    sol: pathToSol(n, solPath),
    nodes: fin.nodes,
    wrongDepth: fin.wrongDepth,
    rateLog: rate.log10inv,
    stones: stone.reduce((a, v) => a + v, 0),
    flowers: b.nFlowers,
    score: scoreOf(fin.nodes, fin.wrongDepth, rate.log10inv),
  };
}

/** 左右・上下・回転 8 通りのうち辞書順で最小の盤（重複排除用）。 */
export function canonical(rows: string[]): string {
  const n = rows.length;
  const g = rows.map((r) => [...r]);
  const out: string[] = [];
  for (let t = 0; t < 8; t++) {
    const m = Array.from({ length: n }, (_, r) =>
      Array.from({ length: n }, (_, c) => {
        let rr = r;
        let cc = c;
        if (t & 1) cc = n - 1 - cc;
        if (t & 2) rr = n - 1 - rr;
        if (t & 4) [rr, cc] = [cc, rr];
        return g[rr]![cc]!;
      }).join(''),
    );
    out.push(m.join('/'));
  }
  return out.sort()[0]!;
}

/** ワールドごとの目標難度（始まり→終わり）。ワールドをまたいで単調に上がる。 */
export const TARGETS: [number, number][] = [
  [2.5, 5],
  [5.5, 8],
  [8.5, 10.5],
  [11, 12.7],
  [13, 14.5],
  [15, 17],
  [17.5, 20.5],
  [21, 25],
];
export const MAX_ATTEMPT = 300;
export const TOL = 0.5;
export const minFlowers = (n: number): number => Math.max(3, n - 1);

export const targetOf = (world: number, k: number): number => {
  const [lo, hi] = TARGETS[world]!;
  return lo + ((hi - lo) * k) / (PER_WORLD - 1);
};

export interface LevelRec {
  id: string;
  n: number;
  rows: string[];
  sol: string;
  /** 生成に使った試行番号（シード = levelSeed(通し番号, a)） */
  a: number;
  nodes: number;
  wd: number;
  rateLog: number;
  score: number;
}

/** 通し番号 i・試行 a から決まる 1 面。条件に合わなければ null。 */
export function candidate(i: number, a: number): Puzzle | null {
  const w = Math.floor(i / PER_WORLD);
  const p = makePuzzle(WORLDS[w]!, levelSeed(i, a));
  if (!p) return null;
  if (p.flowers < minFlowers(p.n) || p.sol.length < p.n + 2) return null;
  return p;
}

function generate(): LevelRec[][] {
  const out: LevelRec[][] = [];
  const seen = new Set<string>();
  let prev = -Infinity;
  for (let w = 0; w < WORLDS.length; w++) {
    const list: LevelRec[] = [];
    for (let k = 0; k < PER_WORLD; k++) {
      const i = w * PER_WORLD + k;
      const t = targetOf(w, k);
      let best: { p: Puzzle; a: number } | null = null;
      for (let a = 0; a < MAX_ATTEMPT; a++) {
        const p = candidate(i, a);
        if (!p || p.score < prev + 0.05 || seen.has(canonical(p.rows))) continue;
        if (!best || Math.abs(p.score - t) < Math.abs(best.p.score - t)) best = { p, a };
        if (Math.abs(p.score - t) <= TOL) break;
      }
      if (!best) throw new Error(`面 ${w + 1}-${k + 1} が作れない`);
      const { p, a } = best;
      seen.add(canonical(p.rows));
      prev = p.score;
      list.push({ id: `${w + 1}-${k + 1}`, n: p.n, rows: p.rows, sol: p.sol, a, nodes: p.nodes, wd: p.wrongDepth, rateLog: +p.rateLog.toFixed(3), score: +p.score.toFixed(3) });
      console.log(`${w + 1}-${k + 1} n=${p.n} 目標 ${t.toFixed(1)} 実際 ${p.score.toFixed(1)} (試行 ${a}) 花 ${p.flowers} 石 ${p.stones} nodes ${p.nodes}`);
    }
    out.push(list);
  }
  return out;
}

if (process.argv[1]?.endsWith('gen-levels.ts')) {
  const worlds = generate();
  const json = worlds.map((levels, w) => ({ name: WORLDS[w]!.name, n: WORLDS[w]!.n, levels }));
  writeFileSync(new URL('../src/levels.json', import.meta.url), JSON.stringify(json, null, 1) + '\n');
  console.log('src/levels.json を書きました。');
}
