import { ALL_LEVELS } from '../../levels.ts';
import { sfx } from '../sfx.ts';
import { openStageSheet } from '../shared/stage-list.ts';
import type { Deps } from '../types.ts';
import { renderHome } from './home.ts';

/** ステージ選択はにゃんどくと同じポップアップ（shared-ui/stage-list.ts）。ホームの上に重ねて開く。 */
export function renderSelect(root: HTMLElement, deps: Deps): () => void {
  const { store } = deps;
  const cleanupHome = renderHome(root, deps);
  const closeSheet = openStageSheet({
    items: ALL_LEVELS.map((l, i) => ({ id: l.id, no: i + 1, open: store.isUnlocked(l.id), cleared: store.isCleared(l.id) })),
    onPick: (id) => deps.go({ screen: 'play', levelId: id }),
    onClose: () => deps.go({ screen: 'home' }),
    onTap: () => sfx.back(),
  });
  return () => {
    closeSheet();
    cleanupHome();
  };
}
