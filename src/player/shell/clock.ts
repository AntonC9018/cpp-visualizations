// Playback clock and transport state machine for the interactive player.
import { T } from '../constants.ts';

export interface ClockHooks {
  stepCount(): number;
  stepDuration(index: number): number;
  onRender(index: number, animate: boolean): void;
  onSeek(seconds: number): void;
  onUpdate(): void;
  onSpeedChange?(instant: boolean, rate: number): void;
}

export class Clock {
  index = 0;
  elapsed = 0;
  duration = 0;
  rate = 1;
  instant = false;
  running = false;
  continuous = false;
  pristine = true;
  animated = false;
  frame = 0;
  last = 0;
  private hooks: ClockHooks;

  constructor(hooks: ClockHooks) {
    this.hooks = hooks;
  }

  get finished(): boolean {
    return this.elapsed >= this.duration;
  }

  settle(index: number): void {
    this.stop();
    this.continuous = false;
    this.index = Math.max(0, Math.min(this.hooks.stepCount() - 1, index));
    this.elapsed = this.duration = 0;
    this.animated = false;
    this.hooks.onRender(this.index, false);
  }

  start(index: number, autoplay = false): void {
    this.stop();
    this.pristine = false;
    this.continuous = autoplay;
    this.index = index;
    this.elapsed = 0;
    // Instant, a step shows settled; playing, it holds there a moment before the next.
    this.duration = this.instant
      ? autoplay
        ? T.instantHold
        : 0
      : this.hooks.stepDuration(index);
    this.animated = !this.instant;
    this.hooks.onRender(this.index, this.animated);
    if (this.duration > 0 || autoplay) this.resume();
  }

  speed(choice: string): void {
    this.instant = choice === 'instant';
    if (!this.instant) this.rate = Number(choice);
    this.hooks.onSpeedChange?.(this.instant, this.rate);
    if (!this.instant || !this.animated) return;
    if (this.running) {
      this.start(this.index, this.continuous);
    } else if (!this.finished) {
      this.animated = false;
      this.hooks.onRender(this.index, false);
      this.elapsed = this.duration = 0;
    }
  }

  resume(): void {
    this.running = true;
    this.last = performance.now();
    this.hooks.onUpdate();
    if (!this.frame) this.frame = requestAnimationFrame(now => this.tick(now));
  }

  stop(): void {
    this.running = false;
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  pause(): void {
    this.stop();
    this.hooks.onUpdate();
  }

  tick(now: number): void {
    this.frame = 0;
    if (!this.running) return;
    // The rate speeds animations; a settled step's hold is wall-clock time.
    const rate = this.animated ? this.rate : 1;
    const dt = Math.max(0, now - this.last);
    this.elapsed = Math.min(this.duration, this.elapsed + (dt / 1000) * rate);
    this.last = now;
    if (this.animated) this.hooks.onSeek(this.elapsed);
    if (this.elapsed < this.duration) {
      this.frame = requestAnimationFrame(time => this.tick(time));
      return;
    }
    this.running = false;
    if (this.continuous && this.index < this.hooks.stepCount() - 1) {
      this.start(this.index + 1, true);
    } else {
      this.continuous = false;
      this.animated = false;
      this.hooks.onRender(this.index, false);
      this.elapsed = this.duration;
      this.hooks.onUpdate();
    }
  }

  play(): void {
    if (this.running) return this.pause();
    const last = this.hooks.stepCount() - 1;
    if (this.pristine || (this.index === last && this.finished)) {
      this.start(0, true);
    } else if (this.finished) {
      this.start(this.index + 1, true);
    } else {
      this.continuous = true;
      this.resume();
    }
  }

  next(): void {
    if (this.index < this.hooks.stepCount() - 1) this.start(this.index + 1);
  }

  back(): void {
    this.pristine = false;
    this.settle(this.index - 1);
  }

  replay(): void {
    this.start(this.index);
  }

  reset(): void {
    this.pristine = true;
    this.settle(0);
  }

  end(): void {
    this.pristine = false;
    this.settle(this.hooks.stepCount() - 1);
  }

  jumpToStep(index: number): void {
    if (index >= 0) {
      this.pristine = false;
      this.settle(index);
    }
  }

  inspect(index: number, seconds: number | null = null): void {
    if (seconds === null) return this.settle(index);
    this.start(index);
    this.stop();
    this.continuous = false;
    if (this.animated) this.hooks.onSeek(seconds);
    this.elapsed = seconds;
    this.hooks.onUpdate();
  }
}
