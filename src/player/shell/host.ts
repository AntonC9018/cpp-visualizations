// Shared host wrapper for Player and Layout: root element, data-cv-theme, width-guarded
// ResizeObserver, optional window resize listener, and disconnect cleanup.
import { themeName } from '../constants.ts';

export interface HostOptions {
  className: string;
  tabIndex?: number;
  role?: string;
  ariaLabel?: string;
  onResize?: () => void;
  shouldResize?: (width: number) => boolean;
  listenWindowResize?: boolean;
}

export class Host {
  host: HTMLElement;
  root: HTMLDivElement;
  observer: ResizeObserver | null = null;
  private onWindowResize: (() => void) | null = null;
  private lastWidth = 0;

  constructor(host: HTMLElement, opts: HostOptions) {
    this.host = host;
    const root = document.createElement('div');
    root.className = opts.className;
    if (opts.tabIndex !== undefined) root.tabIndex = opts.tabIndex;
    if (opts.role !== undefined) root.setAttribute('role', opts.role);
    if (opts.ariaLabel !== undefined) root.setAttribute('aria-label', opts.ariaLabel);
    this.root = root;
    host.append(root);
  }

  applyTheme(): 'light' | 'dark' {
    const t = themeName();
    this.root.dataset.cvTheme = t;
    return t;
  }

  observe(opts: Pick<HostOptions, 'onResize' | 'shouldResize' | 'listenWindowResize'>): void {
    const onResize = opts.onResize;
    if (!onResize) return;
    this.lastWidth = this.root.clientWidth;

    const handleResize = (): void => {
      const width = this.root.clientWidth;
      if (width === 0) return;
      const widthChanged = width !== this.lastWidth;
      const extraChanged = opts.shouldResize ? opts.shouldResize(width) : false;
      if (widthChanged || extraChanged) {
        this.lastWidth = width;
        onResize();
      }
    };

    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(handleResize);
      this.observer.observe(this.root);
    }
    if (opts.listenWindowResize && typeof window !== 'undefined') {
      this.onWindowResize = () => {
        const width = this.root.clientWidth;
        if (width === 0) return;
        const widthChanged = width !== this.lastWidth;
        const extraChanged = opts.shouldResize ? opts.shouldResize(width) : false;
        if (widthChanged || extraChanged) {
          this.lastWidth = width;
          onResize();
        }
      };
      window.addEventListener('resize', this.onWindowResize);
    }
  }

  syncWidth(): void {
    this.lastWidth = this.root.clientWidth;
  }

  disconnect(): void {
    this.observer?.disconnect();
    this.observer = null;
    if (this.onWindowResize) {
      window.removeEventListener('resize', this.onWindowResize);
      this.onWindowResize = null;
    }
  }
}
