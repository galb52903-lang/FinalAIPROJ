// Install UI (Nico). Chromium: capture beforeinstallprompt and show our own "Install app" button.
// iPhone/iPad: no install prompt exists, so show a dismissible "Share, then Add to Home Screen" hint.
// beforeinstallprompt is non-standard (MDN), so it is an enhancement only. Sources: docs/03.
const DISMISS_KEY = 'circlo.install-hint-dismissed';

export function isIos(userAgent = '', maxTouchPoints = 0) {
  // iPadOS 13+ reports a Mac user agent but has touch points.
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

export function shouldShowIosHint({ ios, standalone, dismissed }) {
  return Boolean(ios && !standalone && !dismissed);
}

function storage() {
  try { return window.localStorage; } catch { return null; }
}

function isStandalone() {
  return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

export function initInstallPrompt({ button = document.getElementById('install-button'), slot = document.getElementById('install-slot') } = {}) {
  let deferred = null;

  if (button) {
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      deferred = event;
      if (!isStandalone()) button.hidden = false;
    });
    button.addEventListener('click', async () => {
      if (!deferred) return;
      const evt = deferred;
      deferred = null;
      button.hidden = true;
      try { await evt.prompt(); await evt.userChoice; } catch { /* the user closed it or the browser refused */ }
    });
    window.addEventListener('appinstalled', () => { deferred = null; button.hidden = true; });
  }

  const ls = storage();
  const show = shouldShowIosHint({
    ios: isIos(navigator.userAgent, navigator.maxTouchPoints),
    standalone: isStandalone(),
    dismissed: ls?.getItem(DISMISS_KEY) === '1',
  });
  if (!show || !slot) return { iosHint: false };

  const box = document.createElement('div');
  box.className = 'banner';
  box.setAttribute('role', 'region');
  box.setAttribute('aria-label', 'Install Circlo');
  const text = document.createElement('span');
  text.textContent = 'Install Circlo on your iPhone or iPad: tap Share, then Add to Home Screen.';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'btn btn--plain';
  close.textContent = 'Got it';
  close.addEventListener('click', () => {
    try { ls?.setItem(DISMISS_KEY, '1'); } catch { /* private mode */ }
    box.remove();
  });
  box.append(text, close);
  slot.append(box);
  return { iosHint: true };
}
