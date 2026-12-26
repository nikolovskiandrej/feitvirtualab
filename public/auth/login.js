// Virtual Lab — sign-in page. Posts the form as JSON to /api/auth/login and, once signed in, opens the address that
// sent the visitor here. Without JavaScript the form posts normally and the server answers with a redirect.
(() => {
  'use strict';
  const T = {
    mk: {
      title: 'Најава — Virtual Lab',
      sub: 'Најавете се за да продолжите во лабораторијата.',
      user: 'Корисничко име',
      pass: 'Лозинка',
      caps: 'Caps Lock е вклучен.',
      signin: 'Најави се',
      busy: 'Се најавувате…',
      private: 'Приватен пристап · ФЕИТ Скопје',
      show: 'Прикажи ја лозинката',
      hide: 'Скриј ја лозинката',
      needUser: 'Внесете корисничко име.',
      needPass: 'Внесете лозинка.',
      invalid: 'Корисничкото име или лозинката не се точни.',
      rate: (s) => `Премногу неуспешни обиди. Обидете се повторно за ${Math.max(1, Math.ceil(s / 60))} мин.`,
      config: 'Најавувањето не е поставено на серверот. Контактирајте го администраторот.',
      network: 'Серверот не одговара. Проверете ја врската и обидете се повторно.',
      out: 'Се одјавивте.',
      expired: 'Сесијата истече. Најавете се повторно.',
      settings: 'Поставки',
      language: 'Јазик',
      close: 'Затвори',
    },
    en: {
      title: 'Sign in — Virtual Lab',
      sub: 'Sign in to continue to the lab.',
      user: 'Username',
      pass: 'Password',
      caps: 'Caps Lock is on.',
      signin: 'Sign in',
      busy: 'Signing in…',
      private: 'Private access · FEIT Skopje',
      show: 'Show password',
      hide: 'Hide password',
      needUser: 'Enter your username.',
      needPass: 'Enter your password.',
      invalid: 'The username or password is incorrect.',
      rate: (s) => `Too many failed attempts. Try again in ${Math.max(1, Math.ceil(s / 60))} min.`,
      config: 'Sign-in is not configured on the server. Contact the administrator.',
      network: 'The server does not respond. Check the connection and try again.',
      out: 'You have signed out.',
      expired: 'The session has ended. Please sign in again.',
      settings: 'Settings',
      language: 'Language',
      close: 'Close',
    },
  };
  const LANG_KEY = 'vl.login-locale';
  const $ = (id) => document.getElementById(id);
  const form = $('form');
  const user = $('username');
  const pass = $('password');
  const toggle = $('toggle');
  const submit = $('submit');
  const error = $('error');
  const note = $('note');
  const caps = $('caps');
  const settings = $('settings');
  const params = new URLSearchParams(location.search);

  let locale = 'mk';
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === 'en' || saved === 'mk') locale = saved;
  } catch {
    /* storage blocked */
  }

  // the address to open after signing in: ?next= (from the server) plus the #fragment the browser kept
  // (control characters are refused: browsers drop a tab or a line break, so “/<tab>/host” would mean “//host”)
  const safe = (n) => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') && !/[\\\u0000-\u001f]/.test(n) && !n.startsWith('/login') && !n.startsWith('/api/') ? n : '/');
  const nextUrl = () => safe(params.get('next') || '/') + (location.hash && location.hash.length < 512 ? location.hash : '');
  $('next').value = safe(params.get('next') || '/');

  let lastError = null;
  function apply() {
    const t = T[locale];
    document.documentElement.lang = locale;
    document.title = t.title;
    for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t[el.dataset.i18n];
    const shown = toggle.getAttribute('aria-pressed') === 'true';
    toggle.setAttribute('aria-label', shown ? t.hide : t.show);
    toggle.title = shown ? t.hide : t.show;
    for (const r of settings.querySelectorAll('input[name="locale"]')) r.checked = r.value === locale;
    if (submit.getAttribute('aria-busy') === 'true') submit.querySelector('.label').textContent = t.busy;
    if (lastError) showError(lastError.key, lastError.arg, false);
    for (const f of [user, pass]) if (f.getAttribute('aria-invalid') === 'true') fieldMsg(f, f === user ? t.needUser : t.needPass);
    if (!note.hidden && note.dataset.key) note.textContent = t[note.dataset.key];
  }

  function showError(key, arg, shake = true) {
    lastError = { key, arg };
    const v = T[locale][key];
    error.textContent = typeof v === 'function' ? v(arg) : v;
    error.hidden = false;
    note.hidden = true;
    if (shake) {
      error.classList.remove('shake');
      void error.offsetWidth;
      error.classList.add('shake');
    }
  }
  function clearError() {
    lastError = null;
    error.hidden = true;
  }
  function fieldMsg(f, text) {
    const m = $(`${f.id}-msg`);
    if (text) {
      f.setAttribute('aria-invalid', 'true');
      m.textContent = text;
      m.hidden = false;
    } else {
      f.removeAttribute('aria-invalid');
      m.hidden = true;
    }
  }
  function busy(b) {
    submit.setAttribute('aria-busy', b ? 'true' : 'false');
    submit.disabled = b;
    submit.querySelector('.label').textContent = b ? T[locale].busy : T[locale].signin;
  }

  toggle.addEventListener('click', () => {
    const show = toggle.getAttribute('aria-pressed') !== 'true';
    toggle.setAttribute('aria-pressed', String(show));
    pass.type = show ? 'text' : 'password';
    apply();
    pass.focus({ preventScroll: true });
  });
  // the dialog closes with its button, with Esc or with a click beside it; the browser returns the focus to the opener
  $('settings-open').addEventListener('click', () => settings.showModal());
  settings.addEventListener('click', (e) => e.target === settings && settings.close());
  settings.addEventListener('change', (e) => {
    locale = e.target.value === 'en' ? 'en' : 'mk';
    try {
      localStorage.setItem(LANG_KEY, locale);
    } catch {
      /* storage blocked */
    }
    apply();
  });
  for (const f of [user, pass]) f.addEventListener('input', () => f.getAttribute('aria-invalid') === 'true' && fieldMsg(f, null));
  const capsCheck = (e) => {
    if (e.getModifierState) caps.hidden = !e.getModifierState('CapsLock');
  };
  pass.addEventListener('keydown', capsCheck);
  pass.addEventListener('keyup', capsCheck);
  pass.addEventListener('blur', () => (caps.hidden = true));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const t = T[locale];
    const u = user.value.trim();
    const p = pass.value;
    fieldMsg(user, u ? null : t.needUser);
    fieldMsg(pass, p ? null : t.needPass);
    if (!u || !p) {
      clearError();
      (u ? pass : user).focus();
      return;
    }
    clearError();
    busy(true);
    let res;
    try {
      res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ username: u, password: p, next: nextUrl() }),
      });
    } catch {
      busy(false);
      showError('network');
      return;
    }
    let body = {};
    try {
      body = await res.json();
    } catch {
      /* not JSON */
    }
    if (res.ok && body.ok) {
      // leave the button busy: the application opens now
      location.replace(nextUrl());
      return;
    }
    busy(false);
    if (res.status === 429) showError('rate', Number(body.retryAfter) || Number(res.headers.get('Retry-After')) || 900);
    else if (res.status === 503) showError('config');
    else if (res.status === 401 || res.status === 400) {
      showError('invalid');
      pass.value = '';
      pass.focus();
    } else showError('network');
  });

  // messages passed back by the server (forms without JavaScript) or by the application
  const e = params.get('e');
  if (e === 'invalid' || e === 'config' || e === 'empty') showError(e === 'empty' ? 'invalid' : e, undefined, false);
  else if (e === 'rate') showError('rate', 900, false);
  else if (params.get('out') === '1' || params.get('expired') === '1') {
    note.dataset.key = params.get('out') === '1' ? 'out' : 'expired';
    note.hidden = false;
  }
  apply();
  // a valid session goes straight on (e.g. the page was opened from history); asked only when the readable marker
  // set at sign-in is present, so a signed-out visit makes no request that is bound to fail
  if (/(?:^|;\s*)vl_signed_in=1(?:;|$)/.test(document.cookie))
    fetch('/api/auth/session', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? location.replace(nextUrl()) : null))
      .catch(() => undefined);
  (user.value ? pass : user).focus({ preventScroll: true });
})();
