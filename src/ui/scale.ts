// 花が咲くたびに上がる音階（純粋な計算。DOM にも AudioContext にも触らない）。
// 花の数に合わせて、1 輪ごとに 1 音ずつ上がり、最後の 1 輪が最高音になる。
//   花 11 以下: ペンタトニック（ド レ ミ ソ ラ）を C5 から 2 オクターブ
//   花 12〜15 : 長音階を C5 から 2 オクターブ（最高 2093Hz）
//   花 16〜22 : 長音階を C4 から 3 オクターブ（最高 2093Hz）
const PENTA = [0, 2, 4, 7, 9];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
export const BASE_HZ = 523.25; // ド（C5）
export const TOP_HZ = BASE_HZ * 4; // 最高音（C7）
export const MAX_NOTES = 22;

/** k = 何輪目か（0 から）、total = 盤の花の数。 */
export function bloomHz(k: number, total: number): number {
  const wide = total > 15;
  const scale = total <= 11 ? PENTA : MAJOR;
  const octaves = wide ? 3 : 2;
  const base = wide ? BASE_HZ / 2 : BASE_HZ;
  const top = octaves * scale.length;
  const last = Math.max(1, total - 1);
  const idx = Math.min(top, last <= top ? k : Math.round((k * top) / last));
  const semis = scale[idx % scale.length]! + 12 * Math.floor(idx / scale.length);
  return base * Math.pow(2, semis / 12);
}
