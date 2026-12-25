// ==UserScript==
// @name         X Mute Words Manager
// @namespace    https://github.com/Aboooooo57/x-mute-manager
// @version      1.2
// @description  Edit the muted words of the signed-in X account as a simple list.
// @match        https://x.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

// Works on whichever account is signed in. It clicks through X's own settings
// pages, sends nothing anywhere else, and never touches your password.
// Word list format: one word or phrase per line. Lines starting with // are ignored.

(() => {
  'use strict';
  if (window.xMuteManager) { window.xMuteManager.open(); return; }

  const LIST = '/settings/muted_keywords';
  const ADD = '/settings/add_muted_keyword';
  const DRAFT = 'xMuteManager.draft';
  const HISTORY = 'xMuteManager.history';
  const RATE_LIMIT_FALLBACK_MS = 15 * 60 * 1000;

  // Go easy on X: stay well under the pace it allows. Please don't raise these.
  const GAP_MS = 5000; // pause between changes
  const WINDOW_MS = 15 * 60 * 1000;
  const MAX_PER_WINDOW = 15;
  const MAX_PER_DAY = 100;
  const MAX_SLOW_DOWNS = 2; // stop for good once X has said "slow down" this often in one run

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const key = (w) => w.trim().toLowerCase();
  async function until(fn, ms = 10000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const v = fn();
      if (v) return v;
      await sleep(150);
    }
    return null;
  }

  // ---- Our own limits, remembered across reloads and tabs ----
  let attempts = [];
  function recent() {
    try { attempts = JSON.parse(localStorage.getItem(HISTORY)) || attempts; } catch { /* keep our own copy */ }
    const now = Date.now();
    attempts = attempts.filter((t) => t <= now && t > now - 24 * 60 * 60 * 1000);
    return attempts;
  }
  function record() {
    attempts = [...recent(), Date.now()];
    try { localStorage.setItem(HISTORY, JSON.stringify(attempts)); } catch { /* keep our own copy */ }
  }
  // How long to wait before the next change is allowed, in ms.
  function pause() {
    const all = recent();
    const now = Date.now();
    const inWindow = all.filter((t) => t > now - WINDOW_MS);
    return Math.max(
      0,
      all.length ? all[all.length - 1] + GAP_MS - now : 0,
      inWindow.length >= MAX_PER_WINDOW ? inWindow[inWindow.length - MAX_PER_WINDOW] + WINDOW_MS - now : 0,
    );
  }
  const leftToday = () => Math.max(0, MAX_PER_DAY - recent().length);

  // ---- Watch X's own replies, to tell "saved" from "rate limited" ----
  // Some browsers keep scripts apart from the page, so replies can't be seen there.
  // Then the page itself is the only sign: it moves on when a word is saved.
  let reply = null;
  let canSeeReplies = false;
  const note = (url, status, reset) => {
    const m = /mutes\/keywords\/(create|destroy)/.exec(String(url));
    if (!m) return;
    canSeeReplies = true;
    reply = { action: m[1], status, reset: Number(reset) || 0 };
  };
  const xhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    if (/mutes\/keywords\/(create|destroy)/.test(String(url))) {
      this.addEventListener('loadend', () =>
        note(url, this.status, this.getResponseHeader('x-rate-limit-reset')));
    }
    return xhrOpen.call(this, method, url, ...rest);
  };
  const realFetch = window.fetch;
  window.fetch = async function (input, init) {
    const res = await realFetch.call(this, input, init);
    note(input?.url || input, res.status, res.headers.get('x-rate-limit-reset'));
    return res;
  };

  // ---- Driving X's settings pages ----
  function go(path) {
    if (location.pathname === path) return;
    history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }
  const rows = () => [...document.querySelectorAll('main div[role="link"]')]
    .filter((r) => r.querySelector('button'))
    .map((r) => {
      const lines = r.innerText.split('\n').map((s) => s.trim()).filter(Boolean);
      return { word: lines[0], status: lines[1] || '', button: r.querySelector('button') };
    })
    .filter((r) => r.word);

  // Reads the words muted on the profile right now.
  async function read() {
    go(LIST);
    const loading = () => document.querySelector('main [role="progressbar"]');
    const ready = await until(() => location.pathname === LIST && !loading()
      && (rows().length || document.querySelector(`a[href="${ADD}"]`)), 30000);
    if (!ready) throw new Error("Couldn't open X's muted words page. Are you signed in?");
    let last = -1;
    let stable = 0;
    for (let i = 0; i < 40 && stable < 4; i++) {
      await sleep(400);
      const n = rows().length;
      stable = n === last && !loading() ? stable + 1 : 0;
      last = n;
    }
    return rows().map(({ word, status }) => ({ word, status }));
  }

  const result = () => {
    if (reply.status >= 200 && reply.status < 300) return { ok: true };
    if (reply.status === 429) {
      const ms = reply.reset ? reply.reset * 1000 - Date.now() + 3000 : RATE_LIMIT_FALLBACK_MS;
      return { wait: Math.max(ms, 3000) };
    }
    return { error: `X refused it (${reply.status || 'no connection'})` };
  };

  const noAnswer = () => (canSeeReplies
    ? { error: 'no answer from X' }
    : { wait: RATE_LIMIT_FALLBACK_MS });

  async function add(word, { from, duration }) {
    // Leave and reopen the form so nothing from the last word is left in it.
    if (location.pathname === ADD) { go(LIST); await sleep(500); }
    go(ADD);
    const input = await until(() => document.querySelector('input[name="keyword"]'));
    if (!input) return { error: "the form didn't open" };
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, word);
    input.dispatchEvent(new Event('input', { bubbles: true }));

    const pick = async (name, index) => {
      const radio = () => document.querySelectorAll(`input[name="${name}"]`)[index];
      if (radio() && !radio().checked) (radio().closest('label') || radio()).click();
      return until(() => radio()?.checked, 2000);
    };
    if (!(await pick('mute_notifications_option', from)) || !(await pick('time_duration', duration))) {
      return { error: "the options couldn't be set" };
    }
    const save = await until(() => {
      const b = document.querySelector('[data-testid="settingsDetailSave"]');
      return b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' ? b : null;
    }, 3000);
    if (!save) return { error: 'X did not accept this word' };

    reply = null;
    save.click();
    await until(() => reply?.action === 'create' || location.pathname === LIST);
    if (reply?.action !== 'create') await until(() => reply?.action === 'create', 1000);
    if (!reply) return location.pathname === LIST ? { ok: true } : noAnswer();
    const r = result();
    if (r.ok) await until(() => location.pathname === LIST, 4000);
    return r;
  }

  async function remove(word) {
    go(LIST);
    const row = await until(() => rows().find((r) => key(r.word) === key(word)));
    if (!row) return { error: 'not found in the list' };
    const label = row.button.getAttribute('aria-label');
    const gone = () => !row.button.isConnected || row.button.getAttribute('aria-label') !== label;
    reply = null;
    row.button.click();
    await until(() => reply?.action === 'destroy' || (!canSeeReplies && gone()));
    if (reply) return result();
    return gone() ? { ok: true } : noAnswer();
  }

  // ---- Panel ----
  const el = (tag, style, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    Object.assign(node.style, style);
    node.append(...children);
    return node;
  };
  const FONT = '14px/1.45 system-ui, -apple-system, sans-serif';
  const FIELD = {
    font: FONT, color: '#e7e9ea', background: '#000', border: '1px solid #536471',
    borderRadius: '8px', padding: '6px 8px', boxSizing: 'border-box',
  };
  const button = (text, onclick, main) => el('button', {
    font: FONT, fontWeight: '600', cursor: 'pointer', padding: '0 16px', minHeight: '38px', borderRadius: '99px',
    border: '1px solid ' + (main ? '#1d9bf0' : '#536471'),
    background: main ? '#1d9bf0' : 'transparent', color: '#fff',
  }, { textContent: text, onclick, type: 'button' });
  const select = (options) => {
    const s = el('select', { ...FIELD, flex: '1', minWidth: '0' });
    options.forEach((t, i) => s.append(new Option(t, i)));
    return s;
  };
  const row = (...c) => el('div', { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }, {}, ...c);

  const box = el('textarea', {
    ...FIELD, width: '100%', height: '210px', resize: 'vertical', unicodeBidi: 'plaintext',
  }, { placeholder: 'One word or phrase per line', spellcheck: false });
  box.setAttribute('aria-label', 'Words to mute, one per line');
  const from = select(['From anyone', "Only people I don't follow"]);
  const duration = select(['Forever', '24 hours', '7 days', '30 days']);
  from.setAttribute('aria-label', 'Mute from');
  duration.setAttribute('aria-label', 'How long');
  const prune = el('input', { width: '16px', height: '16px', margin: '0' }, { type: 'checkbox' });
  const status = el('div', { whiteSpace: 'pre-wrap', maxHeight: '150px', overflow: 'auto' }, {
    textContent: 'Load your words from X, or paste or open a list. Then press Check changes.',
  });
  status.setAttribute('role', 'status');
  const file = el('input', { display: 'none' }, { type: 'file', accept: '.txt,text/plain' });

  const say = (t) => { status.textContent = t; };
  const listed = () => {
    const seen = new Map();
    for (const line of box.value.split(/\r?\n/)) {
      const w = line.replace(/^\uFEFF/, '').trim();
      if (w && !w.startsWith('//') && !seen.has(key(w))) seen.set(key(w), w);
    }
    return [...seen.values()];
  };
  const saveDraft = () => { try { localStorage.setItem(DRAFT, box.value); } catch { /* not essential */ } };

  let plan = null;
  let running = false;
  let stopped = false;

  const loadBtn = button('Load from X', () => run(async () => {
    say('Reading your muted words…');
    const words = await read();
    box.value = words.map((w) => w.word).join('\n');
    saveDraft();
    say(`Loaded ${words.length} words from this profile. Add or delete lines, then press Check changes.`);
  }));
  const openBtn = button('Open .txt', () => file.click());
  const saveBtn = button('Save .txt', () => {
    const a = el('a', {}, {
      href: URL.createObjectURL(new Blob([listed().join('\n') + '\n'], { type: 'text/plain' })),
      download: 'mute_words.txt',
    });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
  const checkBtn = button('Check changes', () => run(check), true);
  const applyBtn = button('Apply', () => run(apply), true);
  const stopBtn = button('Stop', () => { stopped = true; say('Stopping after this word…'); });

  file.onchange = async () => {
    if (!file.files[0]) return;
    box.value = await file.files[0].text();
    file.value = '';
    changed();
    say(`Opened ${listed().length} words. Press Check changes.`);
  };

  function refresh() {
    for (const b of [loadBtn, openBtn, saveBtn, checkBtn, applyBtn, box, from, duration, prune]) b.disabled = running;
    const work = plan && plan.add.length + plan.remove.length;
    // While it works, show only the progress: on a phone the rest would cover X.
    for (const part of [tools, box, options, pruneRow]) part.style.display = running ? 'none' : 'flex';
    checkBtn.style.display = running || work ? 'none' : '';
    applyBtn.style.display = !running && work ? '' : 'none';
    stopBtn.style.display = running ? '' : 'none';
    if (work) {
      applyBtn.textContent = [
        plan.add.length && `Add ${plan.add.length}`,
        plan.remove.length && `Remove ${plan.remove.length}`,
      ].filter(Boolean).join(' and ');
    }
  }
  function changed() { plan = null; saveDraft(); refresh(); }
  box.oninput = changed;
  prune.onchange = changed;

  async function run(job) {
    if (running) return;
    running = true;
    stopped = false;
    refresh();
    try { await job(); } catch (e) { plan = null; say(e.message); }
    running = false;
    refresh();
  }

  async function check() {
    const want = listed();
    if (!want.length) { say('The list is empty. Load your words from X, or paste some first.'); return; }
    say('Comparing your list with X…');
    const now = await read();
    const have = new Set(now.map((w) => key(w.word)));
    const wanted = new Set(want.map(key));
    const extra = now.filter((w) => !wanted.has(key(w.word))).map((w) => w.word);
    plan = { add: want.filter((w) => !have.has(key(w))), remove: prune.checked ? extra : [] };
    const lines = [`Already on X: ${want.length - plan.add.length}.`];
    if (plan.add.length) lines.push(`To add (${plan.add.length}): ${plan.add.join(' | ')}`);
    if (plan.remove.length) lines.push(`To remove (${plan.remove.length}): ${plan.remove.join(' | ')}`);
    else if (extra.length) lines.push(`On X but not in this list, left alone: ${extra.length}.`);
    // X keeps expired words in its list and only labels them; the label is readable in English only.
    const expired = now.filter((w) => /^expired$/i.test(w.status) && wanted.has(key(w.word))).map((w) => w.word);
    if (expired.length) lines.push(`Expired, so not muted now (${expired.length}): ${expired.join(' | ')}\nOpen these on X to renew them.`);
    const total = plan.add.length + plan.remove.length;
    if (!total) lines.push('Nothing to change.');
    else {
      const now = Math.min(total, leftToday());
      const minutes = Math.ceil((Math.floor(Math.max(0, now - 1) / MAX_PER_WINDOW) * WINDOW_MS
        + (now % MAX_PER_WINDOW || MAX_PER_WINDOW) * (GAP_MS + 2000)) / 60000);
      if (now) lines.push(`Takes about ${minutes} min, at a pace that goes easy on X.`);
      if (!now) lines.push(`Today's limit of ${MAX_PER_DAY} changes is used up. Come back tomorrow.`);
      else if (now < total) lines.push(`Daily limit: ${now} of these can be done today, the rest later.`);
    }
    say(lines.join('\n'));
  }

  async function apply() {
    // A phone that falls asleep pauses the page, so ask to keep the screen on.
    let awake = null;
    const keepAwake = async () => {
      if (document.visibilityState !== 'visible') return;
      try { awake = await navigator.wakeLock?.request('screen'); } catch { /* still works, just may pause */ }
    };
    await keepAwake();
    document.addEventListener('visibilitychange', keepAwake);
    try { await applyAll(); } finally {
      document.removeEventListener('visibilitychange', keepAwake);
      awake?.release().catch(() => {});
    }
  }

  async function applyAll() {
    const settings = { from: Number(from.value), duration: Number(duration.value) };
    const jobs = [
      ...plan.add.map((w) => ['Added', w, () => add(w, settings)]),
      ...plan.remove.map((w) => ['Removed', w, () => remove(w)]),
    ];
    plan = null;
    const failed = [];
    let done = 0;
    let inARow = 0;
    let slowDowns = 0;
    let finishedAt = 0;
    let ended = '';
    const countdown = async (ms, why) => {
      const end = Date.now() + ms;
      while (Date.now() < end && !stopped) {
        const s = Math.ceil((end - Date.now()) / 1000);
        if (ms > GAP_MS) {
          say(`${done} of ${jobs.length} done. ${why}\n`
            + `Continuing in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}. Keep this tab open.`);
        }
        await sleep(250);
      }
    };
    for (let i = 0; i < jobs.length && !stopped; i++) {
      const [verb, word, job] = jobs[i];
      if (!leftToday()) { ended = `Reached the daily limit of ${MAX_PER_DAY} changes. Come back tomorrow for the rest.`; break; }
      await countdown(Math.max(pause(), finishedAt + GAP_MS - Date.now()), 'Taking a break to go easy on X.');
      if (stopped) break;
      say(`${i + 1} of ${jobs.length}: ${word}`);
      record();
      const r = await job();
      finishedAt = Date.now();
      if (r.wait) {
        slowDowns++;
        if (slowDowns >= MAX_SLOW_DOWNS) { ended = 'X asked to slow down again, so this run has ended. Try again in a few hours.'; break; }
        await countdown(r.wait, 'X asked to slow down.');
        i--; // same word again
        continue;
      }
      if (r.ok) { done++; inARow = 0; console.info(`[X Mute] ${verb}: ${word}`); }
      else { failed.push(`${word}: ${r.error}`); inARow++; }
      if (inARow === 3) { ended = 'Ended after 3 failures in a row.'; break; }
    }
    say(`${stopped ? 'Stopped' : ended ? 'Ended early' : 'Finished'}: ${done} of ${jobs.length} changes saved.`
      + (ended ? `\n${ended}` : '')
      + (failed.length ? `\nNot saved:\n${failed.join('\n')}` : '')
      + (done < jobs.length ? '\nPress Check changes to see what is left.' : ''));
  }

  const tools = row(loadBtn, openBtn, saveBtn);
  const options = row(from, duration);
  const pruneRow = el('label', { display: 'flex', gap: '10px', alignItems: 'center', cursor: 'pointer', minHeight: '32px' }, {},
    prune, "Also remove words that aren't in this list");
  const panel = el('div', {
    position: 'fixed', zIndex: '2147483647', overflow: 'auto',
    boxSizing: 'border-box', padding: '14px', display: 'none', flexDirection: 'column', gap: '10px',
    font: FONT, color: '#e7e9ea', background: '#16181c', border: '1px solid #2f3336',
    direction: 'ltr', textAlign: 'left',
  }, {},
    row(el('strong', { flex: '1', fontSize: '16px' }, { textContent: 'Muted words' }),
      button('Close', () => { opened = false; show(); })),
    tools, box, options, pruneRow, status, row(checkBtn, applyBtn, stopBtn), file);

  let opened = false;
  const launcher = button('Muted words', () => { opened = true; show(); }, true);
  Object.assign(launcher.style, { position: 'fixed', zIndex: '2147483647', display: 'none' });

  // On a phone: a sheet across the bottom, with larger text and buttons.
  function layout() {
    const phone = window.innerWidth <= 600;
    const size = phone ? '16px' : '14px';
    Object.assign(panel.style, phone
      ? { left: '0', right: '0', bottom: '0', width: 'auto', borderRadius: '16px 16px 0 0' }
      : { left: 'auto', right: '16px', bottom: '16px', width: '360px', borderRadius: '14px' });
    panel.style.maxHeight = `${window.innerHeight - (phone ? 48 : 32)}px`;
    panel.style.fontSize = size;
    for (const f of panel.querySelectorAll('button, select, textarea')) {
      f.style.fontSize = size;
      if (f.tagName !== 'TEXTAREA') f.style.minHeight = phone ? '44px' : '38px';
    }
    for (const b of tools.children) {
      Object.assign(b.style, { flex: phone ? '1' : '', padding: phone ? '0 6px' : '0 16px', whiteSpace: 'nowrap' });
    }
    box.style.height = phone ? '30vh' : '210px';
    // Above X's own bottom bar, and clear of its Post button.
    Object.assign(launcher.style, phone
      ? { left: '16px', right: 'auto', bottom: '72px', minHeight: '44px', fontSize: '16px' }
      : { left: 'auto', right: '16px', bottom: '16px', minHeight: '38px', fontSize: '14px' });
  }
  window.addEventListener('resize', layout);

  // The launcher only shows on X's settings pages, so it stays out of the way.
  function show() {
    if (!document.body) return;
    if (!panel.isConnected) document.body.append(panel, launcher);
    panel.style.display = opened || running ? 'flex' : 'none';
    launcher.style.display = !opened && !running && location.pathname.startsWith('/settings') ? '' : 'none';
  }

  try { box.value = localStorage.getItem(DRAFT) || ''; } catch { /* not essential */ }
  layout();
  refresh();
  setInterval(show, 700);
  window.xMuteManager = { open() { opened = true; show(); } };
  // Pasted into the console: open straight away. Installed: wait for the button.
  if (document.readyState === 'complete') window.xMuteManager.open();
})();
