// Interactive step-by-step execution player composed from shell/host, stage, transport, clock, and hover.
import type { ExecutionTrace } from '../core/trace_format.ts';
import { type Palette, type PlayerStrings, strings } from './constants.ts';
import type { Geometry, LayoutConfig, TypeTarget } from './geometry.ts';
import { type PreparedModel, prepare, stepSeconds, stepWalkSeconds, workSpan } from './model.ts';
import { Clock } from './shell/clock.ts';
import { Host } from './shell/host.ts';
import { Hover } from './shell/hover.ts';
import { Stage, readHostLayoutConfig, stageMarkup } from './shell/stage.ts';
import { Transport, transportMarkup } from './shell/transport.ts';
import { type TraceView, viewOf } from './views/index.ts';

export { readHostLayoutConfig };

export class Player {
  host: HTMLElement;
  m: PreparedModel;
  S: PlayerStrings;
  view: TraceView;
  /** Memory's byte order, for a view that draws bytes. */
  littleEndian = true;
  stale = false;

  private hostShell: Host;
  private stage: Stage;
  private transport: Transport;
  private clock: Clock;
  private hover: Hover;

  constructor(host: HTMLElement, trace: ExecutionTrace, layoutConfig: LayoutConfig = {}) {
    this.host = host;
    this.m = prepare(trace);
    this.S = strings();
    this.view = viewOf(this.m);

    // 1. Append root to host before getComputedStyle(root) palette read.
    this.hostShell = new Host(host, {
      className: 'cv-player not-content',
      tabIndex: 0,
      role: 'group',
      ariaLabel: this.m.trace.title || this.S.stage,
    });

    // 2. Mount stage and .cv-controls before initial render() height-budget check.
    this.hostShell.root.innerHTML =
      stageMarkup(this.m, this.S) +
      transportMarkup(this.S, this.m.steps.length, this.view.byteOrder, this.littleEndian);

    this.stage = new Stage(
      this.host,
      this.hostShell.root,
      this.m,
      this.S,
      this.view,
      layoutConfig
    );

    this.stage.onScroll = () => {
      this.render(this.clock.animated);
      if (this.clock.animated) this.seek(this.clock.elapsed);
    };

    this.hover = new Hover(this.stage.svg, this.stage.typeBox, this.m, () => this.stage.shown ?? this.stage.g);

    this.transport = new Transport({
      root: this.hostShell.root,
      svg: this.stage.svg,
      S: this.S,
      stepCount: this.m.steps.length,
      byteOrder: this.view.byteOrder,
      littleEndian: this.littleEndian,
      handlers: {
        onAction: action => this.invokeAction(action),
        onSpeed: choice => this.speed(choice),
        onScrub: idx => {
          this.clock.pristine = false;
          this.settle(idx);
        },
        onByteOrder: le => this.byteOrder(le),
        onLine: line => this.line(line),
      },
    });

    this.clock = new Clock({
      stepCount: () => this.m.steps.length,
      stepDuration: idx =>
        this.view.stepSeconds ? this.view.stepSeconds(this.m, idx) : stepSeconds(this.m.steps, idx),
      onRender: (_idx, animate) => this.render(animate),
      onSeek: seconds => this.seek(seconds),
      onUpdate: () => this.update(),
      onSpeedChange: (instant, rate) => this.transport.syncSpeed(instant, rate),
    });

    // 3. Apply theme & read palette, then run initial settle(0) before async ResizeObserver fires.
    this.theme();
    this.settle(0);

    this.hostShell.observe({
      onResize: () => this.refresh(),
      shouldResize: width => this.stage.needsResize(width, this.transport.controls),
      listenWindowResize: true,
    });
  }

  get root(): HTMLDivElement {
    return this.hostShell.root;
  }

  get controls(): HTMLDivElement {
    return this.transport.controls;
  }

  get svg(): SVGSVGElement {
    return this.stage.svg;
  }

  get scene(): SVGGElement {
    return this.stage.scene;
  }

  get lines(): Element[] {
    return this.stage.lines;
  }

  get playButton(): HTMLButtonElement {
    return this.transport.playButton;
  }

  get scrub(): HTMLInputElement {
    return this.transport.scrub;
  }

  get count(): HTMLSpanElement {
    return this.transport.count;
  }

  get status(): HTMLDivElement {
    return this.transport.status;
  }

  get typeBox(): HTMLDivElement {
    return this.stage.typeBox;
  }

  get P(): Palette {
    return this.stage.P;
  }

  get g(): Geometry {
    return this.stage.g;
  }

  get stacked(): boolean | null {
    return this.stage.stacked;
  }

  get layoutConfig(): LayoutConfig {
    return this.stage.layoutConfig;
  }

  get shownType(): TypeTarget | null {
    return this.hover.shownType;
  }

  get index(): number {
    return this.clock.index;
  }

  get elapsed(): number {
    return this.clock.elapsed;
  }

  get duration(): number {
    return this.clock.duration;
  }

  get rate(): number {
    return this.clock.rate;
  }

  get instant(): boolean {
    return this.clock.instant;
  }

  get running(): boolean {
    return this.clock.running;
  }

  get animated(): boolean {
    return this.clock.animated;
  }

  get finished(): boolean {
    return this.clock.finished;
  }

  private invokeAction(action: string): void {
    switch (action) {
      case 'play':
        this.play();
        break;
      case 'back':
        this.back();
        break;
      case 'next':
        this.next();
        break;
      case 'replay':
        this.replay();
        break;
      case 'reset':
        this.reset();
        break;
      case 'end':
        this.end();
        break;
    }
  }

  /** Update layout parameters at runtime and re-render. */
  setLayout(config: LayoutConfig): void {
    this.stage.setLayout(config);
    this.refresh();
  }

  /** Draw memory in the given byte order. */
  byteOrder(littleEndian: boolean): void {
    if (littleEndian === this.littleEndian) return;
    this.littleEndian = littleEndian;
    this.transport.syncByteOrder(littleEndian);
    this.refresh();
  }

  theme(): void {
    this.hostShell.applyTheme();
    this.stage.readPalette();
  }

  refresh(): void {
    this.theme();
    this.hostShell.syncWidth();
    this.render(this.clock.animated);
    if (this.clock.animated) this.seek(this.clock.elapsed);
  }

  render(animate: boolean): void {
    this.clock.animated = animate;
    const { description } = this.stage.render({
      index: this.clock.index,
      animate,
      littleEndian: this.littleEndian,
      controls: this.transport.controls,
      onLayoutChange: () => this.hover.clear(),
    });
    this.hover.refresh();
    this.update(description);
  }

  seek(seconds: number): void {
    this.stage.seek(seconds);
  }

  update(description?: string): void {
    this.transport.update({
      running: this.clock.running,
      index: this.clock.index,
      last: this.m.steps.length - 1,
      description,
    });
  }

  settle(index: number): void {
    this.clock.settle(index);
  }

  start(index: number, autoplay = false): void {
    this.clock.start(index, autoplay);
  }

  /**
   * A speed menu choice: a playback rate, or `instant`. A step under way at Instant settles: a
   * running one holds there before the next, a paused one stays paused.
   */
  speed(choice: string): void {
    this.clock.speed(choice);
  }

  resume(): void {
    this.clock.resume();
  }

  stop(): void {
    this.clock.stop();
  }

  pause(): void {
    this.clock.pause();
  }

  disconnect(): void {
    this.hover.dispose();
    this.stage.dispose();
    this.pause();
    this.hostShell.disconnect();
  }

  play(): void {
    this.clock.play();
  }

  next(): void {
    this.clock.next();
  }

  back(): void {
    this.clock.back();
  }

  replay(): void {
    this.clock.replay();
  }

  reset(): void {
    this.clock.reset();
  }

  end(): void {
    this.clock.end();
  }

  line(line: number): void {
    const index = this.m.steps.findIndex(step => step.line === line);
    this.clock.jumpToStep(index);
  }

  inspect(index: number, seconds: number | null = null): void {
    this.clock.inspect(index, seconds);
  }

  /** The extra 1× time a multi-level storage walk adds to step `index`'s animation. */
  /** When step `index` shows its operation's work, such as bits meeting, in 1× seconds. */
  workSpan(index: number): { begin: number; end: number } | null {
    return workSpan(this.m.steps[index].op);
  }

  walkSeconds(index: number): number {
    return stepWalkSeconds(this.m.steps, index);
  }
}
