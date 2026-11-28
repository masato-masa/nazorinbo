import { ALL_LEVELS, starsOf } from '../levels.ts';

// v2: NZ-2〜4 で面を作り直した（面 ID は同じでも盤が違う）ため、進捗と途中の線は v1 から引き継がない。
const KEY = 'nazorinbo:v2';
const KEY_LINE = 'nazorinbo:line:v2';
type Rec = { stars: 1 | 2 | 3 };
export interface Saved {
  p: number[];
  h: number;
}

/** 保存できない環境（プライベートモードなど）でも落ちないように、メモリへ逃がす。 */
const mem = new Map<string, string>();
const kv = {
  get(k: string): string | null {
    try {
      return window.localStorage.getItem(k);
    } catch {
      return mem.get(k) ?? null;
    }
  },
  set(k: string, v: string): void {
    try {
      window.localStorage.setItem(k, v);
    } catch {
      mem.set(k, v);
    }
  },
  del(k: string): void {
    try {
      window.localStorage.removeItem(k);
    } catch {
      mem.delete(k);
    }
  },
};

const readObj = <T>(key: string): Record<string, T> => {
  try {
    const raw = kv.get(key);
    const p = raw ? (JSON.parse(raw) as Record<string, T>) : {};
    return p && typeof p === 'object' ? p : {};
  } catch {
    return {};
  }
};

export class Progress {
  private data: Record<string, Rec> = readObj<Rec>(KEY);
  private lines: Record<string, Saved> = readObj<Saved>(KEY_LINE);

  private save(): void {
    kv.set(KEY, JSON.stringify(this.data));
  }
  isCleared(id: string): boolean {
    return !!this.data[id];
  }
  stars(id: string): number {
    return this.data[id]?.stars ?? 0;
  }
  isUnlocked(id: string): boolean {
    const i = ALL_LEVELS.findIndex((l) => l.id === id);
    if (i < 0) return false;
    return i === 0 || this.isCleared(ALL_LEVELS[i - 1]!.id);
  }
  /** クリアを記録する。★ は多いほうを残す。 */
  record(id: string, hints: number): number {
    const s = starsOf(hints);
    this.data[id] = { stars: Math.max(s, this.data[id]?.stars ?? 0) as 1 | 2 | 3 };
    this.save();
    this.dropLine(id);
    return s;
  }
  total(): number {
    return ALL_LEVELS.reduce((n, l) => n + (this.isCleared(l.id) ? 1 : 0), 0);
  }
  starTotal(): number {
    return ALL_LEVELS.reduce((n, l) => n + this.stars(l.id), 0);
  }
  firstUncleared(): string {
    return (ALL_LEVELS.find((l) => !this.isCleared(l.id)) ?? ALL_LEVELS[ALL_LEVELS.length - 1]!).id;
  }
  unlockAll(): void {
    for (const l of ALL_LEVELS) if (!this.isCleared(l.id)) this.data[l.id] = { stars: 1 };
    this.save();
  }
  clear(): void {
    this.data = {};
    this.lines = {};
    kv.del(KEY);
    kv.del(KEY_LINE);
  }

  /** なぞりかけの線（離しても残る。続きから再開できる）。 */
  line(id: string): Saved | null {
    const s = this.lines[id];
    return s && Array.isArray(s.p) && s.p.length ? s : null;
  }
  setLine(id: string, path: number[], hints: number): void {
    if (path.length <= 1 && hints === 0) return this.dropLine(id);
    this.lines[id] = { p: path, h: hints };
    kv.set(KEY_LINE, JSON.stringify(this.lines));
  }
  dropLine(id: string): void {
    if (!(id in this.lines)) return;
    delete this.lines[id];
    kv.set(KEY_LINE, JSON.stringify(this.lines));
  }
}

export const settings = {
  sfx(): boolean {
    return kv.get('nazorinbo:sfx') !== '0';
  },
  setSfx(v: boolean): void {
    kv.set('nazorinbo:sfx', v ? '1' : '0');
  },
};
