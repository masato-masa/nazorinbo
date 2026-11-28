// 人間風ソルバー: 探索（総当たり）をせず、人が盤を見て使う推論だけで解く。
//
// 線を「辺」で考える。辺の状態は 未定 / 通る / 通らない。使う推論は次だけ。
//   ・次数: 花は線が 2 本つながる、S と G は 1 本、ふつうのマスは 0 本か 2 本。
//     → 行き止まりになる（出口が足りない）辺は通らない／出口が丁度足りない辺は通る（次数 1 のマスの強制）
//   ・輪を作る辺は通らない（線がつながったら、その両端を結ぶ辺は使えない）
//   ・連結性: すべての花と G に S から届かなければ矛盾。届く道が 1 本しかない花の道は通る（必ず通る花の出口を塞がない）
// これで決まらないとき、人は「ここを通ると仮定する → 矛盾が出る」を試す（仮定 1 段）。
// その仮定の中でさらに仮定を置くのが 2 段。必要な段数が人間の難しさの主な指標。
import { neighbors, type Board } from '../src/logic.ts';

const UNK = 0;
const IN = 1;
const OUT = 2;

export interface Model {
  n: number;
  N: number;
  E: number;
  ea: Int32Array;
  eb: Int32Array;
  inc: number[][];
  need: Uint8Array; // 0 ふつう 1 花 2 S/G
  stone: Uint8Array;
  s: number;
  g: number;
  flowers: number[];
}

export function model(b: Board): Model {
  const { n } = b;
  const N = n * n;
  const ea: number[] = [];
  const eb: number[] = [];
  const inc: number[][] = Array.from({ length: N }, () => []);
  for (let i = 0; i < N; i++) {
    if (b.stone[i]) continue;
    for (const j of neighbors(n, i)) {
      if (j > i && !b.stone[j]) {
        inc[i]!.push(ea.length);
        inc[j]!.push(ea.length);
        ea.push(i);
        eb.push(j);
      }
    }
  }
  const need = new Uint8Array(N);
  const flowers: number[] = [];
  for (let i = 0; i < N; i++) if (b.flower[i]) { need[i] = 1; flowers.push(i); }
  need[b.s] = 2;
  need[b.g] = 2;
  return { n, N, E: ea.length, ea: Int32Array.from(ea), eb: Int32Array.from(eb), inc, need, stone: b.stone, s: b.s, g: b.g, flowers };
}

const PASS = 0;
const CONTRA = 1;
const DONE = 2;

class Work {
  parent: Int32Array;
  disc: Int32Array;
  low: Int32Array;
  cnt: Int32Array;
  clock = 0;
  m: Model;
  constructor(m: Model) {
    this.m = m;
    this.parent = new Int32Array(m.N);
    this.disc = new Int32Array(m.N);
    this.low = new Int32Array(m.N);
    this.cnt = new Int32Array(m.N);
  }
  find(x: number): number {
    const p = this.parent;
    while (p[x] !== x) {
      p[x] = p[p[x]!]!;
      x = p[x]!;
    }
    return x;
  }
}

/** 推論を固定点まで。戻り値 [状態, 回数]。回数 = 推論の「ラウンド」（並べて 1 手と数える）。 */
function propagate(w: Work, st: Uint8Array): [number, number] {
  const m = w.m;
  const { N, inc, need, ea, eb, s, g } = m;
  let rounds = 0;
  for (;;) {
    let changed = false;
    // 1. 次数
    for (let c = 0; c < N; c++) {
      const ic = inc[c]!;
      if (!ic.length) continue;
      let I = 0;
      let U = 0;
      for (const e of ic) {
        const v = st[e]!;
        if (v === IN) I++;
        else if (v === UNK) U++;
      }
      const k = need[c]!;
      if (k === 1 || k === 2) {
        const want = k === 1 ? 2 : 1;
        if (I > want || I + U < want) return [CONTRA, rounds];
        if (U > 0) {
          if (I === want) {
            for (const e of ic) if (st[e] === UNK) st[e] = OUT;
            changed = true;
          } else if (I + U === want) {
            for (const e of ic) if (st[e] === UNK) st[e] = IN;
            changed = true;
          }
        }
      } else {
        if (I > 2) return [CONTRA, rounds];
        if (U > 0) {
          if (I === 2) {
            for (const e of ic) if (st[e] === UNK) st[e] = OUT;
            changed = true;
          } else if (I === 1) {
            if (U === 0) return [CONTRA, rounds];
            if (U === 1) {
              for (const e of ic) if (st[e] === UNK) st[e] = IN;
              changed = true;
            }
          } else if (U === 1) {
            for (const e of ic) if (st[e] === UNK) st[e] = OUT;
            changed = true;
          }
        } else if (I === 1) return [CONTRA, rounds];
      }
    }
    // 2. 輪
    for (let i = 0; i < N; i++) w.parent[i] = i;
    for (let e = 0; e < m.E; e++) {
      if (st[e] !== IN) continue;
      const a = w.find(ea[e]!);
      const b = w.find(eb[e]!);
      if (a === b) return [CONTRA, rounds];
      w.parent[a] = b;
    }
    for (let e = 0; e < m.E; e++) {
      if (st[e] === UNK && w.find(ea[e]!) === w.find(eb[e]!)) {
        st[e] = OUT;
        changed = true;
      }
    }
    // 3. S と G がつながった: 花は全部その線の上、ほかに線は無い
    let done = false;
    if (w.find(s) === w.find(g)) {
      const r = w.find(s);
      for (const f of m.flowers) if (w.find(f) !== r) return [CONTRA, rounds];
      for (let e = 0; e < m.E; e++) {
        if (st[e] === IN && w.find(ea[e]!) !== r) return [CONTRA, rounds];
        if (st[e] === UNK) {
          st[e] = OUT;
          changed = true;
        }
      }
      done = true;
    }
    if (changed) {
      rounds++;
      continue;
    }
    if (done) return [DONE, rounds];
    // 4. 連結性（S から届くか。S・G は通り抜けられない）と、通る道が 1 本しかない花の道
    w.clock = 0;
    w.disc.fill(0);
    w.cnt.fill(0);
    let rootFlowerKids = 0;
    let forced = false;
    const dfs = (u: number, pe: number): void => {
      w.disc[u] = w.low[u] = ++w.clock;
      if (m.need[u] === 1) w.cnt[u] = 1;
      for (const e of inc[u]!) {
        if (e === pe || st[e] === OUT) continue;
        const v = ea[e] === u ? eb[e]! : ea[e]!;
        if (v === g) continue;
        if (w.disc[v]) {
          if (w.disc[v]! < w.low[u]!) w.low[u] = w.disc[v]!;
          continue;
        }
        dfs(v, e);
        w.cnt[u]! += w.cnt[v]!;
        if (w.low[v]! < w.low[u]!) w.low[u] = w.low[v]!;
        if (w.low[v]! > w.disc[u]! && w.cnt[v]! > 0) {
          if (u === s) rootFlowerKids++;
          if (st[e] === UNK) {
            st[e] = IN;
            forced = true;
          }
        } else if (u === s && w.cnt[v]! > 0) rootFlowerKids++;
      }
    };
    dfs(s, -1);
    for (const f of m.flowers) if (!w.disc[f]) return [CONTRA, rounds];
    if (rootFlowerKids > 1) return [CONTRA, rounds];
    let gOk = false;
    for (const e of inc[g]!) {
      if (st[e] === OUT) continue;
      const v = ea[e] === g ? eb[e]! : ea[e]!;
      if (w.disc[v]) gOk = true;
    }
    if (!gOk) return [CONTRA, rounds];
    if (forced) {
      rounds++;
      continue;
    }
    return [PASS, rounds];
  }
}

export interface HumanResult {
  /** 解けた最小の仮定の段数（0 = 推論だけ、1 = 「ここを通ると仮定→矛盾」を 1 段、…）。解けなければ -1 */
  depth: number;
  /** 段 0 の推論のラウンド数（最初に決まるところまで） */
  rounds: number;
  /** 段 0 で止まったときの未定の辺の数 / 全体の辺の数 */
  openAfter0: number;
  edges: number;
  /** 解くのに使った「仮定→矛盾」の回数（depth の段で、外側のループ） */
  trials: number;
  /** 解けた段までの総推論呼び出し数（計算量の目安） */
  work: number;
  /** 推論で出た線（通る辺の集合から S→G にたどったセル列）。解けなければ null */
  line: number[] | null;
}

/** 仮定を depth 段まで使って解けるか。 */
function solveRec(w: Work, st: Uint8Array, d: number, acc: { trials: number; work: number }): number {
  acc.work++;
  const [r] = propagate(w, st);
  if (r === CONTRA) return CONTRA;
  if (r === DONE) return DONE;
  if (d === 0) return PASS;
  const E = w.m.E;
  let progress = true;
  while (progress) {
    progress = false;
    for (let e = 0; e < E; e++) {
      if (st[e] !== UNK) continue;
      for (const v of [IN, OUT]) {
        const t = st.slice();
        t[e] = v;
        const rr = solveRec(w, t, d - 1, acc);
        if (rr === CONTRA) {
          st[e] = v === IN ? OUT : IN;
          acc.trials++;
          acc.work++;
          const [q] = propagate(w, st);
          if (q === CONTRA) return CONTRA;
          if (q === DONE) return DONE;
          progress = true;
          break;
        }
        if (rr === DONE) {
          st.set(t);
          return DONE;
        }
      }
    }
  }
  return PASS;
}

/** 通る辺を S からたどって、セル列にする。 */
function lineOf(m: Model, st: Uint8Array): number[] {
  const out = [m.s];
  const used = new Set<number>();
  let cur = m.s;
  for (;;) {
    let nxt = -1;
    for (const e of m.inc[cur]!) {
      if (st[e] !== IN || used.has(e)) continue;
      used.add(e);
      nxt = m.ea[e] === cur ? m.eb[e]! : m.ea[e]!;
      break;
    }
    if (nxt < 0) break;
    out.push(nxt);
    cur = nxt;
  }
  return out;
}

export function humanSolve(b: Board, maxDepth = 3, m: Model = model(b)): HumanResult {
  const w = new Work(m);
  const st0 = new Uint8Array(m.E);
  const base = st0.slice();
  const [r0, rounds] = propagate(w, base);
  let open = 0;
  for (let e = 0; e < m.E; e++) if (base[e] === UNK) open++;
  if (r0 === CONTRA) return { depth: -1, rounds, openAfter0: open, edges: m.E, trials: 0, work: 1, line: null };
  if (r0 === DONE) return { depth: 0, rounds, openAfter0: 0, edges: m.E, trials: 0, work: 1, line: lineOf(m, base) };
  for (let d = 1; d <= maxDepth; d++) {
    const acc = { trials: 0, work: 0 };
    const st = base.slice();
    const r = solveRec(w, st, d, acc);
    if (r === DONE) return { depth: d, rounds, openAfter0: open, edges: m.E, trials: acc.trials, work: acc.work, line: lineOf(m, st) };
  }
  return { depth: -1, rounds, openAfter0: open, edges: m.E, trials: 0, work: 0, line: null };
}

/** 人間風の難度: 段数を主に、同じ段の中では「段 0 で決まらず残った辺の割合」と推論ラウンド数で並べる。 */
export function humanScore(h: HumanResult): number {
  if (h.depth < 0) return 99;
  return h.depth * 10 + 10 * (h.openAfter0 / Math.max(1, h.edges)) + Math.min(8, h.rounds * 0.6) + Math.min(2, Math.log10(1 + h.trials));
}
