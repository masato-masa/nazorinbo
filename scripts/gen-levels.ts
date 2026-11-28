// 面の生成。  npm run levels   → src/levels.json を書く
//
// 手筋を先に決める: まず正解の道（スタート→ゴール）を作り、その道の外のマスに石、道の上のマスに花を
// 置いていく。別の解が残っているあいだ、「別の解を殺す石か花」を足し、唯一解になったら、
// 要らない石と花を外して切り詰める。レベル番号 + 試行番号 → シード（決定的）。
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { formatBoard, neighbors, pathToSol, type Board } from '../src/logic.ts';
import { countA, exactRate } from './solver.ts';
import { humanScore, humanSolve } from './human.ts';
import { MAX_NOTES } from '../src/ui/scale.ts';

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
  { name: 'こみち', n: 6, minFill: 0.6, touch: 1.5, pStone: 0.4, pFlower: 0.4, wStone: 0.5, strip: 0.6 },
  { name: 'ぬまの ほとり', n: 6, minFill: 0.55, touch: 0.8, pStone: 0.3, pFlower: 0.4, wStone: 0.45, strip: 0.7 },
  { name: 'いしだたみ', n: 7, minFill: 0.55, touch: 1.5, pStone: 0.35, pFlower: 0.4, wStone: 0.5, strip: 0.6 },
  { name: 'まよいみち', n: 7, minFill: 0.55, touch: 0.8, pStone: 0.25, pFlower: 0.4, wStone: 0.4, strip: 0.5 },
  { name: 'たかい おか', n: 8, minFill: 0.55, touch: 1.5, pStone: 0.3, pFlower: 0.4, wStone: 0.45, strip: 0.5 },
  { name: 'ひみつの はなぞの', n: 9, minFill: 0.55, touch: 1.5, pStone: 0.3, pFlower: 0.4, wStone: 0.4, strip: 0.5 },
];
export const PER_WORLD = 5;
const BUDGET = 400_000;
const FAILWHY = { same: 0, abort: 0, fin: 0, iter: 0, path: 0 };
void FAILWHY;

export interface Puzzle {
  n: number;
  /** 人間風ソルバー: 必要な仮定の段数 / 段 0 の後に残る辺の割合 / 仮定→矛盾の回数 / 推論ラウンド / 難度 */
  hd: number;
  ho: number;
  ht: number;
  hr: number;
  hs: number;
  /** 石が作る行き止まり（出口が 1 つしかない空きマス）の数 */
  pockets: number;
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
  const hu = humanSolve(b, 2);
  let pockets = 0;
  for (let i = 0; i < N; i++) {
    if (stone[i] || i === s || i === g) continue;
    if (neighbors(n, i).filter((v) => !stone[v]).length <= 1) pockets++;
  }
  return {
    n,
    hd: hu.depth,
    ho: +(hu.openAfter0 / hu.edges).toFixed(3),
    ht: hu.trials,
    hr: hu.rounds,
    hs: hu.depth < 0 ? 99 : +(humanScore(hu) + sizeBonus(n)).toFixed(2),
    pockets,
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

export const MAX_ATTEMPT = 700;
/** 盤が大きいほど見る場所が増える。難度に足す（ワールドをまたいだ単調さのため）。 */
export const sizeBonus = (n: number): number => 4 * (n - 4);
/** 花の数の上限（音階の音の数。これを超えると同じ音が重なる）。 */
export const maxFlowers = MAX_NOTES;
/** 花の数の下限。盤の 16%（4×4 で 3、9×9 で 13）。 */
export const minFlowers = (n: number): number => Math.max(3, Math.round(0.16 * n * n));
/** 手がかり（石＋花）が盤に占める割合の下限。7×7 以上は 4 割（後半が手がかり不足にならないように）。 */
export const minClue = (n: number): number => (n >= 7 ? 0.4 : 0);

export interface LevelRec {
  id: string;
  n: number;
  rows: string[];
  sol: string;
  /** 生成に使った試行番号（シード = levelSeed(world * 1000 + a, 0)） */
  a: number;
  /** 人間風ソルバー: 仮定の段数 / 残った辺の割合 / 仮定→矛盾の回数 / 推論ラウンド / 難度 */
  hd: number;
  ho: number;
  ht: number;
  hr: number;
  hs: number;
  /** 石が作る行き止まりの数 */
  pk: number;
  /** 探索の指標（参考。順序には使わない） */
  nodes: number;
  wd: number;
  rateLog: number;
}

/** ワールド w・試行 a から決まる 1 面。条件に合わなければ null。 */
export const rawCandidate = (w: number, a: number): Puzzle | null => makePuzzle(WORLDS[w]!, levelSeed(w * 1000 + a, 0));
export function candidate(w: number, a: number): Puzzle | null {
  return gated(rawCandidate(w, a));
}
function gated(p: Puzzle | null): Puzzle | null {
  if (!p) return null;
  const n = p.n;
  if (p.flowers < minFlowers(n) || p.flowers > maxFlowers || p.sol.length < n + 2) return null;
  if ((p.flowers + p.stones) / (n * n) < minClue(n)) return null;
  if (p.hd < 0) return null; // 仮定 2 段でも推論で解けない面は人にはつらいので入れない
  return p;
}

/** 面ごとの条件（導入の段階）。d = 仮定の段数、pk = 石が作る行き止まり、wd = 外れた枝が何手先まで進むか（戻りが要る深さ）。 */
export interface Slot {
  dmin?: number;
  dmax?: number;
  pkMin?: number;
  pkMax?: number;
  wdMin?: number;
  wdMax?: number;
  /** 難度の目標を、条件に合う候補の分位（0〜1）で指定。無ければ面の位置から。 */
  q?: number;
}
const D0: Slot = { dmin: 0, dmax: 0 };
export const CURRICULUM: Slot[][] = [
  // W1 4×4: 一本道 → 石が行き止まりを作る → 戻りが必要になる
  [
    { ...D0, pkMax: 0, wdMax: 1 },
    { ...D0, pkMin: 1, wdMax: 1 },
    { ...D0, pkMin: 1, wdMax: 1 },
    { ...D0, wdMin: 2 },
    { ...D0, wdMin: 2, pkMin: 1 },
  ],
  // W2 5×5: 行き止まり → 戻り（深く）→ 両方
  [
    { ...D0, pkMin: 1 },
    { ...D0, wdMin: 2 },
    { ...D0, wdMin: 3 },
    { ...D0, wdMin: 3, pkMin: 1 },
    { ...D0, wdMin: 4 },
  ],
  // W3 6×6: 推論だけの面から、「ここを通ると仮定する」が要る面へ
  [{ ...D0 }, { dmin: 1 }, { dmin: 1 }, { dmin: 1 }, { dmin: 1 }],
  [{ dmin: 1 }, { dmin: 1 }, { dmin: 1 }, { dmin: 1 }, { dmin: 1 }],
  [{ dmin: 1 }, { dmin: 1 }, { dmin: 1 }, { dmin: 1 }, { dmin: 1 }],
  [{ dmin: 1 }, { dmin: 1 }, { dmin: 1 }, { dmin: 1 }, { dmin: 1 }],
  [{ dmin: 1 }, { dmin: 1 }, { dmin: 1 }, { dmin: 1 }, { dmin: 1 }],
  [{ dmin: 1 }, { dmin: 1 }, { dmin: 1 }, { dmin: 1 }, { dmin: 1 }],
];
const fits = (p: Puzzle, s: Slot): boolean =>
  p.hd >= (s.dmin ?? 0) &&
  p.hd <= (s.dmax ?? 9) &&
  p.pockets >= (s.pkMin ?? 0) &&
  p.pockets <= (s.pkMax ?? 99) &&
  p.wrongDepth >= (s.wdMin ?? 0) &&
  p.wrongDepth <= (s.wdMax ?? 99);

const toRec = (id: string, p: Puzzle, a: number): LevelRec => ({
  id,
  n: p.n,
  rows: p.rows,
  sol: p.sol,
  a,
  hd: p.hd,
  ho: p.ho,
  ht: p.ht,
  hr: p.hr,
  hs: p.hs,
  pk: p.pockets,
  nodes: p.nodes,
  wd: p.wrongDepth,
  rateLog: +p.rateLog.toFixed(3),
});

function generate(): LevelRec[][] {
  const out: LevelRec[][] = [];
  const seen = new Set<string>();
  let prev = -Infinity;
  for (let w = 0; w < WORLDS.length; w++) {
    // 候補を集める（条件を満たす面が十分そろうまで）
    const pool: { p: Puzzle; a: number }[] = [];
    // 開発用: 面の生成に成功した試行番号を保存しておくと、条件だけ変えた再選定が速い（POOLCACHE=ファイルの前半。ワールドごとに別ファイル）
    const cachePath = process.env.POOLCACHE ? `${process.env.POOLCACHE}.${w}` : '';
    const cached: number[] | null = cachePath && existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, 'utf8')) : null;
    const okA: number[] = [];
    for (const a of cached ?? Array.from({ length: MAX_ATTEMPT }, (_, i) => i)) {
      const raw = rawCandidate(w, a);
      if (raw) okA.push(a);
      const p = gated(raw);
      if (p) pool.push({ p, a });
    }
    if (cachePath && !cached) writeFileSync(cachePath, JSON.stringify(okA));
    console.log(`W${w + 1}: 候補 ${pool.length}`);
    // 面ごとに、条件に合い・前の面より難しく・目標の分位に近い候補を選ぶ（行き詰まったら 1 つ前の面から選び直す）
    const wantQ = (k: number): number => CURRICULUM[w]![k]!.q ?? 0.1 + (0.65 * k) / (PER_WORLD - 1);
    const chosen: { p: Puzzle; a: number }[] = [];
    const dfs = (k: number, prevScore: number): boolean => {
      if (k === PER_WORLD) return true;
      const slot = CURRICULUM[w]![k]!;
      const base = pool.filter((c) => fits(c.p, slot)).sort((x, y) => x.p.hs - y.p.hs);
      const elig = base.filter((c) => c.p.hs >= prevScore + 0.05 && !seen.has(canonical(c.p.rows)) && !chosen.includes(c));
      const target = base.length ? base[Math.min(base.length - 1, Math.floor(wantQ(k) * base.length))]!.p.hs : 0;
      elig.sort((x, y) => Math.abs(x.p.hs - target) - Math.abs(y.p.hs - target));
      for (const c of elig.slice(0, 12)) {
        chosen.push(c);
        if (dfs(k + 1, c.p.hs)) return true;
        chosen.pop();
      }
      return false;
    };
    if (!dfs(0, prev)) throw new Error(`W${w + 1} の面が条件どおりに作れない`);
    const list: LevelRec[] = [];
    chosen.forEach((pick, k) => {
      seen.add(canonical(pick.p.rows));
      prev = pick.p.hs;
      list.push(toRec(`${w + 1}-${k + 1}`, pick.p, pick.a));
      console.log(`${w + 1}-${k + 1} n=${pick.p.n} 段${pick.p.hd} 残り${pick.p.ho} 仮定${pick.p.ht} 難度${pick.p.hs} 花${pick.p.flowers} 石${pick.p.stones} 行止${pick.p.pockets} wd${pick.p.wrongDepth} (a=${pick.a})`);
    });
    out.push(list);
  }
  return out;
}

if (process.argv[1]?.endsWith('gen-levels.ts') && process.argv[2] === '--scan') {
  // 開発用: ワールド w だけ全試行を走らせて、成功した試行番号を POOLCACHE.w に書く（並列に走らせるため）
  const w = Number(process.argv[3]);
  const ok: number[] = [];
  for (let a = 0; a < MAX_ATTEMPT; a++) if (rawCandidate(w, a)) ok.push(a);
  writeFileSync(`${process.env.POOLCACHE}.${w}`, JSON.stringify(ok));
  console.log(`W${w + 1}: 成功 ${ok.length}/${MAX_ATTEMPT}`);
} else if (process.argv[1]?.endsWith('gen-levels.ts')) {
  const worlds = generate();
  const json = worlds.map((levels, w) => ({ name: WORLDS[w]!.name, n: WORLDS[w]!.n, levels }));
  writeFileSync(new URL('../src/levels.json', import.meta.url), JSON.stringify(json, null, 1) + '\n');
  console.log('src/levels.json を書きました。');
}
