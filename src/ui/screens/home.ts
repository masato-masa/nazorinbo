import { iconGear } from '../icons.ts';
import { flowerInner } from '../boardview.ts';
import { openDevSheet, openSettingsSheet } from '../sheets.ts';
import type { Deps } from '../types.ts';

/** ホームの絵。4×4 の小さな盤を、線がくるりとなぞって花が咲く（コード製の SVG）。 */
const HERO_PATH = [
  [0, 0], [0, 1], [0, 2], [1, 2], [1, 1], [1, 0], [2, 0], [3, 0], [3, 1], [2, 1], [2, 2], [2, 3], [3, 3],
] as const;
const HERO_FLOWERS = [[0, 2], [1, 0], [3, 1], [2, 3]] as const;
const HERO_STONES = [[0, 3], [1, 3], [3, 2]] as const;

const heroSvg = (): string => {
  const c = (rc: readonly [number, number]): string => `${rc[1] * 100 + 50} ${rc[0] * 100 + 50}`;
  const d = HERO_PATH.map((p, i) => `${i ? 'L' : 'M'}${c(p)}`).join('');
  const cells = Array.from({ length: 16 }, (_, i) => {
    const r = Math.floor(i / 4);
    const col = i % 4;
    const stone = HERO_STONES.some((s) => s[0] === r && s[1] === col);
    return `<rect class="cell${stone ? ' stone-cell' : ''}" x="${col * 100 + 3}" y="${r * 100 + 3}" width="94" height="94" rx="17" />`;
  }).join('');
  const stones = HERO_STONES.map(
    (s) =>
      `<g class="stone" transform="translate(${s[1] * 100 + 50} ${s[0] * 100 + 52})"><path class="rock" d="M-31 -8 L-15 -30 L14 -29 L32 -7 L27 21 L-4 30 L-28 18 Z" /><path class="rock-hi" d="M-17 -16 L-6 -23 L8 -22" /></g>`,
  ).join('');
  const flowers = HERO_FLOWERS.map(
    (f, k) =>
      `<g class="flower bloom hero-flower" style="animation-delay:${0.9 + k * 0.55}s" transform="translate(${f[1] * 100 + 50} ${f[0] * 100 + 50})"><g class="fl-in" style="transform:scale(1)">${flowerInner()}</g></g>`,
  ).join('');
  return `<svg class="hero-svg" viewBox="-10 -10 420 420" aria-hidden="true">
    <rect class="plate" x="-10" y="-10" width="420" height="420" rx="26" />
    ${cells}
    <path class="vine hero-vine" pathLength="1" d="${d}" />
    <g class="start" transform="translate(50 50)"><circle r="25" class="start-ring" /><circle r="9" class="start-dot" /></g>
    <g class="goal won" transform="translate(350 350)"><circle r="33" class="goal-bg" /><path class="pole" d="M-11 30 L-11 -28" /><path class="flag" d="M-11 -28 L25 -16 L-11 -4 Z" /></g>
    ${flowers}${stones}
  </svg>`;
};

export function renderHome(root: HTMLElement, deps: Deps): () => void {
  const { store } = deps;
  const draw = (): void => {
    const total = store.total();
    root.innerHTML = `
      <div class="app app-home home-screen">
        <div class="home-top">
          <button class="icon-btn settings-btn" type="button" aria-label="設定">${iconGear()}</button>
        </div>
        <div class="home">
          <div class="home-hero" aria-hidden="true">${heroSvg()}</div>
          <h1 class="home-title">なぞりんぼ</h1>
          <div class="home-buttons">
            <button class="home-btn primary resume-btn" type="button">${total > 0 ? 'つづきから' : 'はじめる'}</button>
            <button class="home-btn select-btn" type="button">ステージをえらぶ</button>
          </div>
        </div>
        <button class="dev-pill" type="button">テスト用</button>
      </div>`;
  };
  draw();
  const onClick = (ev: Event): void => {
    const t = ev.target as HTMLElement;
    if (t.closest('.resume-btn')) deps.go({ screen: 'play', levelId: store.firstUncleared() });
    else if (t.closest('.select-btn')) deps.go({ screen: 'select' });
    else if (t.closest('.settings-btn')) openSettingsSheet();
    else if (t.closest('.dev-pill')) openDevSheet(store, draw);
  };
  root.addEventListener('click', onClick);
  return () => root.removeEventListener('click', onClick);
}
