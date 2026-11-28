// 盤の絵と、なぞる操作。コード製の SVG（1 マス = 100 単位）。
// 線は「最後の 1 マスだけ」バネでのびる。花は通ると咲く（バネで少し弾む）。
import { cellsAlong, flowersLeft, isWin, rc, stepKind, type Board, type Step } from '../logic.ts';
import { sfx } from './sfx.ts';

const U = 100;
const PAD = 10;
const SVGNS = 'http://www.w3.org/2000/svg';

const el = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, cls = ''): SVGElementTagNameMap[K] => {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (cls) e.setAttribute('class', cls);
  return e;
};

/** 1 次元のバネ。target に向かって、少し行き過ぎてから落ち着く。 */
class Spring {
  x: number;
  v = 0;
  constructor(
    x: number,
    public target: number,
    private k = 320,
    private d = 15,
  ) {
    this.x = x;
  }
  step(dt: number): void {
    const a = -this.k * (this.x - this.target) - this.d * this.v;
    this.v += a * dt;
    this.x += this.v * dt;
  }
  get rest(): boolean {
    return Math.abs(this.x - this.target) < 0.002 && Math.abs(this.v) < 0.01;
  }
}

const petalPath = (): string => {
  let d = '';
  for (let i = 0; i < 5; i++) {
    const a = (i * 72 - 90) * (Math.PI / 180);
    const cx = Math.cos(a) * 19;
    const cy = Math.sin(a) * 19;
    d += `M${(cx - 15).toFixed(1)} ${cy.toFixed(1)}a15 15 0 1 0 30 0a15 15 0 1 0 -30 0Z`;
  }
  return d;
};
const PETALS = petalPath();
export const flowerInner = (): string =>
  `<path class="petals" d="${PETALS}" /><circle class="heart" r="12.5" />`;

export interface ViewEvents {
  onGestureStart?: (before: number[]) => void;
  onGestureEnd?: () => void;
  /** 線が変わった（のびた・縮んだ・つなぎ直し）。 */
  onChange?: (path: number[]) => void;
  onBlocked?: (why: Step, cell: number) => void;
  onWin?: () => void;
}

export class BoardView {
  readonly events: ViewEvents = {};
  path: number[] = [];
  private svg: SVGSVGElement;
  private cells: SVGRectElement[] = [];
  private vine: SVGPathElement;
  private tip: SVGPathElement;
  private head: SVGCircleElement;
  private flowerG = new Map<number, { g: SVGGElement; sp: Spring }>();
  private hintG: SVGGElement;
  private goalG: SVGGElement;
  private tipSp = new Spring(1, 1, 260, 13);
  private raf = 0;
  private last = 0;
  private dragging = false;
  private gestureOpen = false;
  private lastPt: [number, number] | null = null;
  private lastBlocked = -1;
  private locked = false;
  private won = false;
  private timers = new Set<number>();
  private destroyed = false;

  constructor(
    private host: HTMLElement,
    private board: Board,
  ) {
    const n = board.n;
    const size = n * U + PAD * 2;
    this.svg = el('svg', { viewBox: `${-PAD} ${-PAD} ${size} ${size}`, class: 'board-svg', preserveAspectRatio: 'xMidYMid meet' });
    this.svg.append(el('rect', { x: -PAD, y: -PAD, width: size, height: size, rx: 26 }, 'plate'));

    const cellLayer = el('g');
    const stoneLayer = el('g');
    for (let i = 0; i < n * n; i++) {
      const [r, c] = rc(n, i);
      const stone = !!board.stone[i];
      const rect = el('rect', { x: c * U + 3, y: r * U + 3, width: U - 6, height: U - 6, rx: 17 }, stone ? 'cell stone-cell' : 'cell');
      cellLayer.append(rect);
      this.cells.push(rect);
      if (stone) {
        const g = el('g', { transform: `translate(${c * U + 50} ${r * U + 52})` }, 'stone');
        const wob = ((r * 7 + c * 13) % 5) - 2;
        g.innerHTML =
          `<path class="rock" transform="rotate(${wob * 6})" d="M-31 -8 L-15 -30 L14 -29 L32 -7 L27 21 L-4 30 L-28 18 Z" />` +
          `<path class="rock-hi" transform="rotate(${wob * 6})" d="M-17 -16 L-6 -23 L8 -22" />`;
        stoneLayer.append(g);
      }
    }
    this.vine = el('path', {}, 'vine');
    this.tip = el('path', {}, 'vine');
    this.head = el('circle', { r: 21 }, 'head');
    const vineG = el('g');
    vineG.append(this.vine, this.tip);

    // スタート（芽の輪）とゴール（旗）
    const [sr, sc] = rc(n, board.s);
    const startG = el('g', { transform: `translate(${sc * U + 50} ${sr * U + 50})` }, 'start');
    startG.innerHTML = '<circle r="25" class="start-ring" /><circle r="9" class="start-dot" />';
    const [gr, gc] = rc(n, board.g);
    this.goalG = el('g', { transform: `translate(${gc * U + 50} ${gr * U + 50})` }, 'goal');
    this.goalG.innerHTML =
      '<circle r="33" class="goal-bg" /><path class="pole" d="M-11 30 L-11 -28" /><path class="flag" d="M-11 -28 L25 -16 L-11 -4 Z" />';

    const flowerLayer = el('g');
    for (let i = 0; i < n * n; i++) {
      if (!board.flower[i]) continue;
      const [r, c] = rc(n, i);
      const g = el('g', { transform: `translate(${c * U + 50} ${r * U + 50})` }, 'flower');
      const inner = el('g', {}, 'fl-in');
      inner.innerHTML = flowerInner();
      g.append(inner);
      flowerLayer.append(g);
      const sp = new Spring(0.7, 0.7);
      this.flowerG.set(i, { g, sp });
      this.paintFlower(i);
    }
    this.hintG = el('g', {}, 'hint-layer');
    this.svg.append(cellLayer, vineG, startG, this.goalG, flowerLayer, stoneLayer, this.head, this.hintG);
    this.host.append(this.svg);
    this.svg.addEventListener('pointerdown', this.onDown);
    this.svg.addEventListener('pointermove', this.onMove);
    this.svg.addEventListener('pointerup', this.onUp);
    this.svg.addEventListener('pointercancel', this.onUp);
    this.render();
  }

  // ---- 描画 ----
  private center(i: number): [number, number] {
    const [r, c] = rc(this.board.n, i);
    return [c * U + 50, r * U + 50];
  }

  private paintFlower(i: number): void {
    const f = this.flowerG.get(i)!;
    const on = this.path.includes(i);
    f.g.classList.toggle('bloom', on);
    f.sp.target = on ? 1 : 0.7;
    this.kick();
  }

  private render(): void {
    const p = this.path;
    const inPath = new Set(p);
    this.cells.forEach((c, i) => c.classList.toggle('on', inPath.has(i)));
    const pts = p.map((i) => this.center(i));
    let d = '';
    pts.slice(0, -1).forEach(([x, y], k) => (d += `${k ? 'L' : 'M'}${x} ${y}`));
    this.vine.setAttribute('d', d || 'M0 0');
    this.renderTip();
    this.head.classList.toggle('hidden', p.length === 0 || this.won);
    this.goalG.classList.toggle('won', this.won);
    this.svg.classList.toggle('won', this.won);
  }

  private renderTip(): void {
    const p = this.path;
    if (p.length === 0) return this.tip.setAttribute('d', 'M0 0');
    const [hx, hy] = this.center(p[p.length - 1]!);
    if (p.length === 1) {
      this.tip.setAttribute('d', `M${hx} ${hy}l0.01 0`);
      this.head.setAttribute('cx', String(hx));
      this.head.setAttribute('cy', String(hy));
      return;
    }
    const [px, py] = this.center(p[p.length - 2]!);
    const t = this.tipSp.x;
    const tx = px + (hx - px) * t;
    const ty = py + (hy - py) * t;
    this.tip.setAttribute('d', `M${px} ${py}L${tx.toFixed(2)} ${ty.toFixed(2)}`);
    this.head.setAttribute('cx', tx.toFixed(2));
    this.head.setAttribute('cy', ty.toFixed(2));
  }

  private kick(): void {
    if (this.raf || this.destroyed) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (now: number): void => {
    this.raf = 0;
    const dt = Math.min(0.033, (now - this.last) / 1000);
    this.last = now;
    let busy = false;
    for (let s = 0; s < 2; s++) {
      this.tipSp.step(dt / 2);
      for (const f of this.flowerG.values()) f.sp.step(dt / 2);
    }
    if (!this.tipSp.rest) busy = true;
    else this.tipSp.x = this.tipSp.target;
    this.renderTip();
    for (const f of this.flowerG.values()) {
      const inner = f.g.firstElementChild as SVGGElement;
      inner.setAttribute('transform', `scale(${f.sp.x.toFixed(3)})`);
      if (!f.sp.rest) busy = true;
      else f.sp.x = f.sp.target;
    }
    if (busy) this.raf = requestAnimationFrame(this.frame);
  };

  // ---- 外から ----
  lock(v: boolean): void {
    this.locked = v;
    if (v) this.endGesture();
  }

  /** 線を丸ごと置きかえる（復元・もどす・やりなおし・ヒントの縮め）。音は鳴らさない。 */
  setPath(path: number[], snap = false): void {
    this.path = path.slice();
    this.won = false;
    for (const [i, f] of this.flowerG) {
      this.paintFlower(i);
      if (snap) f.sp.x = f.sp.target;
    }
    this.tipSp.x = 1;
    this.tipSp.v = 0;
    this.clearHint();
    this.render();
    this.events.onChange?.(this.path);
  }

  showHint(cells: number[]): void {
    this.clearHint();
    const from = this.path.length ? [this.path[this.path.length - 1]!] : [];
    const seq = [...from, ...cells];
    if (!seq.length) return;
    const pts = seq.map((i) => this.center(i));
    if (pts.length > 1) this.hintG.append(el('path', { d: pts.map(([x, y], k) => `${k ? 'L' : 'M'}${x} ${y}`).join('') }, 'hint-line'));
    cells.forEach((i, k) => {
      const [x, y] = this.center(i);
      const c = el('circle', { cx: x, cy: y, r: 17 - k * 2 }, 'hint-dot');
      c.style.animationDelay = `${k * 140}ms`;
      this.hintG.append(c);
    });
  }
  clearHint(): void {
    this.hintG.replaceChildren();
  }

  /** クリア演出: 通った順に花がもういちど弾み、音階がのぼる。 */
  celebrate(): number {
    this.won = true;
    this.render();
    const order = this.path.filter((i) => this.board.flower[i]);
    order.forEach((i, k) => {
      this.later(() => {
        const f = this.flowerG.get(i)!;
        f.sp.v += 9;
        this.kick();
        const [x, y] = this.center(i);
        const ring = el('circle', { cx: x, cy: y, r: 22 }, 'spark');
        this.svg.append(ring);
        this.later(() => ring.remove(), 700);
        sfx.bloom(k);
      }, 120 + k * 95);
    });
    return 120 + order.length * 95 + 500;
  }

  private later(fn: () => void, ms: number): void {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      if (!this.destroyed) fn();
    }, ms);
    this.timers.add(id);
  }

  // ---- なぞる ----
  private toCells(ev: PointerEvent): [number, number] | null {
    const m = this.svg.getScreenCTM();
    if (!m) return null;
    const pt = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(m.inverse());
    return [pt.x / U, pt.y / U];
  }

  private beginGesture(): void {
    if (this.gestureOpen) return;
    this.gestureOpen = true;
    this.events.onGestureStart?.(this.path.slice());
  }
  private endGesture(): void {
    this.dragging = false;
    this.lastPt = null;
    this.lastBlocked = -1;
    if (!this.gestureOpen) return;
    this.gestureOpen = false;
    this.events.onGestureEnd?.();
  }

  private onDown = (ev: PointerEvent): void => {
    if (this.locked || this.destroyed) return;
    const pt = this.toCells(ev);
    if (!pt) return;
    const n = this.board.n;
    const cell = cellsAlong(n, pt[0], pt[1], pt[0], pt[1], 0)[0];
    if (cell === undefined) return;
    ev.preventDefault();
    this.clearHint();
    try {
      this.svg.setPointerCapture(ev.pointerId);
    } catch {
      /* 無視 */
    }
    if (this.path.length === 0) {
      if (cell !== this.board.s) return;
      this.beginGesture();
      this.extend(cell);
    } else {
      const idx = this.path.indexOf(cell);
      if (idx >= 0) {
        this.beginGesture();
        while (this.path.length - 1 > idx) this.retract();
      } else {
        this.beginGesture();
        this.handle(cell);
      }
    }
    this.dragging = true;
    this.lastPt = pt;
  };

  private onMove = (ev: PointerEvent): void => {
    if (!this.dragging || this.locked) return;
    const pt = this.toCells(ev);
    if (!pt || !this.lastPt) return;
    ev.preventDefault();
    const evs = typeof ev.getCoalescedEvents === 'function' ? ev.getCoalescedEvents() : [];
    const pts = evs.length ? evs.map((e) => this.toCells(e)).filter((q): q is [number, number] => !!q) : [pt];
    for (const q of pts) {
      for (const c of cellsAlong(this.board.n, this.lastPt[0], this.lastPt[1], q[0], q[1])) this.handle(c);
      this.lastPt = q;
      if (this.locked) break;
    }
  };

  private onUp = (ev: PointerEvent): void => {
    try {
      this.svg.releasePointerCapture(ev.pointerId);
    } catch {
      /* 無視 */
    }
    this.endGesture();
  };

  private handle(cell: number): void {
    const kind = stepKind(this.board, this.path, cell);
    if (kind === 'ok') this.extend(cell);
    else if (kind === 'retract') this.retract();
    else if (kind === 'stone' || kind === 'used' || kind === 'goal') {
      if (this.lastBlocked !== cell) {
        this.lastBlocked = cell;
        const target = kind === 'goal' ? this.goalG : this.cells[cell]!;
        target.classList.remove('nope');
        void target.getBoundingClientRect();
        target.classList.add('nope');
        this.later(() => target.classList.remove('nope'), 380);
        this.events.onBlocked?.(kind, cell);
      }
    }
  }

  private extend(cell: number): void {
    this.lastBlocked = -1;
    const got = this.board.nFlowers - flowersLeft(this.board, this.path);
    this.path.push(cell);
    this.tipSp.x = this.path.length > 1 ? 0 : 1;
    this.tipSp.v = 0;
    if (this.board.flower[cell]) {
      this.paintFlower(cell);
      sfx.bloom(got);
      const f = this.flowerG.get(cell)!;
      f.sp.v += 6;
    } else sfx.step();
    this.kick();
    this.render();
    this.events.onChange?.(this.path);
    if (isWin(this.board, this.path)) {
      this.locked = true;
      this.endGesture();
      this.events.onWin?.();
    }
  }

  private retract(): void {
    const cell = this.path.pop()!;
    this.lastBlocked = -1;
    this.tipSp.x = 1;
    if (this.board.flower[cell]) this.paintFlower(cell);
    sfx.back();
    this.render();
    this.events.onChange?.(this.path);
  }

  destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.timers.forEach((t) => window.clearTimeout(t));
    this.svg.remove();
  }
}
