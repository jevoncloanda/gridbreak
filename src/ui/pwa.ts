interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function isIOSSafari(userAgent: string, platform: string, touchPoints: number): boolean {
  const ios = /iPhone|iPad|iPod/i.test(userAgent) || (platform === 'MacIntel' && touchPoints > 1);
  return ios && /Safari/i.test(userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|GSA|Chrome/i.test(userAgent);
}

const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
const DOWNLOAD = ICON + '<path d="M12 3v12m-4-4 4 4 4-4M4 15v5h16v-5"/></svg>';
const SHARE = ICON + '<path d="M12 15V3m-4 4 4-4 4 4M8 10H5v11h14V10h-3"/></svg>';
const PLUS = ICON + '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8m-4-4h8"/></svg>';

export class PwaInstall {
  readonly button = document.createElement('button');
  private readonly dialog = document.createElement('dialog');
  private readonly standalone = window.matchMedia('(display-mode: standalone)');
  private readonly fullscreen = window.matchMedia('(display-mode: fullscreen)');
  private readonly ios = isIOSSafari(navigator.userAgent, navigator.platform, navigator.maxTouchPoints);
  private deferred?: InstallPromptEvent;
  private installed = false;

  constructor() {
    this.button.type = 'button';
    this.button.className = 'install-app';
    this.button.dataset.focusKey = 'install';
    this.button.setAttribute('aria-label', 'Install App');
    this.button.innerHTML = DOWNLOAD + '<span>Install App</span>';
    this.button.addEventListener('click', () => { void this.triggerInstall(); });
    this.dialog.className = 'panel install-dialog';
    this.dialog.setAttribute('aria-labelledby', 'install-heading');
    this.dialog.innerHTML = `
      <h2 id="install-heading">Install GRIDBREAK</h2>
      <p>Tap <span>${SHARE} Share</span> → <span>${PLUS} Add to Home Screen</span>.</p>
      <form method="dialog"><button type="submit" autofocus>Done</button></form>`;
    this.dialog.addEventListener('close', () => {
      if (this.button.isConnected && !this.button.hidden) this.button.focus();
    });
    document.body.append(this.dialog);

    window.addEventListener('beforeinstallprompt', event => {
      event.preventDefault();
      this.deferred = event as InstallPromptEvent;
      this.sync();
    });
    window.addEventListener('appinstalled', () => {
      this.installed = true;
      this.deferred = undefined;
      this.sync();
    });
    this.standalone.addEventListener('change', this.sync);
    this.fullscreen.addEventListener('change', this.sync);
    this.sync();
  }

  get modalOpen(): boolean { return this.dialog.open; }

  async triggerInstall(): Promise<void> {
    if (this.button.hidden) return;
    if (this.ios) {
      if (!this.dialog.open) this.dialog.showModal();
    } else if (this.deferred && !this.button.disabled) {
      const prompt = this.deferred;
      this.button.disabled = true;
      try {
        await prompt.prompt();
        const choice = await prompt.userChoice;
        if (choice.outcome === 'accepted') this.installed = true;
      } catch { /* A dismissed or expired prompt must not interrupt the menu. */ }
      finally {
        if (this.deferred === prompt) this.deferred = undefined;
        this.button.disabled = false;
        this.sync();
      }
    }
  }

  private readonly sync = (): void => {
    const standalone = this.standalone.matches || (this.fullscreen.matches && !document.fullscreenElement)
      || (navigator as { standalone?: boolean }).standalone === true;
    this.button.hidden = this.installed || standalone || !(this.ios || this.deferred);
    if (this.button.hidden && this.dialog.open) this.dialog.close();
  };
}
