import { normalizeSeedCode } from '../engine/seed';

/** The `?seed=` code in a query string, normalized, or null when absent or invalid. */
export function readSeedParam(search: string): string | null {
  return normalizeSeedCode(new URLSearchParams(search).get('seed'));
}

/** A shareable link to this page for `code`, without test flags or a hash. */
export function seedLink(code: string, href = location.href): string {
  const url = new URL(href);
  for (const key of [...url.searchParams.keys()]) if (key.startsWith('test')) url.searchParams.delete(key);
  url.searchParams.set('seed', code);
  url.hash = '';
  return url.toString();
}

/** Sets or removes `?seed=` in the address bar without a reload; other parameters stay. */
export function replaceSeedParam(code: string | null): void {
  try {
    const url = new URL(location.href);
    if (code) url.searchParams.set('seed', code);
    else url.searchParams.delete('seed');
    history.replaceState(history.state, '', url);
  } catch { /* Some embedded contexts deny history writes. */ }
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      // A pending permission prompt can leave the promise unsettled; give up after a moment.
      const wrote = await Promise.race([
        navigator.clipboard.writeText(text).then(() => true),
        new Promise<boolean>(resolve => window.setTimeout(() => resolve(false), 1500)),
      ]);
      if (wrote) return true;
    }
  } catch { /* Permission denied or insecure context: try the legacy path. */ }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
  document.body.append(area);
  area.select();
  let copied = false;
  try { copied = document.execCommand('copy'); } catch { copied = false; }
  area.remove();
  return copied;
}

/**
 * A button that copies the seed link and says "Copied!" for a moment. When no clipboard is
 * available it shows the link in a selected read-only field so the player can copy it by hand.
 */
export function copySeedButton(label: string, link: () => string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'copy-seed';
  button.textContent = label;
  button.dataset.focusKey = 'copy-seed';
  let timer = 0;
  button.addEventListener('click', async () => {
    const url = link();
    const copied = await copyText(url);
    window.clearTimeout(timer);
    button.textContent = copied ? 'Copied!' : 'Copy unavailable';
    button.setAttribute('aria-live', 'polite');
    button.dataset.copied = copied ? 'yes' : 'no';
    if (!copied && !button.nextElementSibling?.classList.contains('seed-link')) {
      const field = document.createElement('input');
      field.className = 'seed-link';
      field.readOnly = true;
      field.value = url;
      field.setAttribute('aria-label', 'Seed link');
      button.after(field);
      field.select();
    }
    timer = window.setTimeout(() => { button.textContent = label; }, 1600);
  });
  return button;
}
