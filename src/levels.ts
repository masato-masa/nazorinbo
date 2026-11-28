import data from './levels.json';
import { parseBoard, solToPath, type Board } from './logic.ts';

export interface LevelDef {
  id: string;
  n: number;
  rows: string[];
  sol: string;
}
export interface WorldDef {
  id: string;
  name: string;
  n: number;
  levels: LevelDef[];
}

export const WORLDS: WorldDef[] = data.map((w, i) => ({
  id: `W${i + 1}`,
  name: w.name,
  n: w.n,
  levels: w.levels as LevelDef[],
}));
export const ALL_LEVELS: LevelDef[] = WORLDS.flatMap((w) => w.levels);
export const getLevel = (id: string): LevelDef | undefined => ALL_LEVELS.find((l) => l.id === id);
export const nextLevelId = (id: string): string | null => {
  const i = ALL_LEVELS.findIndex((l) => l.id === id);
  return i >= 0 && i + 1 < ALL_LEVELS.length ? ALL_LEVELS[i + 1]!.id : null;
};
export const boardOf = (l: LevelDef): Board => parseBoard(l.rows);
export const solutionOf = (l: LevelDef): number[] => solToPath(boardOf(l), l.sol);
/** ★: ヒントなしで 3、1〜2 回で 2、3 回以上で 1 */
export const starsOf = (hints: number): 1 | 2 | 3 => (hints === 0 ? 3 : hints <= 2 ? 2 : 1);
