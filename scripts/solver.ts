// 解の個数を数える（方式 A: 前から DFS ＋ 連結性・次数の枝刈り）。
// 独立な方式 B は solver-b.ts（後ろから・メモ化 DP・ビット集合）、素朴な総当たり C は bruteCount。
import { neighbors, type Board } from '../src/logic.ts';

export interface CountResult {
  count: number;
  nodes: number;
  /** 見つけた解（最大 keep 個）。セル番号の列。 */
  sols: number[][];
  /** 分岐の深さ: 正解の道から外れた枝が、分かれてから何手先まで進むか（最大）。count が 1 のときだけ意味がある。 */
  wrongDepth: number;
  aborted: boolean;
}

export function countA(b: Board, limit = Infinity, keep = 2, budget = Infinity): CountResult {
  const { n, stone, flower, s, g } = b;
  const N = n * n;
  const nb: number[][] = Array.from({ length: N }, (_, i) => neighbors(n, i));
  const visited = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (stone[i]) visited[i] = 1;
  const path: number[] = [];
  const res: CountResult = { count: 0, nodes: 0, sols: [], wrongDepth: 0, aborted: false };
  const mark = new Int32Array(N);
  let stamp = 0;
  const queue = new Int32Array(N);
  let rem = b.nFlowers;

  /** head から先で、残りの花すべてとゴールに届くか。花は出入り 2 本の口が要る。 */
  function feasible(head: number): boolean {
    stamp++;
    let qh = 0;
    let qt = 0;
    queue[qt++] = head;
    mark[head] = stamp;
    let flowers = 0;
    let goal = false;
    while (qh < qt) {
      const u = queue[qh++]!;
      if (u === g) {
        goal = true;
        continue; // ゴールは通り抜けられない
      }
      for (const v of nb[u]!) {
        if (visited[v] || mark[v] === stamp) continue;
        mark[v] = stamp;
        queue[qt++] = v;
        if (flower[v]) {
          flowers++;
          let open = 0;
          for (const w of nb[v]!) if ((!visited[w] && w !== v) || w === head) open++;
          if (open < 2) return false;
        }
      }
    }
    return goal && flowers === rem;
  }

  // 返り値: [この節点から先で到達した最大の深さ, 解を含むか]
  let retH = 0;
  let retSol = false;
  function dfs(head: number, depth: number): void {
    res.nodes++;
    if (res.nodes > budget) {
      res.aborted = true;
      retH = depth;
      retSol = false;
      return;
    }
    if (head === g) {
      res.count++;
      if (res.sols.length < keep) res.sols.push(path.slice());
      retH = depth;
      retSol = true;
      return;
    }
    let maxH = depth;
    let hasSol = false;
    const wrongs: number[] = [];
    for (const v of nb[head]!) {
      if (visited[v]) continue;
      if (v === g && rem > 0) continue;
      visited[v] = 1;
      path.push(v);
      const isF = flower[v] === 1;
      if (isF) rem--;
      if (v === g || feasible(v)) {
        dfs(v, depth + 1);
        if (retSol) hasSol = true;
        else wrongs.push(retH - depth);
        if (retH > maxH) maxH = retH;
      } else {
        res.nodes++;
        wrongs.push(1);
      }
      if (isF) rem++;
      path.pop();
      visited[v] = 0;
      if (res.count >= limit || res.aborted) break;
    }
    if (hasSol) for (const w of wrongs) if (w > res.wrongDepth) res.wrongDepth = w;
    retH = maxH;
    retSol = hasSol;
  }

  visited[s] = 1;
  path.push(s);
  if (feasible(s)) dfs(s, 0);
  return res;
}

/** 方式 C: 枝刈りなしの総当たり（小さい盤の照合用）。 */
export function bruteCount(b: Board): number {
  const { n, stone, flower, s, g } = b;
  const visited = new Uint8Array(n * n);
  let count = 0;
  let got = 0;
  const rec = (u: number): void => {
    if (u === g) {
      if (got === b.nFlowers) count++;
      return;
    }
    for (const v of neighbors(n, u)) {
      if (stone[v] || visited[v]) continue;
      visited[v] = 1;
      if (flower[v]) got++;
      rec(v);
      if (flower[v]) got--;
      visited[v] = 0;
    }
  };
  visited[s] = 1;
  rec(s);
  return count;
}

/** 正解の道をでたらめになぞったときの成功率（厳密）。解が 1 つなら、毎歩「通れる隣」から等確率で選んで正解をたどる確率。 */
export function exactRate(b: Board, sol: number[]): { log10inv: number; rate: number } {
  const visited = new Set<number>();
  let logInv = 0;
  for (let k = 0; k < sol.length - 1; k++) {
    visited.add(sol[k]!);
    const free = neighbors(b.n, sol[k]!).filter((v) => !b.stone[v] && !visited.has(v)).length;
    logInv += Math.log10(free);
  }
  return { log10inv: logInv, rate: Math.pow(10, -logInv) };
}
