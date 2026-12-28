(() => {
  'use strict';

  const key = 'js-libs.theme';
  const root = document.documentElement;
  const button = document.getElementById('btnTheme');
  const tr = (ru, en) => (window.App?.lang === 'en' ? en : ru);

  function apply(dark) {
    if (dark) root.dataset.theme = 'dark';
    else root.removeAttribute('data-theme');
    if (button) {
      button.textContent = dark ? '☀️' : '🌙';
      button.title = dark ? tr('Включить светлую тему', 'Switch to light theme') : tr('Включить тёмную тему', 'Switch to dark theme');
      button.setAttribute('aria-label', button.title);
    }
  }
  // Перерисовка подписи при смене языка интерфейса.
  if (window.App) window.App.themeRelabel = () => apply(root.dataset.theme === 'dark');

  let saved = null;
  try {
    saved = localStorage.getItem(key);
  } catch {
    // Для file:// браузер может запретить даже чтение хранилища.
  }
  apply(saved === 'dark');

  if (!button) return;
  button.addEventListener('click', () => {
    const dark = root.dataset.theme !== 'dark';
    apply(dark);
    try {
      localStorage.setItem(key, dark ? 'dark' : 'light');
    } catch {
      // Без хранилища выбор действует до перезагрузки страницы.
    }
  });
})();
