// Non-compiling decoy view: renders a localized notice and compiler diagnostic when opened.
import type { DecoyTrace } from '../core/trace_format.ts';
import { strings } from './constants.ts';

export class Decoy {
  readonly host: HTMLElement;
  readonly trace: DecoyTrace;
  stale = false;
  private root: HTMLDivElement;

  constructor(host: HTMLElement, trace: DecoyTrace) {
    this.host = host;
    this.trace = trace;
    this.root = document.createElement('div');
    this.root.className = 'cv-decoy';
    this.host.append(this.root);
    this.refresh();
  }

  pause(): void {}

  disconnect(): void {
    this.root.remove();
  }

  refresh(): void {
    const message = document.createElement('p');
    message.className = 'cv-decoy-message';
    message.textContent = strings().decoy;
    const diagnostic = document.createElement('pre');
    diagnostic.className = 'cv-decoy-diagnostic';
    diagnostic.textContent = this.trace.diagnostic;
    this.root.replaceChildren(message, diagnostic);
  }
}
