// Preferences shared by the quick panel and the Settings window (same local origin, same storage). A change in one
// window is announced to the others through the "pulse:prefs" app event.
export const store = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(`pulse.${key}`) ?? 'null') ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(`pulse.${key}`, JSON.stringify(value)); } catch { /* the choice lasts this session */ } },
};

/** Appearance: follow the system (default), or always light / always dark. */
export function applyTheme(doc = document) {
  const theme = store.get('theme', 'system');
  if (theme === 'light' || theme === 'dark') doc.documentElement.dataset.theme = theme;
  else delete doc.documentElement.dataset.theme;
}

/** The title bar belongs to the window, not to the page: the page tells the shell on which ground it stands, now and whenever that changes. */
export function followGround(invoke) {
  const root = document.documentElement, system = matchMedia('(prefers-color-scheme: dark)');
  let told = null;
  const tell = () => {
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : system.matches;
    if (dark !== told) { told = dark; void invoke('window_ground', { dark })?.catch?.(() => {}); }
  };
  new MutationObserver(tell).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  system.addEventListener('change', tell);
  tell();
}
