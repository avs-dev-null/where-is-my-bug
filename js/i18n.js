window.App = window.App || {};

(function (ns) {
  'use strict';
  // Язык интерфейса и каталога примеров. Русские строки остаются в коде как есть,
  // английские передаются парой: App.tr('Русский', 'English').
  const KEY = 'pict_planner_language_v1';
  const SUPPORTED = ['ru', 'en'];

  // ── Язык по умолчанию ────────────────────────────────────────────────
  // Меняйте эти две строки, чтобы изменить поведение при первом запуске.
  // Сохранённый пользователем выбор в localStorage всегда важнее.
  const DEFAULT_LANGUAGE = 'en';      // 'en' или 'ru'
  const DETECT_FROM_SYSTEM = false;   // true — угадывать по локали браузера
  // ────────────────────────────────────────────────────────────────────

  function detect() {
    // Ближе к системной локали; если не угадали — русский.
    try {
      const tags = [navigator.language, ...(navigator.languages || [])].filter(Boolean);
      for (const tag of tags) {
        const code = String(tag).toLowerCase();
        if (code.startsWith('ru')) return 'ru';
        if (code.startsWith('en')) return 'en';
      }
    } catch (e) { /* нет navigator — среда тестов */ }
    return 'ru';
  }

  function stored() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }

  const saved = stored();
  ns.lang = SUPPORTED.includes(saved) ? saved
    : DETECT_FROM_SYSTEM ? detect()
    : DEFAULT_LANGUAGE;
  ns.tr = (ru, en) => (ns.lang === 'en' && en != null ? en : ru);

  // Единый формат чисел в интерфейсе: разделитель разрядов — пробел,
  // разделитель дробной части — точка. Машинные форматы (данные, CSV) не трогаем.
  ns.num = function (value, digits = 3) {
    const n = Number(value);
    if (!Number.isFinite(n)) return value == null ? '' : String(value);
    const fixed = n.toFixed(Math.max(0, Math.min(20, digits)));
    const [int, frac = ''] = fixed.split('.');
    const sign = int.startsWith('-') ? '-' : '';
    const whole = (sign ? int.slice(1) : int).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    const tail = frac.replace(/0+$/, '');
    return sign + whole + (tail ? '.' + tail : '');
  };

  // Подменяем только листовые тексты и атрибуты, помеченные в разметке.
  // data-en хранит английский вариант, исходный русский запоминается один раз.
  // Русские варианты атрибутов храним в своих data-ru-*, чтобы не путать
  // с английскими data-en-* из разметки.
  const ATTRS = [
    ['title', 'data-en-title', 'ruTitle'],
    ['placeholder', 'data-en-placeholder', 'ruPlaceholder'],
    ['aria-label', 'data-en-aria', 'ruAria']
  ];
  function shell(root) {
    root = root || document;
    root.querySelectorAll('[data-en]').forEach(el => {
      if (el.dataset.ru === undefined) el.dataset.ru = el.textContent;
      el.textContent = ns.tr(el.dataset.ru, el.dataset.en);
    });
    for (const [attr, enAttr, key] of ATTRS) {
      root.querySelectorAll(`[${enAttr}]`).forEach(el => {
        if (el.dataset[key] === undefined) el.dataset[key] = el.getAttribute(attr) || '';
        el.setAttribute(attr, ns.tr(el.dataset[key], el.getAttribute(enAttr)));
      });
    }
  }

  ns.applyLanguage = function (root) {
    try { document.documentElement.lang = ns.lang; } catch (e) {}
    shell(root);
  };

  ns.onLanguageChange = null;

  ns.setLanguage = function (lang) {
    if (!SUPPORTED.includes(lang)) return;
    if (lang === ns.lang) return;
    // Завершаем правку текущего поля, чтобы изменения сохранились под старым ID.
    try { document.activeElement?.blur?.(); } catch (e) {}
    ns.lang = lang;
    try { localStorage.setItem(KEY, lang); } catch (e) {}
    ns.applyLanguage();
    ns.onLanguageChange?.();
  };

  // Каталоги примеров по языкам. Пока английского нет — используется русский.
  ns.EXAMPLE_CATALOGS = { ru: null, en: null };
  ns.getExampleCatalog = function (lang = ns.lang) {
    const catalog = ns.EXAMPLE_CATALOGS[lang] || ns.EXAMPLE_CATALOGS.ru;
    return catalog || { groups: ns.exampleGroups || [], examples: ns.BUILTIN_EXAMPLES || {} };
  };
})(window.App);
