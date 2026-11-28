// 方式 B（方式 A とは独立）: ゴールから逆向きに、(通ったマスの集合, 頭) をキーにメモ化した DP。
// 集合はビット集合（BigInt）。隣への広がり・連結の判定もビット演算で行う。
import type { Board } from '../src/logic.ts';

export function countB(b: Board, maxStates = 3_000_000): { count: number; states: number; aborted: boolean } {
  const n = b.n;
  const W = BigInt(n + 1); // 右に 1 列の余白（桁あふれ用）
  const bit = (i: number): bigint => 1n << BigInt(Math.floor(i / n) * (n + 1) + (i % n));
  let ALL = 0n;
  let F = 0n;
  for (let i = 0; i < n * n; i++) {
    if (!b.stone[i]) ALL |= bit(i);
    if (b.flower[i]) F |= bit(i);
  }
  const S = bit(b.s);
  const G = bit(b.g);
  const grow = (x: bigint): bigint => ((x << 1n) | (x >> 1n) | (x << W) | (x >> W)) & ALL;

  // 逆向き: G から始めて S で終える。S は途中で入れない、花を取り切ってからだけ。
  const memo = new Map<string, number>();
  let states = 0;
  let aborted = false;

  const feasible = (V: bigint, head: bigint): boolean => {
    // 頭から、通っていないマス（V の外）を S を通り抜けずに広げる
    let reach = head;
    let front = head;
    for (;;) {
      const next = grow(front & ~S) & ~V & ~reach;
      if (!next) break;
      reach |= next;
      front = next;
    }
    return (reach & S) !== 0n && (F & ~V & ~reach) === 0n;
  };

  const rec = (V: bigint, head: bigint): number => {
    if (head === S) return (F & ~V) === 0n ? 1 : 0;
    const key = V.toString(36) + '|' + head.toString(36);
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    if (++states > maxStates) {
      aborted = true;
      return 0;
    }
    let total = 0;
    const around = grow(head) & ~V;
    for (let k = 0; k < n * n; k++) {
      const v = bit(k);
      if ((around & v) === 0n) continue;
      if (v === S && (F & ~V) !== 0n) continue;
      const V2 = V | v;
      if (v !== S && !feasible(V2, v)) continue;
      total += rec(V2, v);
      if (aborted) return 0;
    }
    memo.set(key, total);
    return total;
  };

  const V0 = G;
  const count = feasible(V0, G) ? rec(V0, G) : 0;
  return { count, states, aborted };
}
