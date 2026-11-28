import { boardOf, getLevel, nextLevelId, solutionOf } from '../../levels.ts';
import { flowersLeft, hintFor, isStuck, validLine } from '../../logic.ts';
import { iconBack, iconGear, iconHelp, iconHint, iconReset, iconUndo } from '../icons.ts';
import { BoardView } from '../boardview.ts';
import { openHelpSheet, openSettingsSheet } from '../sheets.ts';
import { sfx } from '../sfx.ts';
import type { Deps } from '../types.ts';

const stars = (n: number): string => [0, 1, 2].map((i) => `<span class="star${i < n ? ' on' : ''}">★</span>`).join('');

export function renderGame(root: HTMLElement, levelId: string, deps: Deps): () => void {
  const def = getLevel(levelId);
  if (!def) {
    deps.go({ screen: 'home' });
    return () => {};
  }
  const level = def;
  const board = boardOf(level);
  const sol = solutionOf(level);
  const next = nextLevelId(level.id);
  let hints = 0;
  let disposed = false;
  let cleared = false;
  const undo: number[][] = [];
  let before: number[] | null = null;
  const timers = new Set<number>();
  const later = (fn: () => void, ms: number): void => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      if (!disposed) fn();
    }, ms);
    timers.add(id);
  };

  root.innerHTML = `
    <div class="app app-game game-screen">
      <header class="header">
        <div class="header-row">
          <div class="header-left"><button class="icon-btn back-btn" type="button" aria-label="もどる">${iconBack()}</button></div>
          <h1 class="title">${level.id}</h1>
          <div class="header-actions">
            <button class="icon-btn help-btn" type="button" aria-label="遊びかた">${iconHelp()}</button>
            <button class="icon-btn settings-btn" type="button" aria-label="設定">${iconGear()}</button>
          </div>
        </div>
        <div class="status-bar">
          <span class="stat"><span class="stat-label">のこりの はな</span><span class="stat-num left">${board.nFlowers}</span><span class="stat-label">/ ${board.nFlowers}</span></span>
          <span class="stat hints-stat" hidden><span class="stat-label">ヒント</span><span class="stat-num hints">0</span></span>
        </div>
      </header>
      <div class="board-wrap">
        <div class="board-host"></div>
        <div class="toast" hidden></div>
      </div>
      <footer class="footer">
        <button class="tool undo-btn" type="button" aria-label="ひとつもどす" disabled>${iconUndo()}</button>
        <button class="tool retry-btn" type="button" aria-label="やりなおし">${iconReset()}</button>
        <button class="tool hint-btn" type="button" aria-label="ヒント">${iconHint()}</button>
      </footer>
      <div class="overlay game-message" hidden>
        <div class="sheet message-card">
          <p class="message-title">できた!</p>
          <p class="message-stars"></p>
          <p class="message-sub"></p>
          <div class="message-buttons">
            <button class="sheet-btn next-btn" type="button">つぎへ</button>
            <button class="sheet-btn quiet again-btn" type="button">もういちど</button>
            <button class="sheet-btn quiet select-btn" type="button">ステージへ</button>
          </div>
        </div>
      </div>
    </div>`;
  const q = <T extends HTMLElement>(sel: string): T => root.querySelector<T>(sel)!;
  const view = new BoardView(q('.board-host'), board);
  const toastEl = q('.toast');
  const msg = q('.game-message');
  const undoBtn = q<HTMLButtonElement>('.undo-btn');
  if (!next) q('.next-btn').setAttribute('hidden', '');

  let toastTimer = 0;
  const toast = (text: string, ms = 2400): void => {
    window.clearTimeout(toastTimer);
    toastEl.textContent = text;
    toastEl.hidden = false;
    if (ms > 0) toastTimer = window.setTimeout(() => (toastEl.hidden = true), ms);
  };
  const hideToast = (): void => {
    window.clearTimeout(toastTimer);
    toastEl.hidden = true;
  };

  const refresh = (): void => {
    q('.left').textContent = String(flowersLeft(board, view.path));
    q('.hints').textContent = String(hints);
    q('.hints-stat').hidden = hints === 0;
    undoBtn.disabled = undo.length === 0 || cleared;
  };
  const persist = (): void => {
    if (!cleared) deps.store.setLine(level.id, view.path, hints);
  };

  // 続きから: 離したときの線を戻す
  const saved = deps.store.line(level.id);
  if (saved && validLine(board, saved.p) && !(saved.p[saved.p.length - 1] === board.g && flowersLeft(board, saved.p) === 0)) {
    view.setPath(saved.p, true);
    hints = Math.max(0, Math.floor(saved.h) || 0);
  } else if (saved) {
    deps.store.dropLine(level.id);
  }
  refresh();

  view.events.onChange = () => {
    refresh();
    hideToast();
  };
  view.events.onGestureStart = (b) => {
    before = b;
  };
  view.events.onGestureEnd = () => {
    const b = before;
    before = null;
    if (!b) return;
    const now = view.path;
    if (b.length !== now.length || b.some((v, i) => v !== now[i])) {
      undo.push(b);
      if (undo.length > 60) undo.shift();
    }
    refresh();
    persist();
    if (!cleared && isStuck(board, now)) toast('いきどまり。ひきかえして なぞりなおそう');
  };
  view.events.onBlocked = (why) => {
    sfx.blocked();
    if (why === 'goal') toast('まだ はなが のこっているよ');
  };
  view.events.onWin = () => {
    cleared = true;
    const s = deps.store.record(level.id, hints);
    const wait = view.celebrate();
    later(() => {
      q('.message-stars').innerHTML = stars(s);
      q('.message-sub').textContent = hints ? `ヒント ${hints} かい` : 'ヒントなし!';
      msg.hidden = false;
    }, wait);
    refresh();
  };

  const doUndo = (): void => {
    if (cleared || !undo.length) return;
    view.setPath(undo.pop()!);
    sfx.back();
    refresh();
    persist();
  };
  const doReset = (): void => {
    if (cleared || view.path.length === 0) return;
    undo.push(view.path.slice());
    view.setPath([]);
    sfx.back();
    refresh();
    persist();
  };
  const doHint = (): void => {
    if (cleared) return;
    const h = hintFor(sol, view.path, 3);
    hints++;
    const trimmed = h.keep < view.path.length;
    if (trimmed) view.setPath(view.path.slice(0, h.keep));
    view.showHint(h.cells);
    sfx.hint();
    refresh();
    persist();
    toast(trimmed ? 'まちがえた ところまで もどしたよ' : 'うすい しるしの とおりに なぞってみよう', 2200);
  };

  const onClick = (ev: Event): void => {
    const t = ev.target as HTMLElement;
    if (t.closest('.back-btn')) deps.go({ screen: 'select' });
    else if (t.closest('.help-btn')) openHelpSheet();
    else if (t.closest('.settings-btn')) openSettingsSheet();
    else if (t.closest('.undo-btn')) doUndo();
    else if (t.closest('.retry-btn')) doReset();
    else if (t.closest('.hint-btn')) doHint();
    else if (t.closest('.next-btn') && next) deps.go({ screen: 'play', levelId: next });
    else if (t.closest('.again-btn')) {
      deps.store.dropLine(level.id);
      deps.go({ screen: 'play', levelId: level.id });
    } else if (t.closest('.select-btn')) deps.go({ screen: 'select' });
  };
  root.addEventListener('click', onClick);

  return () => {
    disposed = true;
    timers.forEach((t) => window.clearTimeout(t));
    window.clearTimeout(toastTimer);
    root.removeEventListener('click', onClick);
    view.destroy();
  };
}
