// App shell (Nico): router start, nav state, offline banner, service worker, install UI, unread badge.
// index.html holds the static markup. Nothing here writes HTML from data (textContent only).
import { startRouter } from './router.js';
import { routes } from './routes.js';
import { initInstallPrompt } from './lib/install.js';

const $ = (sel, root = document) => root.querySelector(sel);

// ---- Offline banner ------------------------------------------------------------------------
const offlineBanner = $('#offline-banner');
function syncOffline() { offlineBanner.hidden = navigator.onLine; }
window.addEventListener('online', syncOffline);
window.addEventListener('offline', syncOffline);
syncOffline();

// ---- Service worker ------------------------------------------------------------------------
// The build id (from the generated config.js) goes in the script URL, so every deploy is a new
// worker with a new cache, and the old cache is deleted when it activates.
async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  let build = 'dev';
  try { build = (await import('/config.js')).BUILD_ID || 'dev'; } catch { /* no config.js in local dev */ }
  const safe = String(build).replace(/[^A-Za-z0-9._-]/g, '').slice(0, 64) || 'dev';
  const hadController = Boolean(navigator.serviceWorker.controller);
  const reg = await navigator.serviceWorker.register('/sw.js?b=' + encodeURIComponent(safe), { scope: '/' });

  const showUpdate = (worker) => {
    $('#update-banner').hidden = false;
    $('#update-reload').onclick = () => worker.postMessage({ type: 'SKIP_WAITING' });
  };
  if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const worker = reg.installing;
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed' && navigator.serviceWorker.controller) showUpdate(worker);
    });
  });
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;   // first install: nothing to reload
    reloading = true;
    location.reload();
  });
}
registerServiceWorker().catch((err) => console.error('service worker', err));

// ---- Setup notice: the build ran without Supabase settings (scripts/build.mjs setup mode) ----
import('/config.js').then((c) => {
  if (c.SUPABASE_URL && c.SUPABASE_PUBLISHABLE_KEY) return;
  const b = document.createElement('div');
  b.className = 'banner banner--warning';
  b.setAttribute('role', 'status');
  b.textContent = 'Circlo is not connected to its database yet. Browsing, sign-in and listings will work once SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are set in Netlify and the site is redeployed.';
  $('.shell-banners')?.prepend(b);
}).catch(() => { /* no config.js in local dev */ });

// ---- Router --------------------------------------------------------------------------------
const router = startRouter({ root: $('#main'), routes });

function syncNav({ path }) {
  for (const a of document.querySelectorAll('a[data-nav]')) {
    if (new URL(a.href).pathname === path) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  const section = '/' + (path.split('/')[1] || '');
  for (const a of document.querySelectorAll('a[data-tab]')) {
    const tab = a.dataset.tab;
    const active = tab === '/' ? path === '/' || path.startsWith('/listing/') : section === tab || (tab === '/sell' && section === '/my-listings');
    if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}
router.onRouteChange(syncNav);

// ---- Account state: header button, admin links, unread badge -------------------------------
const authButton = $('#auth-button');
let auth = null;
let profile = null;
let unreadTimer = null;

async function toast(message) {
  try { (await import('./ui/components.js')).showToast(message, { tone: 'success' }); } catch { /* components not available */ }
}

function renderAccount(session) {
  authButton.textContent = session ? 'Log out' : 'Sign in';
  const admin = Boolean(session && profile?.role === 'super_admin');
  for (const a of document.querySelectorAll('a[data-admin]')) a.hidden = !admin;
}

async function refreshUnread() {
  const badge = $('#unread-badge');
  if (!profile?.business_id || !navigator.onLine || document.hidden) return;
  try {
    const { unreadCount } = await import('./data/messages.js');
    const n = Number(await unreadCount()) || 0;
    badge.hidden = n === 0;
    badge.textContent = n > 99 ? '99+' : String(n);
    badge.setAttribute('aria-label', n + ' unread');
  } catch { /* offline or not signed in: keep the last badge */ }
}

async function applySession(session) {
  profile = null;
  if (session) { try { profile = await auth.getProfile(); } catch { /* offline: no admin links */ } }
  renderAccount(session);
  clearInterval(unreadTimer);
  $('#unread-badge').hidden = true;
  if (profile?.business_id) { refreshUnread(); unreadTimer = setInterval(refreshUnread, 30000); }
}

(async () => {
  try {
    auth = await import('./auth.js');
    await applySession(await auth.getSession());
    auth.onAuthChange((session) => { applySession(session); });
  } catch (err) {
    console.error('auth unavailable', err);   // offline without a saved session, or config missing
  }
})();
document.addEventListener('visibilitychange', refreshUnread);

authButton.addEventListener('click', async () => {
  try {
    if (!auth) auth = await import('./auth.js');
    if (await auth.getSession()) {
      const r = await auth.signOut();
      if (r?.ok !== false) { toast("You’re logged out on this device."); router.navigate('/', { replace: true }); }
    } else {
      const { openSignInSheet } = await import('./pages/sign-in-sheet.js');
      await openSignInSheet({ mode: 'login', next: location.pathname + location.search, reason: 'Sign in to Circlo' });
    }
  } catch (err) {
    console.error(err);
    toast(navigator.onLine ? 'Something went wrong. Try again.' : "You’re offline. Connect to sign in.");
  }
});

// The Account tab links to /account. For a signed-out user the router's gate opens the sign-in sheet.

// ---- Install UI ----------------------------------------------------------------------------
initInstallPrompt();
