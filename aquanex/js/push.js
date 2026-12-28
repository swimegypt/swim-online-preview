// AQUANEX — the phone side of notifications: the service worker, the permission,
// and the subscription the club's server keeps.
//
// The app is installed to the home screen, and a push arrives even when it is
// closed. On an iPhone this only works once the app has been added to the home
// screen (iOS 16.4 and later), which is why the install screen says so.

const Push = (() => {
  // the public half of the server's VAPID pair. Public by design: it identifies
  // this app to the browser's push service and cannot be used to send.
  const VAPID = 'BNIr3R2WI-a_46_D32VtlLIZ0WgPn_uDvrrEIRsAeGdEp445JU1ZsgST-ZqB6PBFdyAQKZ-QH7I2mlRduwDdj8M';
  const SCOPE = './';

  function keyBytes(base64) {
    const pad = '='.repeat((4 - (base64.length % 4)) % 4);
    const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
    return out;
  }

  const supported = () => typeof navigator !== 'undefined'
    && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  const isStandalone = () => (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
    || navigator.standalone === true;

  // iOS can only receive a push from an installed app, so the permission sheet is
  // not even offered there until it is on the home screen
  const canReceive = () => supported() && (!isIOS() || isStandalone());

  const permission = () => (supported() ? Notification.permission : 'unsupported');

  async function register() {
    if (!('serviceWorker' in navigator)) return null;
    try { return await navigator.serviceWorker.register('sw.js', { scope: SCOPE }); }
    catch (e) { return null; }
  }

  async function existing() {
    if (!('serviceWorker' in navigator)) return null;
    const reg = await navigator.serviceWorker.getRegistration(SCOPE).catch(() => null);
    if (!reg) return null;
    return reg.pushManager.getSubscription().catch(() => null);
  }

  async function enable(API) {
    const reg = await register();
    if (!reg) return { ok: false, reason: 'unsupported' };
    if (!canReceive()) return { ok: false, reason: 'install-first' };
    const ask = await Notification.requestPermission();
    if (ask !== 'granted') return { ok: false, reason: ask };
    await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes(VAPID),
      });
    }
    await API.registerPushSubscription(sub);
    try { localStorage.setItem('aquanex.pushAsked', '1'); } catch (e) { /* private mode */ }
    return { ok: true, subscription: sub };
  }

  async function disable(API) {
    const sub = await existing();
    if (sub) {
      await API.removePushSubscription(sub.endpoint).catch(() => null);
      await sub.unsubscribe().catch(() => null);
    }
    return { ok: true };
  }

  // on every open: if the phone still holds a subscription the server has never
  // seen (a reinstall, a rotated endpoint), register it again
  async function sync(API) {
    if (!canReceive() || Notification.permission !== 'granted') return false;
    const sub = await existing();
    if (!sub) return false;
    await API.registerPushSubscription(sub).catch(() => null);
    return true;
  }

  // the browser's own install prompt, held until the parent taps "ثبّت"
  let deferred = null;
  if (typeof window !== 'undefined') {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferred = e;
      document.dispatchEvent(new CustomEvent('aquanex-installable'));
    });
    window.addEventListener('appinstalled', () => {
      deferred = null;
      try { localStorage.setItem('aquanex.installSeen', '1'); } catch (e) { /* private mode */ }
    });
  }

  const canInstall = () => !!deferred;

  async function install() {
    if (!deferred) return { ok: false, reason: 'no-prompt' };
    deferred.prompt();
    const choice = await deferred.userChoice.catch(() => ({ outcome: 'dismissed' }));
    deferred = null;
    return { ok: choice.outcome === 'accepted', reason: choice.outcome };
  }

  return { supported, canReceive, permission, register, existing, enable, disable, sync,
    install, canInstall, isIOS, isStandalone, VAPID };
})();

if (typeof window !== 'undefined') window.Push = Push;
if (typeof module !== 'undefined' && module.exports) module.exports = Push;
