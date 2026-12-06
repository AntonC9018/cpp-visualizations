// Non-compiling or unsupported decoy view: renders a localized notice and diagnostic when opened.
import type { DecoyTrace } from '../core/trace_format.ts';
import { strings } from './constants.ts';
import { Host } from './shell/host.ts';

export class Decoy {
  readonly host: HTMLElement;
  readonly trace: DecoyTrace;
  stale = false;
  private hostShell: Host;
  private root: HTMLDivElement;

  constructor(host: HTMLElement, trace: DecoyTrace) {
    this.host = host;
    this.trace = trace;
    this.hostShell = new Host(host, {
      className: 'cv-player cv-decoy not-content',
    });
    this.root = this.hostShell.root;
    this.root.dataset.reason = trace.reason ?? 'ill-formed';
    this.refresh();
  }

  pause(): void {}

  disconnect(): void {
    this.hostShell.disconnect();
    this.root.remove();
  }

  refresh(): void {
    this.hostShell.applyTheme();
    const s = strings();
    const message = document.createElement('p');
    message.className = 'cv-decoy-message';
    message.textContent = this.trace.reason === 'unsupported' ? s.decoyUnsupported : s.decoy;
    if (this.trace.diagnostic) {
      const diagnostic = document.createElement('pre');
      diagnostic.className = 'cv-decoy-diagnostic';
      diagnostic.textContent = this.trace.diagnostic;
      this.root.replaceChildren(message, diagnostic);
    } else {
      this.root.replaceChildren(message);
    }
  }
}
