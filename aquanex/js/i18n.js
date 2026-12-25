// AQUANEX — localization. Strings live in i18n/<locale>.json, never in the views.

const I18n = (() => {
  const dicts = {};
  let current = 'ar';

  async function load(locale) {
    const target = locale === 'en' ? 'en' : 'ar';
    if (!dicts[target]) {
      const res = await fetch(`i18n/${target}.json`, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`i18n ${target} failed: ${res.status}`);
      dicts[target] = await res.json();
    }
    current = target;
    return dicts[target];
  }

  function get(path, fallback = '') {
    const parts = String(path).split('.');
    let node = dicts[current];
    for (const part of parts) {
      if (node == null) break;
      node = node[part];
    }
    return node === undefined || node === null ? fallback : node;
  }

  function t(path, vars) {
    let value = get(path, path);
    if (typeof value !== 'string') return value;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) value = value.replaceAll(`{${k}}`, String(v));
    }
    return value;
  }

  function dir() { return current === 'ar' ? 'rtl' : 'ltr'; }

  function apply(root = document) {
    document.documentElement.lang = current;
    document.documentElement.dir = dir();
    root.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      const value = get(key, '');
      if (typeof value === 'string' && value) {
        if (el.hasAttribute('data-i18n-html')) el.innerHTML = value;
        else el.textContent = value;
      }
    });
    root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      el.setAttribute('placeholder', get(el.getAttribute('data-i18n-placeholder'), ''));
    });
    root.querySelectorAll('[data-i18n-aria]').forEach((el) => {
      el.setAttribute('aria-label', get(el.getAttribute('data-i18n-aria'), ''));
    });
  }

  function locale() { return current; }

  return { load, t, get, apply, dir, locale };
})();
