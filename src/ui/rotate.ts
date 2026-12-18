const PORTRAIT_SESSION_KEY = 'gridbreak_portrait_ok';

const ROTATE_ICON = `<svg class="rotate-icon" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <rect x="14" y="10" width="22" height="38" rx="4" opacity="0.45"/>
  <line x1="22" y1="43" x2="28" y2="43" opacity="0.45"/>
  <rect x="20" y="30" width="36" height="22" rx="4" fill="var(--surface, #1e2226)"/>
  <line x1="51" y1="38" x2="51" y2="44"/>
  <path d="M43 13a14 14 0 0 1 11 11"/>
  <polyline points="49 21 54 24 56 18"/>
</svg>`;

/** Safely attempts fullscreen + landscape orientation lock on touch devices; fails silently everywhere else. */
export function requestLandscapeLock(): void {
  try {
    if (!matchMedia('(any-pointer: coarse)').matches) return;
  } catch {
    return;
  }
  const lockOrientation = () => {
    try {
      const orientation = screen.orientation as ScreenOrientation & { lock?: (mode: string) => Promise<void> };
      const result = orientation?.lock?.('landscape');
      if (result && typeof result.catch === 'function') result.catch(() => undefined);
    } catch {
      // Unsupported (e.g. iOS Safari or desktop browsers).
    }
  };
  try {
    const req = document.documentElement.requestFullscreen?.();
    if (req && typeof req.then === 'function') {
      req.then(lockOrientation, lockOrientation);
      return;
    }
  } catch {
    // Fullscreen blocked or unsupported.
  }
  lockOrientation();
}

function readPortraitAllowed(): boolean {
  try {
    return sessionStorage.getItem(PORTRAIT_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

function writePortraitAllowed(allowed: boolean): void {
  try {
    if (allowed) sessionStorage.setItem(PORTRAIT_SESSION_KEY, '1');
    else sessionStorage.removeItem(PORTRAIT_SESSION_KEY);
  } catch {
    // Ignore storage errors in private browsing.
  }
}

/**
 * Portrait rotate prompt for coarse-pointer mobile viewports.
 * Visibility is driven by CSS `@media (orientation: portrait) and (pointer: coarse)`
 * unless dismissed for the current session via "Play portrait anyway".
 */
export class RotateGuard {
  private readonly media = matchMedia('(orientation: portrait) and (pointer: coarse)');
  private allowed = readPortraitAllowed();
  readonly element: HTMLElement;

  constructor(private readonly onChange: (blocked: boolean) => void) {
    this.element = document.createElement('div');
    this.element.id = 'rotate-guard';
    this.element.className = 'rotate-guard';
    this.element.setAttribute('role', 'dialog');
    this.element.setAttribute('aria-modal', 'true');
    this.element.setAttribute('aria-label', 'Rotate to landscape');
    this.element.innerHTML = `
      <div class="rotate-card">
        ${ROTATE_ICON}
        <p class="rotate-title">Rotate to landscape for best play</p>
        <p class="rotate-sub">GRIDBREAK is tuned for wide thumb controls and full battlefield visibility.</p>
        <button type="button" class="rotate-dismiss">Play portrait anyway</button>
      </div>`;
    const dismiss = this.element.querySelector<HTMLButtonElement>('.rotate-dismiss')!;
    dismiss.addEventListener('click', () => {
      this.allowed = true;
      writePortraitAllowed(true);
      this.sync();
    });
    document.body.append(this.element);
    this.media.addEventListener('change', () => this.sync());
    this.sync();
  }

  get blocked(): boolean {
    return this.media.matches && !this.allowed;
  }

  private sync(): void {
    document.body.classList.toggle('portrait-allowed', this.allowed);
    this.onChange(this.blocked);
  }
}
