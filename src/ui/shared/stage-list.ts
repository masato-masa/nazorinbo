// ステージ選択（にゃんどくの LevelSheet と同じ UI 仕様。2026-12-05 ユーザー指定）。
// 「ステージを えらぶ」で**ポップアップ（シート）**が出る。ワールド区切り・格子・★は使わない。
// 解放済みの面だけを 1 列に並べる（大きい番号が上、1 が下）。開いたとき現在地が見える位置にする。
// 過去の面を遊べるのは「念のための機能」なので作り込まない。
// 出どころは C:\claude\shared-ui\stage-list.ts。直接編集しない（sync.mjs が配る）。
// 見た目は chrome.css の .overlay / .sheet / .sheet-list / .sheet-row と .stage-row。

export interface StageItem {
  /** ゲーム側の面 ID。行を押すと onPick に渡す。 */
  id: string;
  /** 行に出す番号。 */
  no: number | string;
  /** 遊べるか。false の面は出さない。 */
  open: boolean;
  cleared: boolean;
}

export interface StageSheetOptions {
  title?: string;
  items: StageItem[];
  /** 最初に見える位置にする面。無ければ最初の未クリア。 */
  currentId?: string;
  onPick: (id: string) => void;
  /** 面を選ばずに閉じたとき（外側タップ・とじる・Esc）。 */
  onClose?: () => void;
  /** 閉じる・選ぶときの音など。 */
  onTap?: () => void;
}

const PAW =
  '<svg class="stage-paw" viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="16.2" rx="5.6" ry="4.6"/><ellipse cx="5.2" cy="10.4" rx="2.3" ry="3"/><ellipse cx="9.6" cy="5.6" rx="2.3" ry="3"/><ellipse cx="14.4" cy="5.6" rx="2.3" ry="3"/><ellipse cx="18.8" cy="10.4" rx="2.3" ry="3"/></svg>';

/** ステージ選択のシートを開く。戻り値は「いますぐ片付ける」関数（onClose は呼ばない）。 */
export function openStageSheet(o: StageSheetOptions): () => void {
  const open = o.items.filter((i) => i.open);
  const current = o.currentId ?? open.find((i) => !i.cleared)?.id ?? open[open.length - 1]?.id;
  const rows = [...open]
    .reverse()
    .map(
      (i) =>
        `<button type="button" class="sheet-row stage-row" data-stage="${i.id}" data-current="${i.id === current}" data-cleared="${i.cleared}"><span class="stage-no">${i.no}</span>${i.cleared ? PAW : ''}</button>`,
    )
    .join('');
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.innerHTML = `<div class="sheet sheet-levels"><h2 class="sheet-title">${o.title ?? 'ステージ'}</h2><div class="sheet-list stage-list">${rows}</div><button class="sheet-btn sheet-close" type="button">とじる</button></div>`;
  document.body.appendChild(overlay);
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const card = overlay.firstElementChild as HTMLElement;
  if (!calm && overlay.animate) {
    overlay.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
    card.animate(
      [{ transform: 'translateY(18px) scale(0.92)' }, { transform: 'none' }],
      { duration: 320, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1.15)' },
    );
  }
  // 一覧の中だけを動かす（scrollIntoView はページ全体までずらすことがある）
  const list = overlay.querySelector<HTMLElement>('.stage-list');
  const cur = overlay.querySelector<HTMLElement>('[data-current="true"]');
  if (list && cur) list.scrollTop = cur.offsetTop - list.clientHeight / 2 + cur.offsetHeight / 2;

  let done = false;
  const finish = (fireClose: boolean, animateOut: boolean): void => {
    if (done) return;
    done = true;
    document.removeEventListener('keydown', onKey);
    // 閉じる途中で下のボタンを押させない
    overlay.style.pointerEvents = 'none';
    if (!animateOut || calm || !overlay.animate) overlay.remove();
    else overlay.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140 }).finished.then(() => overlay.remove());
    if (fireClose) o.onClose?.();
  };
  const onKey = (ev: KeyboardEvent): void => {
    if (ev.key === 'Escape') {
      o.onTap?.();
      finish(true, true);
    }
  };
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement;
    const row = t.closest<HTMLElement>('.stage-row');
    if (row) {
      o.onTap?.();
      finish(false, false);
      o.onPick(row.dataset.stage!);
    } else if (t === overlay || t.closest('.sheet-close')) {
      o.onTap?.();
      finish(true, true);
    }
  });
  return () => finish(false, false);
}
