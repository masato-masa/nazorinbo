// 全面の再検証（npm test）:
//   ・盤の形（40 面・ワールド 5 面ずつ・大きさが 4〜9・S と G が 1 つずつ・花の数）
//   ・記録した解がルールどおり（スタートから、隣どうし、石を踏まない、重ならない、花を全部通る、ゴールで終わる）
//   ・唯一解: 方式 A（前から DFS）と方式 B（ゴールから逆向きのメモ化 DP・ビット集合）が、どちらも「1」と数える
//   ・小さい盤のでたらめ 300 個で、A・B・素朴な総当たり C の 3 つが一致する（数え方そのものの照合）
//   ・シードから同じ面が再現できる（通し番号 + 試行番号 → 盤・解・指標）
//   ・難度の指標（探索ノード数・分岐の深さ・でたらめになぞったときの成功率）が再現し、面の順に単調（ワールド内は易しい順、ワールド間も）
//   ・でたらめなぞりの成功率: 厳密値が、シードつきの実測と合う（成功率の高い面）
//   ・ヒントだけで最後まで進める／まちがえたあとでもヒントで戻れる
//   ・なぞりの補間: 速く動かしても、通ったマスが 1 つも抜けない
import data from '../src/levels.json' with { type: 'json' };
import {
  adjacent,
  cellsAlong,
  flowersLeft,
  formatBoard,
  hintFor,
  isWin,
  neighbors,
  parseBoard,
  solToPath,
  stepKind,
  validLine,
  type Board,
} from '../src/logic.ts';
import { bruteCount, countA, exactRate } from './solver.ts';
import { countB } from './solver-b.ts';
import { candidate, canonical, minFlowers, mulberry32, PER_WORLD, scoreOf, WORLDS } from './gen-levels.ts';

let fails = 0;
const ok = (cond: boolean, msg: string): void => {
  if (!cond) {
    fails++;
    console.error(`× ${msg}`);
  }
};
const fmt = (x: number): string => (x >= 1e4 ? x.toExponential(1) : x.toFixed(0));

const all = data.flatMap((w, wi) => w.levels.map((l, k) => ({ ...l, wi, k, i: wi * PER_WORLD + k })));

// ---- 形 ----
ok(data.length === 8, `ワールドが 8 つでない: ${data.length}`);
ok(all.length === 40, `面が 40 でない: ${all.length}`);
data.forEach((w, wi) => {
  ok(w.levels.length === PER_WORLD, `W${wi + 1} の面数 ${w.levels.length}`);
  ok(w.n === WORLDS[wi]!.n, `W${wi + 1} の大きさ`);
});
ok(Math.min(...all.map((l) => l.n)) === 4 && Math.max(...all.map((l) => l.n)) === 9, '大きさが 4〜9 でない');
const canon = new Set(all.map((l) => canonical(l.rows)));
ok(canon.size === all.length, `盤が重複している（回転・反転を同じとみて ${canon.size}/${all.length}）`);

// ---- 面ごと ----
const rows: string[] = [];
let tA = 0;
let tB = 0;
const mc = mulberry32(20261129);
let mcChecked = 0;
for (const l of all) {
  const b = parseBoard(l.rows);
  ok(l.rows.length === l.n && l.rows.every((r) => r.length === l.n), `${l.id}: 正方形でない`);
  ok(l.rows.join('').split('S').length === 2 && l.rows.join('').split('G').length === 2, `${l.id}: S/G が 1 つずつでない`);
  ok(formatBoard(b).join('|') === l.rows.join('|'), `${l.id}: 盤の書式`);
  ok(b.nFlowers >= minFlowers(l.n), `${l.id}: 花が少ない ${b.nFlowers}`);

  // 記録した解
  const sp = solToPath(b, l.sol);
  ok(new Set(sp).size === sp.length, `${l.id}: 解が重なる`);
  ok(sp.every((c, k) => c >= 0 && c < l.n * l.n && !b.stone[c] && (k === 0 || adjacent(l.n, sp[k - 1]!, c))), `${l.id}: 解が盤の外・石・飛びを含む`);
  ok(sp[0] === b.s && sp[sp.length - 1] === b.g, `${l.id}: 解の端がスタート/ゴールでない`);
  ok(flowersLeft(b, sp) === 0 && validLine(b, sp) && isWin(b, sp), `${l.id}: 解が花を取り切っていない`);

  // 唯一解（二重確認）
  let t0 = performance.now();
  const ra = countA(b, Infinity, 3);
  tA += performance.now() - t0;
  t0 = performance.now();
  const rb = countB(b);
  tB += performance.now() - t0;
  ok(ra.count === 1, `${l.id}: 方式 A の解の数 ${ra.count}`);
  ok(!rb.aborted && rb.count === 1, `${l.id}: 方式 B の解の数 ${rb.count}${rb.aborted ? '（打ち切り）' : ''}`);
  ok(ra.sols[0]!.join() === sp.join(), `${l.id}: A の解が記録と違う`);

  // 再現
  const re = candidate(l.i, l.a);
  ok(!!re && re.rows.join('|') === l.rows.join('|') && re.sol === l.sol, `${l.id}: シードから再現できない`);
  ok(!!re && re.nodes === l.nodes && re.wrongDepth === l.wd, `${l.id}: 指標（ノード数・分岐の深さ）が再現しない`);
  const er = exactRate(b, sp);
  ok(Math.abs(er.log10inv - l.rateLog) < 0.002, `${l.id}: 成功率が再現しない ${er.log10inv} vs ${l.rateLog}`);
  ok(Math.abs(scoreOf(ra.nodes, ra.wrongDepth, er.log10inv) - l.score) < 0.01, `${l.id}: 難度が再現しない`);

  // でたらめなぞりの実測（成功率が 1/2000 以上の面だけ。ほかは厳密値のみ）
  let est = '';
  if (er.rate >= 1 / 2000) {
    const trials = 40000;
    let hit = 0;
    for (let t = 0; t < trials; t++) {
      const path = [b.s];
      for (;;) {
        const head = path[path.length - 1]!;
        if (head === b.g) break;
        const cand = neighbors(l.n, head).filter((c) => !b.stone[c] && !path.includes(c));
        if (!cand.length) break;
        path.push(cand[Math.floor(mc() * cand.length)]!);
      }
      if (isWin(b, path)) hit++;
    }
    const p = hit / trials;
    const sd = Math.sqrt((er.rate * (1 - er.rate)) / trials);
    ok(Math.abs(p - er.rate) <= 5 * sd + 1e-9, `${l.id}: 実測 ${p} と厳密値 ${er.rate} が合わない`);
    est = ` 実測 ${(p * 100).toFixed(2)}%`;
    mcChecked++;
  }

  // ヒントだけで最後まで
  {
    const path: number[] = [];
    let presses = 0;
    while (!isWin(b, path) && presses < 60) {
      const h = hintFor(sp, path, 3);
      ok(h.keep === path.length, `${l.id}: 正解の途中なのにヒントが縮める`);
      for (const c of h.cells) {
        const kind = stepKind(b, path, c);
        ok(kind === 'ok', `${l.id}: ヒントのマスに進めない(${kind})`);
        if (kind !== 'ok') break;
        path.push(c);
      }
      presses++;
    }
    ok(isWin(b, path), `${l.id}: ヒントだけでクリアできない`);
    ok(presses <= Math.ceil(sp.length / 3), `${l.id}: ヒントの回数 ${presses}`);
  }
  // まちがえたあと: 途中まで正解 + 寄り道 → ヒントが正解との分岐まで縮める
  {
    let tested = 0;
    for (let cut = 1; cut < sp.length - 1 && tested < 3; cut += Math.max(1, Math.floor(sp.length / 4))) {
      const base = sp.slice(0, cut + 1);
      const head = base[base.length - 1]!;
      const wrong = neighbors(l.n, head).find((c) => !b.stone[c] && !base.includes(c) && c !== sp[cut + 1] && c !== b.g);
      if (wrong === undefined) continue;
      const path = [...base, wrong];
      const h = hintFor(sp, path, 3);
      ok(h.keep === cut + 1 && h.cells[0] === sp[cut + 1], `${l.id}: 寄り道からの復帰 keep=${h.keep}`);
      tested++;
    }
  }

  rows.push(
    `${l.id} ${l.n}x${l.n} 花${String(b.nFlowers).padStart(2)} 石${String(b.stone.reduce((a, v) => a + v, 0)).padStart(2)} 道${String(sp.length).padStart(2)} ` +
      `ノード${String(ra.nodes).padStart(5)} 分岐の深さ${String(ra.wrongDepth).padStart(3)} ` +
      `成功率 1/${fmt(Math.pow(10, er.log10inv))} 難度${l.score.toFixed(1)} 解数 A=${ra.count} B=${rb.count}${est}`,
  );
}

// ---- 単調 ----
for (let i = 1; i < all.length; i++) ok(all[i]!.score >= all[i - 1]!.score, `${all[i]!.id}: 難度が前の面より下がる ${all[i - 1]!.score} → ${all[i]!.score}`);
const worldMean = data.map((w) => w.levels.reduce((a, l) => a + l.score, 0) / w.levels.length);
for (let w = 1; w < worldMean.length; w++) ok(worldMean[w]! > worldMean[w - 1]!, `W${w + 1} の平均難度が前のワールド以下`);
const worldMin = data.map((w) => Math.min(...w.levels.map((l) => l.score)));
const worldMax = data.map((w) => Math.max(...w.levels.map((l) => l.score)));
for (let w = 1; w < data.length; w++) ok(worldMin[w]! >= worldMax[w - 1]!, `W${w + 1} の最小が W${w} の最大より低い`);

// ---- 数え方そのものの照合（小さい盤） ----
{
  const rng = mulberry32(777);
  let multi = 0;
  let zero = 0;
  let one = 0;
  for (let t = 0; t < 300; t++) {
    const n = 4 + (t % 2);
    const g = Array.from({ length: n * n }, () => '.');
    const cells = Array.from({ length: n * n }, (_, i) => i).sort(() => rng() - 0.5);
    const [s, e] = [cells[0]!, cells[1]!];
    g[s] = 'S';
    g[e] = 'G';
    for (const c of cells.slice(2)) {
      const x = rng();
      if (x < 0.25) g[c] = '#';
      else if (x < 0.4) g[c] = 'o';
    }
    const b = parseBoard(Array.from({ length: n }, (_, r) => g.slice(r * n, r * n + n).join('')));
    const a = countA(b).count;
    const bb = countB(b);
    const c = bruteCount(b);
    ok(a === c && bb.count === c && !bb.aborted, `小さい盤 ${t}: A=${a} B=${bb.count} C=${c}`);
    if (c === 0) zero++;
    else if (c === 1) one++;
    else multi++;
  }
  console.log(`小さい盤 300 個: 解 0 個 ${zero} / 1 個 ${one} / 2 個以上 ${multi} で、A・B・C が全て一致`);
}

// ---- なぞりの補間 ----
{
  const n = 9;
  const center = (i: number): [number, number] => [(i % n) + 0.5, Math.floor(i / n) + 0.5];
  // 横・縦に速く動かす（途中を飛ばしたイベント）: 通ったマスが順に全部出る
  for (const [a, b] of [[0, 8], [8, 0], [0, 72], [80, 8], [40, 44], [44, 40]] as const) {
    const [x0, y0] = center(a);
    const [x1, y1] = center(b);
    const got = cellsAlong(n, x0, y0, x1, y1);
    const step = b > a ? (b - a) % n === 0 ? n : 1 : (a - b) % n === 0 ? -n : -1;
    const want: number[] = [];
    for (let c = a; c !== b + step; c += step) want.push(c);
    ok(got.join() === want.join(), `補間 ${a}→${b}: ${got.join()}`);
  }
  // 解の道を、でたらめな間引き（2〜3 マスぶんのイベント）でなぞっても、全マスが順に出る
  const rng = mulberry32(5);
  for (const l of all.filter((x) => x.n === 9)) {
    const sp = solToPath(parseBoard(l.rows), l.sol);
    const seq: number[] = [];
    let k = 0;
    while (k < sp.length - 1) {
      const jump = Math.min(sp.length - 1 - k, 1 + Math.floor(rng() * 3));
      // 各マスの中心を結ぶ折れ線を、1 本の線分として通せない曲がり角は 1 マスずつ通す
      for (let j = 1; j <= jump; j++) {
        const [xa, ya] = center(sp[k + j - 1]!);
        const [xb, yb] = center(sp[k + j]!);
        for (const c of cellsAlong(n, xa, ya, xb, yb)) if (seq[seq.length - 1] !== c) seq.push(c);
      }
      k += jump;
    }
    ok(seq.join() === sp.join(), `${l.id}: 補間で解の道が再現できない`);
  }
}

console.log(rows.join('\n'));
console.log(
  `\n${all.length} 面。難度 ${all[0]!.score.toFixed(1)} → ${all[all.length - 1]!.score.toFixed(1)}。` +
    `ワールド平均 ${worldMean.map((x) => x.toFixed(1)).join(' / ')}。` +
    `方式 A 合計 ${(tA / 1000).toFixed(1)}s、方式 B 合計 ${(tB / 1000).toFixed(1)}s。成功率の実測照合 ${mcChecked} 面。`,
);
if (fails) {
  console.error(`\n${fails} 件の失敗。`);
  process.exit(1);
}
console.log('すべて通りました。');
