/* SwipeHelp UI tests: drive the real page in headless Chrome over the DevTools protocol.
   No dependencies. Run with `npm test` (Node 22+ and Chrome or Edge installed).
   Set CHROME_PATH if the browser isn't found. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../frontend');
const PORT = 9300 + Math.floor(Math.random() * 600);
const browserPath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].find(p => p && fs.existsSync(p));
if (!browserPath) { console.error('Chrome not found: set CHROME_PATH'); process.exit(2); }

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'swipehelp-test-'));
/* CI machines (GitHub Actions) can't give Chrome its sandbox */
const browser = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run',
  ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank']);
const sleep = ms => new Promise(r => setTimeout(r, ms));

let tabs;
for (let i = 0; i < 60 && !tabs; i++) {
  try { tabs = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); } catch { await sleep(250); }
}
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => { ws.onopen = r; });

let msgId = 0;
const pending = {};
const pageErrors = [];
ws.onmessage = m => {
  const d = JSON.parse(m.data);
  if (d.id) pending[d.id](d);
  else if (d.method === 'Runtime.exceptionThrown') pageErrors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
};
const send = (method, params = {}) => new Promise(r => { pending[++msgId] = r; ws.send(JSON.stringify({ id: msgId, method, params })); });
const evaluate = async expression => {
  const d = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (d.result.exceptionDetails) throw new Error(d.result.exceptionDetails.exception?.description || 'evaluate failed');
  return d.result.result.value;
};
const key = async (k, code, vk, modifiers = 0, text) => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, modifiers, text });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers });
};
const left  = () => key('ArrowLeft', 'ArrowLeft', 37);
const right = () => key('ArrowRight', 'ArrowRight', 39);
const space = () => key(' ', 'Space', 32, 0, ' ');
const enter = () => key('Enter', 'Enter', 13, 0, '\r');
const tab   = (shift = false) => key('Tab', 'Tab', 9, shift ? 8 : 0);
const ANIM = 600;

/* config.js may hold a real project's keys: unless a test brings its own client, force demo
   mode so the tests never touch a live database */
const DEMO_CONFIG = `Object.defineProperty(window, 'SWIPEHELP_CONFIG', { configurable: true, get: () => ({ supabaseUrl: '', supabaseAnonKey: '' }), set() {} });`;
async function load(width = 1440, { app = true, demo = true, query = '' } = {}) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 900 });
  const injected = demo ? (await send('Page.addScriptToEvaluateOnNewDocument', { source: DEMO_CONFIG })).result.identifier : null;
  await send('Page.navigate', { url: pathToFileURL(path.join(root, 'index.html')).href + query });
  /* Wait for the app's scripts, not 'complete': that also waits for web fonts, which can be slow */
  let ready = false;
  for (let i = 0; i < 150 && !ready; i++) {
    await sleep(100);
    ready = await evaluate(`document.readyState !== 'loading' && typeof AppState === 'object' && typeof renderDiscover === 'function'`).catch(() => false);
  }
  if (injected) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: injected });
  if (!ready) throw new Error('page did not load within 15 s');
  if (demo && await evaluate(`Backend.mode`) !== 'demo') throw new Error('demo mode was not forced');
  await sleep(150);
  if (app) {
    await evaluate(`AppState.user = { name: 'Test U', initials: 'TU' }; navigate('page-discover', { onEnter: renderDiscover }); 1`);
    await sleep(250);
  }
}
const state = () => evaluate(`[AppState.skipped.size, AppState.saved.length, AppState.currentPage.replace('page-', '')]`);
const cardTitle = () => evaluate(`document.querySelector('.need-card h3')?.textContent ?? null`);

let passed = 0, failed = 0;
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  ok ? passed++ : failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `\n     expected ${JSON.stringify(expected)}\n     got      ${JSON.stringify(actual)}`}`);
}
async function test(name, fn) {
  try { await fn(); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.message}`); }
}

await send('Page.enable');
await send('Runtime.enable');

/* ---------- Layout ---------- */
await test('layout', async () => {
  for (const w of [320, 375, 520, 768, 899, 900, 1024, 1160, 1440]) {
    await load(w);
    const problems = await evaluate(`(() => {
      const bad = [];
      if (document.documentElement.scrollWidth > ${w}) bad.push('page scrolls sideways');
      document.querySelectorAll('#page-discover *, .desktop-nav *').forEach(e => {
        const r = e.getBoundingClientRect();
        /* Chips in the sideways-scrolling filter row may sit past the edge; the row itself may not */
        const row = e.closest('.chip-row');
        if (row && row !== e && getComputedStyle(row).overflowX === 'auto') return;
        if (r.width && (r.right > ${w} + 1 || r.left < -1)) bad.push('off screen: ' + (e.id || e.className));
      });
      document.querySelectorAll('#page-discover button:not(.read-more-btn), #page-discover .proof-text').forEach(e => {
        if (e.clientWidth && e.scrollWidth > e.clientWidth + 1) bad.push('clipped: ' + (e.id || e.className));
      });
      return bad;
    })()`);
    check(`layout ${w}px`, problems, []);
    const shown = await evaluate(`['.discover-sidebar', '.discover-aside', '.discover-mobile-filters', '.swipe-hint', '.desktop-swipe-hint']
      .map(q => document.querySelector(q).getClientRects().length > 0)`);
    check(`panels ${w}px`, shown, w < 900 ? [false, true, true, true, false] : [true, true, false, false, true]);
  }
  for (const page of ['landing', 'pay', 'activity', 'post']) for (const w of [320, 1440]) {
    await load(w);
    await evaluate(page === 'landing' ? `navigate('page-landing')` : page === 'pay' ? `openPayPage(AppState.needs[0])` : `navigate('page-${page}')`);
    await sleep(200);
    check(`${page} ${w}px fits`, await evaluate(`document.documentElement.scrollWidth <= ${w}`), true);
  }
});

/* ---------- Swiping, keyboard and buttons ---------- */
await test('keyboard', async () => {
  await load();
  await left(); await sleep(ANIM); check('← skips', await state(), [1, 0, 'discover']);
  await space(); await sleep(ANIM); check('Space saves', await state(), [1, 1, 'discover']);
  await left(); await left(); await sleep(ANIM + 100); check('two quick presses = one action', await state(), [2, 1, 'discover']);
  await key('ArrowLeft', 'ArrowLeft', 37, 2); await sleep(ANIM); check('Ctrl+← ignored', await state(), [2, 1, 'discover']);
  const before = await cardTitle();
  await right(); await sleep(ANIM); check('→ opens payment', await state(), [2, 1, 'pay']);
  await evaluate(`document.querySelector('#page-pay .desktop-page-header [data-back]').click()`); await sleep(300);
  check('Back from payment shows the same request', await cardTitle(), before);

  await load();
  await evaluate(`document.querySelector('.sidebar-collapsible summary').focus()`);
  await space(); await sleep(ANIM);
  check('Space on a sidebar toggle opens it, not Save', [await state(), await evaluate(`document.querySelector('.sidebar-collapsible').open`)], [[0, 0, 'discover'], true]);
  await left(); await sleep(ANIM); check('arrows still work from a focused control', await state(), [1, 0, 'discover']);
});

await test('drag', async () => {
  const drag = async (dx, dy) => {
    const [x, y] = await evaluate(`(() => { const r = document.querySelector('.need-card .meta').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    const mouse = (type, mx, my) => send('Input.dispatchMouseEvent', { type, x: mx, y: my, button: 'left', buttons: 1, clickCount: 1 });
    await mouse('mousePressed', x, y); await mouse('mouseMoved', x + dx / 2, y + dy / 2);
    await mouse('mouseMoved', x + dx, y + dy); await mouse('mouseReleased', x + dx, y + dy);
    await sleep(ANIM);
  };
  await load();
  await drag(0, -150); check('drag up saves', await state(), [0, 1, 'discover']);
  await drag(-150, 0); check('drag left skips', await state(), [1, 1, 'discover']);
  await drag(150, 0); check('drag right opens payment', await state(), [1, 1, 'pay']);
  await load();
  await evaluate(`swipeEngine._start(300, 300, document.querySelector('.need-card .meta'), true); swipeEngine._move(360, 300); document.dispatchEvent(new Event('touchcancel'))`);
  check('cancelled touch puts the card back', await evaluate(`[document.querySelector('.need-card').style.transform, swipeEngine.isDragging]`), ['translateX(0px) translateY(0px) rotate(0deg)', false]);
});

/* ---------- Filters, saved view, undo ---------- */
await test('filters', async () => {
  await load();
  await evaluate(`document.querySelector('.filter-item[data-filter=Rent]').click()`);
  check('Rent filter shows only Rent', await evaluate(`discoverList().map(n => n.category)`), ['Rent']);
  await left(); await sleep(ANIM);
  check('empty category message', await evaluate(`document.querySelector('#no-cards-state h3').textContent`), 'No more Rent requests');
  check('offer to show skipped', await evaluate(`!document.getElementById('btn-show-skipped').hidden`), true);
  check('shortcut hints hide with the buttons', await evaluate(`document.querySelector('.desktop-swipe-hint').getClientRects().length`), 0);
  await evaluate(`document.getElementById('btn-show-skipped').click()`);
  check('skipped request comes back', await cardTitle(), 'Rent for December');
  check('counts show what is left', await evaluate(`document.querySelector('[data-count-for=all]').textContent`), '5');
  await evaluate(`document.querySelector('.filter-item[data-filter=all]').click()`);
  await left(); await sleep(ANIM);
  check('All count drops after a skip', await evaluate(`document.querySelector('[data-count-for=all]').textContent`), '4');
});

await test('undo', async () => {
  await load();
  const first = await cardTitle();
  await left(); await sleep(ANIM);
  check('undo bar names the skip', await evaluate(`document.querySelector('#undo-bar .undo-text').textContent`), `Skipped: ${first}`);
  await evaluate(`document.getElementById('btn-undo').focus()`); await enter(); await sleep(200);
  check('undo brings the request back', [await cardTitle(), await evaluate(`AppState.skipped.size`)], [first, 0]);
  check('undo bar hides and focus moves to Skip', await evaluate(`[document.getElementById('undo-bar').hidden, document.activeElement.id]`), [true, 'btn-pass']);
});

await test('saved view', async () => {
  await load();
  const first = await cardTitle();
  await space(); await sleep(ANIM);
  await evaluate(`document.querySelector('.filter-item[data-filter=saved]').click()`);
  check('saved view shows the saved request', await cardTitle(), first);
  check('Save becomes Remove', await evaluate(`document.querySelector('#btn-save span').textContent`), 'Remove from saved');
  await space(); await sleep(ANIM);
  check('Space removes it', await evaluate(`AppState.saved.length`), 0);
  await evaluate(`document.getElementById('btn-undo').click()`);
  check('undo restores it', [await evaluate(`AppState.saved.length`), await cardTitle()], [1, first]);
});

await test('expired and fully funded', async () => {
  await load();
  await evaluate(`AppState.needs[0].deadline = 'Jan 1, 2020'; renderDiscover()`);
  check('Contribute shows Expired', await evaluate(`[document.getElementById('btn-contribute').textContent, document.getElementById('btn-contribute').getAttribute('aria-disabled')]`), ['Expired', 'true']);
  await right(); await sleep(ANIM); check('→ does not open payment', await state(), [0, 0, 'discover']);
  await evaluate(`document.getElementById('btn-contribute').click()`); await sleep(ANIM);
  check('button does not either', await state(), [0, 0, 'discover']);
  await load();
  await evaluate(`AppState.needs[0].amount = AppState.needs[0].goal; renderDiscover()`);
  check('funded request says so', await evaluate(`document.getElementById('btn-contribute').textContent`), 'Fully funded');
});

/* ---------- Payment ---------- */
const payFor = async (i = 0) => { await evaluate(`openPayPage(AppState.needs[${i}])`); await sleep(200); };
const setValue = (id, v) => evaluate(`(() => { const el = document.getElementById('${id}'); el.value = ${JSON.stringify(v)}; el.dispatchEvent(new Event('input')); })()`);
const log = () => evaluate(`AppState.activityLog.length`);

await test('payment', async () => {
  await load(); await payFor();
  await evaluate(`submitContribution()`);
  check('missing mobile money number refused', [await log(), await evaluate(`document.activeElement.id`)], [0, 'momo-number']);
  await setValue('momo-number', '123');
  await evaluate(`submitContribution()`); check('short number refused', await log(), 0);

  await evaluate(`document.querySelector('[data-method=card]').click()`);
  await evaluate(`submitContribution()`); check('blank card refused', await log(), 0);
  await setValue('card-number', '4242 4242 4242 4241');
  await evaluate(`submitContribution()`); check('bad card number refused', await log(), 0);
  await setValue('card-number', '4242 4242 4242 4242'); await setValue('card-expiry', '01/20'); await setValue('card-cvv', '123');
  await evaluate(`submitContribution()`); check('expired card refused', await log(), 0);
  await setValue('card-expiry', '12/40');
  await evaluate(`const b = document.getElementById('pay-submit-btn'); b.click(); b.click()`);
  check('valid card accepted once, despite a double click', await log(), 1);

  await load(); await payFor(0);
  check('chips above what is left are disabled', await evaluate(`[...document.querySelectorAll('.amount-chip')].map(c => c.disabled)`), [false, false, false, false]);
  await evaluate(`AppState.needs[1].amount = 400`); await payFor(1);
  check('only GH₵ 80 left: 100 and 200 disabled', await evaluate(`[...document.querySelectorAll('.amount-chip')].map(c => c.disabled)`), [false, false, true, true]);
  await setValue('custom-amount', '5000');
  check('too much is refused with a reason', [await evaluate(`selectedAmount`), await evaluate(`document.getElementById('amount-error').textContent`)], [null, 'This request only needs GH₵ 80 more.']);
  check('the error replaces the hint', await evaluate(`document.getElementById('amount-hint').hidden`), true);
  await setValue('custom-amount', '');
  check('clearing the amount clears the choice', [await evaluate(`selectedAmount`), await evaluate(`document.getElementById('pay-submit-btn').textContent`)], [null, 'Choose an amount']);
  await setValue('custom-amount', '10.5'); await setValue('momo-number', '024 000 0000');
  check('decimals kept', await evaluate(`selectedAmount`), 10.5);
  await evaluate(`submitContribution()`);
  check('decimal gift recorded', [await log(), await evaluate(`AppState.needs[1].amount`)], [1, 410.5]);
  await setValue('custom-amount', '20');
  check('editing during payment keeps "Processing…"', await evaluate(`document.getElementById('pay-submit-btn').textContent`), 'Processing…');
});

await test('after paying', async () => {
  await load();
  const first = await cardTitle();
  await payFor(0); await setValue('momo-number', '0240000000'); await evaluate(`submitContribution()`); await sleep(700);
  await evaluate(`navigate('page-discover', { onEnter: renderDiscover })`); await sleep(200);
  check('paid request leaves the feed', (await cardTitle()) !== first, true);
  check('donation listed under other requests', await evaluate(`[...document.querySelectorAll('#aside-activity-list .act-sub')].some(e => /Test U/.test(e.textContent))`), true);
  await evaluate(`AppState.contributed.delete(AppState.needs[0].id)`);
  await payFor(0); await setValue('custom-amount', '20'); await setValue('momo-number', '0240000000'); await evaluate(`submitContribution()`); await sleep(700);
  check('two gifts to one person = one life helped', await evaluate(`document.querySelectorAll('#activity-stats .stat-value')[1].textContent`), '1');

  await evaluate(`AppState.addToActivity({ type: 'donation', needId: 99, title: '<img src=x onerror="window.__xss=1">', name: '<b>x</b>', amount: 1 }); renderActivity()`);
  await sleep(200);
  check('activity text is escaped', await evaluate(`!!window.__xss || !!document.querySelector('#activity-list img, #activity-list b')`), false);
});

/* ---------- Real numbers and clearer cards ---------- */
await test('real stats', async () => {
  await load(1440, { app: false });
  const expected = await evaluate(`(() => { const t = platformStats(MOCK_NEEDS); return [String(t.posted), formatGHSShort(t.raised), String(t.funded), t.verified + '%']; })()`);
  check('landing shows totals worked out from the requests', [await evaluate(`document.getElementById('landing-stats').hidden`),
    await evaluate(`['ls-posted', 'ls-raised', 'ls-funded', 'ls-verified'].map(id => document.getElementById(id).textContent)`)], [false, expected]);
  check('no made-up numbers or claims left', await evaluate(`/2,400\+|1\.2M|8,900|347|thousands|within 24 hours/i.test(document.body.innerText + document.getElementById('modal-register').innerText)`), false);
  await evaluate(`AppState.user = { name: 'Test U', initials: 'TU' }; navigate('page-discover', { onEnter: renderDiscover })`); await sleep(250);
  check('sidebar totals are real too', await evaluate(`[document.getElementById('qs-open').textContent, document.getElementById('qs-raised').textContent]`),
    await evaluate(`(() => { const t = platformStats(AppState.needs); return [String(t.open), formatGHSShort(t.raised)]; })()`));
});

await test('card progress', async () => {
  await load();
  const need = await evaluate(`(() => { const n = AppState.needs[0]; return { name: n.name, left: formatGHS(n.goal - n.amount), donors: n.donors, pct: pct(n.amount, n.goal) }; })()`);
  check('category has its icon', await evaluate(`document.querySelector('.need-card .badge').textContent.trim()`), '🎓 Education');
  check('progress in words', [await evaluate(`document.querySelector('.stats-pct').textContent`), await evaluate(`document.querySelector('.need-remaining').textContent`)],
    [`${need.pct}% funded`, `${need.left} still needed to help ${need.name}`]);
  check('who has already helped, by the buttons', await evaluate(`document.querySelector('.social-proof').textContent`), `👥 ${need.donors} people have already contributed. Join them.`);
  check('time left', /^⏰ (\d+ days? left|Last day)$/.test(await evaluate(`document.querySelector('.time-left').textContent`)), true);
  check('days left counts whole days', await evaluate(`(() => { const d = new Date(); d.setDate(d.getDate() + 3); return [daysLeft(d.toDateString()), daysLeft(new Date().toDateString()), daysLeft('Open until funded')]; })()`), [3, 0, null]);
  await evaluate(`(() => { const d = new Date(); d.setDate(d.getDate() + 5); AppState.needs[0].deadline = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); renderDiscover(); })()`);
  check('a week or less is marked urgent', await evaluate(`[document.querySelector('.time-left').textContent, document.querySelector('.time-left').classList.contains('is-urgent')]`), ['⏰ 5 days left', true]);
  await evaluate(`AppState.needs[0].donors = 0; renderDiscover()`);
  check('no donors yet: invites the first', await evaluate(`document.querySelector('.social-proof').textContent`), 'Be the first to contribute.');
  check('community activity starts folded', await evaluate(`document.querySelector('.aside-community').open`), false);
  check('mobile chips carry icons', await evaluate(`document.querySelector('.chip[data-filter=Education]').textContent`), await evaluate(`'🎓 Education (' + AppState.needs.filter(n => n.category === 'Education').length + ')'`));
});

/* ---------- Verification checks ---------- */
await test('verification chips', async () => {
  await load();
  const chips = () => evaluate(`[...document.querySelectorAll('.need-card .check-chip')].map(c => [c.dataset.check, c.classList.contains('is-done'), c.textContent.trim()])`);
  check('a verified request shows all three checks done', await chips(),
    [['identity', true, '✓ ID checked'], ['document', true, '✓ Document checked'], ['payee', true, '✓ Payee confirmed']]);
  check('its pill says Verified', await evaluate(`document.querySelector('.need-card .verif-pill').textContent`), '✔ Verified');
  await evaluate(`(() => { const i = AppState.needs.findIndex(n => !n.verified); AppState.needs.unshift(...AppState.needs.splice(i, 1)); renderDiscover(); })()`);
  check('a pending request shows which checks are still to do', await chips(),
    [['identity', true, '✓ ID checked'], ['document', false, '○ Document check pending'], ['payee', false, '○ Payee check pending']]);
  check('the chips are a labelled list', await evaluate(`document.querySelector('.check-chips').getAttribute('aria-label')`), 'Verification checks');
  check('the verification record lists the checks', await evaluate(`(() => {
    let text = ''; const blob = window.Blob;
    window.Blob = function (parts) { text = parts.join(''); return new blob(parts); };
    try { downloadProofSummary(AppState.needs[0]); } finally { window.Blob = blob; }
    return text.split(String.fromCharCode(10)).filter(l => l.startsWith('  ['));
  })()`), ['  [x] ID checked', '  [ ] Document check pending', '  [ ] Payee check pending']);
  check('the landing page promises no ID-and-phone or vouching', await evaluate(`/Government ID|phone number|vouch/i.test(document.getElementById('trust').textContent)`), false);
});

/* ---------- Card details ---------- */
await test('card', async () => {
  await load();
  const story = () => evaluate(`(() => { const b = document.querySelector('.read-more-btn'); return [b.textContent, b.getAttribute('aria-expanded'), document.getElementById('story-rest').hidden]; })()`);
  await evaluate(`document.querySelector('.read-more-btn').focus()`); await enter();
  check('More expands the story', await story(), ['Less', 'true', false]);
  await space(); await sleep(ANIM);
  check('Space on Less collapses, card stays', [await story(), await state()], [['More', 'false', true], [0, 0, 'discover']]);
  check('only the story has More', await evaluate(`document.querySelectorAll('.read-more-btn').length`), 1);

  check('document options start folded', await evaluate(`document.querySelector('.proof-collapsible').open`), false);
  await evaluate(`document.querySelector('.proof-collapsible summary').focus()`); await enter(); await sleep(100);
  check('Enter opens them, card stays', [await evaluate(`document.querySelector('.proof-collapsible').open`), await state()], [true, [0, 0, 'discover']]);
  await evaluate(`document.querySelector('[data-action=request-access]').focus()`); await enter();
  check('request copy keeps focus', await evaluate(`[document.activeElement.innerText, document.activeElement.getAttribute('aria-disabled')]`), ['Copy requested ✓', 'true']);
  check('download', await evaluate(`(async () => {
    let text, name; const create = URL.createObjectURL;
    URL.createObjectURL = b => { text = b.text(); return create.call(URL, b); };
    HTMLAnchorElement.prototype.click = function () { name = this.download; };
    document.querySelector('[data-action=download-summary]').click();
    return [name, (await text).split('\\n')[0]];
  })()`), ['swipehelp-verification-1.txt', 'SwipeHelp — Verification Record']);

  check('side lists never overlap', await evaluate(`AppState.needs.map(n => { window._updateAsidePanel(n);
    return [...document.querySelectorAll('#aside-activity-list .act-title')].some(e => e.textContent === n.title); })`), [false, false, false, false, false]);

  await load();
  await evaluate(`AppState.needs.slice(1).forEach(n => AppState.skipped.add(n.id)); renderDiscover();
    document.getElementById('btn-pass').focus(); document.getElementById('btn-pass').click()`);
  await sleep(ANIM);
  check('focus moves to the message when the last card goes', await evaluate(`document.activeElement.tagName`), 'H3');
});

/* ---------- Keyboard access ---------- */
await test('focus order', async () => {
  for (const w of [1440, 375]) {
    await load(w);
    const seen = [];
    for (let i = 0; i < 40; i++) {
      await tab();
      const info = await evaluate(`(() => {
        const e = document.activeElement; if (e === document.body) return null;
        const c = getComputedStyle(e), r = e.getBoundingClientRect();
        const nav = document.querySelector('#page-discover .bottom-nav');
        const navTop = nav && nav.offsetHeight ? nav.getBoundingClientRect().top : innerHeight;
        return [(e.getAttribute('aria-label') || e.innerText || '').trim().replace(/\\s+/g, ' '),
          /* The search field shows focus as a ring around its rounded box instead */
          (c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) >= 2)
            || (!!e.closest('.search-box') && getComputedStyle(e.closest('.search-box')).boxShadow !== 'none'),
          !!e.closest('.bottom-nav') || (r.top >= 0 && r.bottom <= navTop + 1)];
      })()`);
      if (!info || (seen[0] && info[0] === seen[0][0])) break;
      seen.push(info);
    }
    check(`every stop named, outlined and visible at ${w}px`, seen.filter(([name, ring, visible]) => !name || !ring || !visible), []);
  }
  await load();
  await evaluate(`document.getElementById('dnav-post').focus()`); await enter(); await sleep(300);
  check('nav link works with Enter', (await state())[2], 'post');
  await evaluate(`window.__picks = 0; document.getElementById('proof-file').addEventListener('click', e => { e.preventDefault(); window.__picks++; }); document.getElementById('upload-zone').focus()`);
  await enter(); await space();
  check('upload area opens with Enter and Space', await evaluate(`window.__picks`), 2);
});

await test('modals', async () => {
  await load(1440, { app: false });
  await evaluate(`document.getElementById('open-login').focus(); document.getElementById('open-login').click()`); await sleep(300);
  let escaped = 0;
  for (let i = 0; i < 12; i++) { await tab(i % 3 === 2); if (!await evaluate(`!!document.activeElement.closest('#modal-login .modal-box')`)) escaped++; }
  check('Tab stays inside the login window', escaped, 0);
  check('"Create an account" is a focusable button', await evaluate(`document.getElementById('switch-to-register').tagName`), 'BUTTON');
  await key('Escape', 'Escape', 27); await sleep(100);
  check('Escape returns focus to Log in', await evaluate(`document.activeElement.id`), 'open-login');
  await evaluate(`document.getElementById('open-login').click()`); await sleep(200);
  await evaluate(`document.getElementById('switch-to-register').click()`); await sleep(200);
  await key('Escape', 'Escape', 27); await sleep(100);
  check('focus returns after switching windows', await evaluate(`document.activeElement.id`), 'open-login');
});

/* ---------- Supabase mode (with the stand-in client from fake-supabase.js) ---------- */
const fakeClient = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'fake-supabase.js'), 'utf8');
async function loadRemote({ signedIn = true, width = 1440, trustTeam = false, query = '', sessionDelay = 0, before = '' } = {}) {
  const { identifier } = (await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__startSignedIn = ${signedIn};\nwindow.__trustTeam = ${trustTeam};\nwindow.__sessionDelay = ${sessionDelay};\n${before}\n${fakeClient}`,
  })).result;
  await load(width, { app: false, demo: false, query });
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  await sleep(300);
}
const calls = key => evaluate(`window.__calls.filter(c => c.key === ${JSON.stringify(key)}).map(c => c.payload ?? c.filters ?? null)`);
const lastToast = () => evaluate(`[...document.querySelectorAll('.toast')].pop()?.textContent.replace(/^\\S+\\s+/, '') ?? ''`);

await test('supabase: session and loading', async () => {
  await loadRemote();
  check('uses Supabase', await evaluate(`Backend.mode`), 'supabase');
  check('a saved session opens the app', [await evaluate(`AppState.currentPage`), await evaluate(`AppState.user.name`)], ['page-discover', 'Kofi Asante']);
  check('requests come from the database', await cardTitle(), 'Remote school fees');
  check('saved list comes from the database', await evaluate(`AppState.saved`), [3]);
  check('recent donations come from the database', await evaluate(`AppState.needs[1].recentDonors.map(d => [d.name, d.amount])`), [['Esi O.', 80]]);
  check('times are shown relative to now', await evaluate(`timeAgo(AppState.needs[1].recentDonors[0].at)`), '5 min ago');

  await evaluate(`window.__fail['select needs'] = { message: 'relation does not exist' }; loadAppData()`); await sleep(300);
  check('a load failure says so, without raw errors', [await evaluate(`document.querySelector('#no-cards-state h3').textContent`),
    await evaluate(`document.querySelector('#no-cards-state p').textContent`), await evaluate(`!document.getElementById('btn-retry').hidden`)],
    ["Couldn't load requests", 'Could not load requests. Please try again.', true]);
  await evaluate(`document.getElementById('btn-retry').click()`); await sleep(300);
  check('Try again reloads', await cardTitle(), 'Remote school fees');
});

await test('supabase: actions are saved', async () => {
  await loadRemote();
  await left(); await sleep(ANIM + 100);
  check('a skip is saved', await calls('insert skipped_needs'), [{ need_id: 1 }]);
  await evaluate(`document.getElementById('btn-undo').click()`); await sleep(200);
  check('undoing it deletes the row', (await calls('delete skipped_needs')).length, 1);
  await space(); await sleep(ANIM + 100);
  check('a save is saved', await calls('insert saved_needs'), [{ need_id: 1 }]);

  await evaluate(`window.__fail['insert skipped_needs'] = { message: 'Failed to fetch' }`);
  const title = await cardTitle();
  await left(); await sleep(ANIM + 300);
  check('a failed save puts the card back', [await cardTitle(), await evaluate(`AppState.skipped.size`)], [title, 0]);
  check('and explains why', await lastToast(), 'Could not reach SwipeHelp. Check your connection and try again.');

  await evaluate(`document.querySelector('[data-action=request-access]').click()`); await sleep(200);
  check('a copy request is saved', await calls('insert copy_requests'), [{ need_id: 2 }]);
});

await test('supabase: contributing', async () => {
  await loadRemote();
  await payFor(1); await setValue('momo-number', '0240000000'); await setValue('custom-amount', '25');
  await evaluate(`window.__fail['rpc contribute'] = { code: 'P0001', message: 'This request has expired, so it can no longer take contributions.' }`);
  await evaluate(`submitContribution()`); await sleep(300);
  check('a refused gift shows the server reason and changes nothing', [await lastToast(), await log(), await evaluate(`AppState.currentPage`),
    await evaluate(`document.getElementById('pay-submit-btn').disabled`)],
    ['This request has expired, so it can no longer take contributions.', 0, 'page-pay', false]);
  await evaluate(`submitContribution()`); await sleep(800);
  check('a gift calls contribute() with the details', (await calls('rpc contribute')).pop(), { p_need_id: 2, p_amount: 25, p_method: 'momo', p_anonymous: false });
  check('totals come back from the database', await evaluate(`[AppState.needs[1].amount, AppState.needs[1].donors]`), [345, 4]);
  check('then the activity page shows it', [await evaluate(`AppState.currentPage`), await log()], ['page-activity', 1]);
  await evaluate(`window.__fail['rpc contribute'] = { code: '42883', message: 'function public.contribute does not exist' }`);
  await payFor(2); await setValue('momo-number', '0240000000'); await evaluate(`submitContribution()`); await sleep(300);
  check('unexpected errors get a plain message', await lastToast(), 'Your contribution could not be recorded. Please try again.');
});

await test('supabase: giving anonymously', async () => {
  await loadRemote();
  await payFor(1); await setValue('momo-number', '0240000000'); await setValue('custom-amount', '20');
  check('the option is off by default and labelled', [await evaluate(`document.getElementById('pay-anonymous').checked`),
    await evaluate(`document.querySelector('label.anon-toggle strong').textContent`)], [false, 'Hide my name']);
  await evaluate(`document.getElementById('pay-anonymous').click(); submitContribution()`); await sleep(800);
  check('it is sent with the gift', (await calls('rpc contribute')).pop(), { p_need_id: 2, p_amount: 20, p_method: 'momo', p_anonymous: true });
  check('and the card shows the gift as Anonymous', await evaluate(`AppState.needs[1].recentDonors[0].name`), 'Anonymous');
  await payFor(2); await setValue('momo-number', '0240000000'); await setValue('custom-amount', '10');
  await evaluate(`document.getElementById('pay-anonymous').checked = false; submitContribution()`); await sleep(800);
  check('a named gift sends false', (await calls('rpc contribute')).pop().p_anonymous, false);
});

await test('supabase: someone else gives while the pay page is open', async () => {
  await loadRemote();
  await evaluate(`__db.needs[2].amount_raised = '460'`);
  await payFor(2); await sleep(300);
  check('opening the pay page shows what is still needed now',
    [await evaluate(`document.getElementById('amount-hint').textContent`), await evaluate(`document.getElementById('pay-mini-rem').textContent`)],
    ['This request needs GH₵ 440 more.', 'GH₵ 440 to go']);
  await evaluate(`__db.needs[2].amount_raised = '480'; __db.needs[2].donor_count = 4`);
  await setValue('momo-number', '0240000000'); await setValue('custom-amount', '440');
  await evaluate(`submitContribution()`); await sleep(500);
  check('paying the old remainder is refused, and the page catches up instead of contradicting itself',
    [await lastToast(), await evaluate(`document.getElementById('amount-hint').textContent`), await evaluate(`document.getElementById('pay-mini-donors').textContent`),
     await evaluate(`AppState.currentPage`), await log()],
    ['Someone else just gave to this request, so it now needs GH₵ 420 more. Choose your amount again.', 'This request needs GH₵ 420 more.', '4 donors', 'page-pay', 0]);
  await setValue('custom-amount', '420'); await evaluate(`submitContribution()`); await sleep(800);
  check('the new remainder goes through', [(await calls('rpc contribute')).pop().p_amount, await evaluate(`AppState.needs[2].amount`)], [420, 900]);
});

await test('supabase: contributed view and profile', async () => {
  await loadRemote();
  const count = () => evaluate(`document.querySelector('[data-count-for=contributed]').textContent`);
  check('nothing given yet', await count(), '0');
  await evaluate(`document.querySelector('.chip[data-filter=contributed]').click()`); await sleep(200);
  check('empty view explains itself', await evaluate(`document.querySelector('#no-cards-state h3').textContent`), 'No contributions yet');

  await payFor(1); await setValue('momo-number', '0240000000'); await setValue('custom-amount', '25');
  await evaluate(`submitContribution()`); await sleep(800);
  await evaluate(`setFilter('all'); navigate('page-discover', { onEnter: renderDiscover })`); await sleep(200);
  check('a given-to request leaves the feed', await evaluate(`discoverList().some(n => n.id === 2)`), false);
  check('and is counted under Contributed', [await count(), await evaluate(`document.querySelector('.chip[data-filter=contributed]').textContent`)], ['1', 'Contributed (1)']);

  await evaluate(`document.querySelector('.filter-item[data-filter=contributed]').click()`); await sleep(200);
  check('Contributed shows it again', await cardTitle(), 'Remote electricity bill');
  check('with what you gave', await evaluate(`document.querySelector('.verif-pill-given')?.textContent`), '💚 You gave GH₵ 25');
  check('Save is hidden and Contribute becomes Give again', [await evaluate(`document.getElementById('btn-save').hidden`),
    await evaluate(`document.getElementById('btn-contribute').textContent`), await evaluate(`[...document.querySelectorAll('.save-hint')].every(el => el.hidden)`)], [true, 'Give again', true]);
  await space(); await sleep(ANIM + 100);
  check('Space does not save it', [await evaluate(`AppState.saved`), await cardTitle()], [[3], 'Remote electricity bill']);
  await left(); await sleep(ANIM + 100);
  check('skipping moves on without storing a skip', [await evaluate(`document.querySelector('#no-cards-state h3').textContent`), (await calls('insert skipped_needs')).length],
    ["That's everything you've given to", 0]);
  await evaluate(`document.getElementById('btn-undo').click()`); await sleep(200);
  check('undo brings it back', await cardTitle(), 'Remote electricity bill');
  await evaluate(`setFilter('all'); renderDiscover()`); await sleep(100);
  check('leaving the view restores Save', await evaluate(`document.getElementById('btn-save').hidden`), false);

  await evaluate(`document.querySelector('#page-discover .avatar').click()`); await sleep(200);
  check('the avatar opens the profile', await evaluate(`AppState.currentPage`), 'page-profile');
  check('profile shows who is signed in', [await evaluate(`document.getElementById('profile-name').textContent`),
    await evaluate(`document.getElementById('profile-email').textContent`), await evaluate(`document.getElementById('profile-avatar').textContent`)],
    ['Kofi Asante', 'kofi@example.com', 'KA']);
  check('and their impact', await evaluate(`[...document.querySelectorAll('#profile-stats .stat-value')].map(e => e.textContent)`), ['GH₵ 25', '1', '1', '0']);
  check('with a way to post a first need', await evaluate(`document.querySelector('#profile-requests .profile-empty p').textContent`), "You haven't posted a need yet.");
  await evaluate(`document.querySelector('#page-profile .back-btn').click()`); await sleep(200);
  check('back returns to Discover', await evaluate(`AppState.currentPage`), 'page-discover');
});

/* Fill in Post a need: everything required, plus any overrides ({ field: value }, null leaves a field empty) */
const fillPostForm = (overrides = {}, { doc = true, idPhoto = true } = {}) => evaluate(`(() => {
  const f = document.getElementById('post-form');
  const values = Object.assign({ need_title: 'Bus fare', amount: '120', story: 'Interview in Accra.', id_type: 'ghana_card',
    id_number: 'GHA-123456789-0', payee_type: 'vendor', payee_name: 'STC Coaches', payee_phone: '024 123-4567', payee_reference: 'Ticket 88' },
    ${JSON.stringify(overrides)});
  for (const [k, v] of Object.entries(values)) f[k].value = v ?? '';
  const file = (name, type) => { const dt = new DataTransfer(); dt.items.add(new File(['x'], name, { type })); return dt.files; };
  if (${doc}) document.getElementById('proof-file').files = file('ticket quote.pdf', 'application/pdf');
  if (${idPhoto}) document.getElementById('id-photo').files = file('my card.jpg', 'image/jpeg');
  f.requestSubmit();
})()`);

await test('supabase: posting', async () => {
  await loadRemote();
  await evaluate(`navigate('page-post', { onEnter: initPostNeed })`); await sleep(200);
  await fillPostForm({}, { idPhoto: false }); await sleep(300);
  check('no ID photo: says so, at the field, and uploads nothing',
    [await lastToast(), await evaluate(`document.activeElement.id`), (await calls('upload proofs')).length], ['Add a photo of your ID.', 'id-photo', 0]);
  await fillPostForm({ payee_phone: 'call me' }); await sleep(300);
  check('a payee phone is needed', [await lastToast(), await evaluate(`document.activeElement.id`)],
    ['Enter a phone number for whoever should be paid, like 024 123 4567.', 'payee-phone']);

  await evaluate(`window.__fail['rpc post_need'] = { code: 'P0001', message: 'Add a photo of your ID.' }`);
  await fillPostForm(); await sleep(800);
  check('if saving fails, the uploads are removed', [await lastToast(), (await calls('remove proofs'))[0]?.length], ['Add a photo of your ID.', 2]);

  await fillPostForm(); await sleep(1000);
  const [idUpload, docUpload] = (await calls('upload proofs')).slice(-2);
  check('the ID photo and document go in the user\'s folder', [idUpload.path.startsWith('user-1/id-'), idUpload.path.endsWith('-my_card.jpg'),
    docUpload.path.startsWith('user-1/doc-'), docUpload.path.endsWith('-ticket_quote.pdf'), docUpload.type], [true, true, true, true, 'application/pdf']);
  const post = (await calls('rpc post_need')).pop();
  check('the need is saved with its document, ID and payee together',
    [post.p_title, post.p_goal, post.p_proof_path === docUpload.path, post.p_proof_name, post.p_id_type, post.p_id_number, post.p_id_photo_path === idUpload.path,
     post.p_payee_type, post.p_payee_name, post.p_payee_phone, post.p_payee_reference],
    ['Bus fare', 120, true, 'ticket quote.pdf', 'ghana_card', 'GHA-123456789-0', true, 'vendor', 'STC Coaches', '0241234567', 'Ticket 88']);
  check('the poster sees it first, with their own download', [await cardTitle(), await evaluate(`!!document.querySelector('[data-action=download-own]')`)], ['Bus fare', true]);
  await evaluate(`document.querySelector('[data-action=download-own]').click()`); await sleep(200);
  check('downloading uses a short-lived link', (await calls('sign proofs'))[0], docUpload.path);
  check('donors never get the private details', await evaluate(`'details' in AppState.needs.find(n => n.title === 'Bus fare')`), false);
  check('with no deadline given, none is sent or shown', [post.p_deadline, await evaluate(`document.querySelector('.need-card .meta').textContent.includes('Needed by')`)], [null, false]);

  await evaluate(`navigate('page-post', { onEnter: initPostNeed })`); await sleep(150);
  const inDays = n => `(() => { const d = new Date(); d.setDate(d.getDate() + ${n}); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })()`;
  await fillPostForm({ deadline: await evaluate(inDays(-1)) }); await sleep(300);
  check('a past deadline is refused at the field', [await lastToast(), await evaluate(`document.activeElement.id`)],
    ['Choose a deadline between today and two years from now, or leave it empty.', 'need-deadline']);
  const due = await evaluate(inDays(20));
  await fillPostForm({ need_title: 'Exam fee', deadline: due }); await sleep(1000);
  check('a deadline is saved', (await calls('rpc post_need')).pop().p_deadline, due);
  check('and shown on the card', await evaluate(`[document.querySelector('.need-card h3').textContent,
    /Needed by [A-Z][a-z]{2} [0-9]{1,2}, [0-9]{4}/.test(document.querySelector('.need-card .meta').textContent)]`), ['Exam fee', true]);
  check('the picker offers today to two years ahead', await evaluate(`[document.getElementById('need-deadline').min === ${inDays(0)}, document.getElementById('need-deadline').max.slice(0, 4) === String(new Date().getFullYear() + 2)]`), [true, true]);
});

await test('post a need: suggestions and privacy', async () => {
  await load();
  await evaluate(`navigate('page-post', { onEnter: initPostNeed })`); await sleep(150);
  const pick = (id, value) => evaluate(`(() => { const e = document.getElementById('${id}'); e.value = '${value}'; e.dispatchEvent(new Event('change')); })()`);
  await pick('need-category', 'Health');
  check('the category suggests who gets paid', await evaluate(`document.getElementById('payee-type').value`), 'hospital');
  await pick('payee-type', 'other'); await pick('need-category', 'Rent');
  check('but never overrides the poster\'s choice', await evaluate(`document.getElementById('payee-type').value`), 'other');
  check('both private sections say donors never see them',
    await evaluate(`[...document.querySelectorAll('#post-form .form-section .form-hint')].map(p => /donors (never|don't)/i.test(p.textContent))`), [true, true]);
  check('every new field has a label', await evaluate(`['need-deadline', 'id-type', 'id-number', 'id-photo', 'payee-type', 'payee-name', 'payee-phone', 'payee-reference'].every(id => document.querySelector('label[for=' + id + ']'))`), true);
});

await test('supabase: signing in and out', async () => {
  await loadRemote({ signedIn: false });
  check('no session: landing page', await evaluate(`AppState.currentPage`), 'page-landing');
  await evaluate(`openModal('modal-login'); document.getElementById('login-email').value = 'kofi@example.com'; document.getElementById('login-password').value = 'wrong'; document.getElementById('login-form').requestSubmit()`);
  await sleep(300);
  check('a wrong password is explained', [await lastToast(), await evaluate(`AppState.currentPage`)], ['Invalid login credentials', 'page-landing']);
  await evaluate(`document.getElementById('login-password').value = 'correct-horse'; document.getElementById('login-form').requestSubmit()`);
  await sleep(600);
  check('the right one opens the app with their data', [await evaluate(`AppState.currentPage`), await evaluate(`AppState.saved`)], ['page-discover', [3]]);

  await evaluate(`document.getElementById('desktop-avatar').click()`); await sleep(200);
  check('the avatar opens the profile, not log out', [await evaluate(`AppState.currentPage`), (await calls('auth signOut')).length], ['page-profile', 0]);
  await evaluate(`document.getElementById('btn-logout').click()`); await sleep(300);
  check('logging out ends the session and clears data', [(await calls('auth signOut')).length, await evaluate(`AppState.currentPage`), await evaluate(`AppState.needs.length`)], [1, 'page-landing', 0]);

  await evaluate(`openModal('modal-register'); const f = document.getElementById('register-form');
    f.fullname.value = 'Esi Owusu'; f.email.value = 'esi@example.com'; f.password.value = 'longenough'; f.requestSubmit()`);
  await sleep(400);
  check('sign-up sends name and role', (await calls('auth signUp'))[0], { email: 'esi@example.com', meta: { full_name: 'Esi Owusu', role: 'seeker' } });
  check('then asks them to confirm their email', [await evaluate(`document.getElementById('modal-login').classList.contains('open')`),
    await evaluate(`document.getElementById('login-email').value`), /Check your email/.test(await lastToast())], [true, 'esi@example.com', true]);
});

/* ---------- Files ---------- */
await test('assets', async () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const missing = [...html.matchAll(/(?:src|href|poster)="((?:assets|css|js)\/[^"]+)"/g)].map(m => m[1])
    .filter(p => !fs.existsSync(path.join(root, p)));
  check('every local file the page uses exists', missing, []);
});

/* ---------- Trust Team review ---------- */
const reviewItems = () => evaluate(`[...document.querySelectorAll('#review-list .review-item h3')].map(h => h.textContent)`);
const reviewCounts = () => evaluate(`[...document.querySelectorAll('[data-review-filter]')].map(t => t.textContent.replace(/\\s+/g, ' ').trim())`);
const reviewItem = title => `[...document.querySelectorAll('#review-list .review-item')].find(el => el.querySelector('h3').textContent === ${JSON.stringify(title)})`;
const tick = (title, key) => evaluate(`${reviewItem(title)}.querySelector('[data-check=${key}]').click()`);
const reviewButton = (title, status) => `${reviewItem(title)}.querySelector('[data-review-status=${status}]')`;

await test('trust team: who sees the page', async () => {
  await load();
  await evaluate(`updateAvatar()`);
  check('others have no Review link or profile section',
    await evaluate(`[document.getElementById('dnav-review').getClientRects().length, document.getElementById('profile-trust').hidden]`), [0, true]);
  await evaluate(`navigate('page-review', { onEnter: renderReview })`); await sleep(200);
  check('and the page turns them away', await evaluate(`document.getElementById('review-list').textContent.trim()`), 'This page is for the SwipeHelp Trust Team.');
  check('without the tabs', await evaluate(`document.getElementById('review-tabs').hidden`), true);

  await evaluate(`AppState.user.isTrustTeam = true; updateAvatar()`);
  check('the Trust Team gets both', await evaluate(`[document.getElementById('dnav-review').getClientRects().length > 0, document.getElementById('profile-trust').hidden]`), [true, false]);
  await evaluate(`navigate('page-profile', { onEnter: renderProfile })`); await sleep(100);
  await evaluate(`document.querySelector('#profile-trust [data-nav=page-review]').click()`); await sleep(200);
  check('the profile button opens the queue', await evaluate(`AppState.currentPage`), 'page-review');
  check('logging out hides them again', await evaluate(`leaveApp(); document.getElementById('dnav-review').hidden`), true);
});

await test('trust team: reviewing in demo mode', async () => {
  await load();
  await evaluate(`Object.assign(AppState.user, { id: 'reviewer-1', isTrustTeam: true }); navigate('page-review', { onEnter: renderReview })`); await sleep(200);
  check('opens on the shared pending queue; nothing decided by this reviewer yet', [await reviewCounts(), await reviewItems()],
    [['Pending (1)', 'To pay out (0)', 'Reported (0)', 'Verified (0)', 'Rejected (0)', 'Paid out (0)'], ['Rent for December']]);
  const ticks = () => evaluate(`[...${reviewItem('Rent for December')}.querySelectorAll('[data-check]')].map(c => c.checked)`);
  check('shows the checks done so far', await ticks(), [true, false, false]);
  check('Verify waits for all three', [await evaluate(`${reviewButton('Rent for December', 'verified')}.disabled`),
    await evaluate(`${reviewItem('Rent for December')}.querySelector('.review-hint').textContent`)], [true, 'Tick all three checks to verify.']);

  await tick('Rent for December', 'document'); await sleep(100);
  check('ticking keeps focus on the box', await evaluate(`document.activeElement.dataset.check`), 'document');
  check('and updates the card in the feed', await evaluate(`AppState.needs.find(n => n.title === 'Rent for December').checks`), { identity: true, document: true, payee: false });
  await tick('Rent for December', 'payee'); await sleep(100);
  check('all three ticked: Verify is ready', [await evaluate(`${reviewButton('Rent for December', 'verified')}.disabled`),
    await evaluate(`!!${reviewItem('Rent for December')}.querySelector('.review-hint')`)], [false, false]);

  await evaluate(`${reviewItem('Rent for December')}.querySelector('.review-note').value = 'Lease confirmed with the landlord.'; ${reviewItem('Rent for December')}.querySelector('.review-note').dispatchEvent(new Event('input'))`);
  await evaluate(`${reviewButton('Rent for December', 'verified')}.click()`); await sleep(200);
  check('verifying moves it out of the queue', [await lastToast(), await evaluate(`document.querySelector('.review-empty').textContent`)],
    ['Marked verified.', 'Nothing is waiting for review.']);
  check('the feed card now shows it verified, with the note',
    await evaluate(`(() => { const n = AppState.needs.find(n => n.title === 'Rent for December'); return [n.verified, n.verifiedBy, n.verifiedHow]; })()`),
    [true, 'SwipeHelp Trust Team', 'Lease confirmed with the landlord.']);

  await evaluate(`document.querySelector('[data-review-filter=verified]').click()`); await sleep(100);
  check('Verified lists it', [await reviewCounts(), await reviewItems()],
    [['Pending (0)', 'To pay out (0)', 'Reported (0)', 'Verified (1)', 'Rejected (0)', 'Paid out (0)'], ['Rent for December']]);
  await evaluate(`AppState.user.id = 'reviewer-2'; drawReviewList()`);
  check('another reviewer does not see it at all', [await reviewCounts(), await reviewItems()],
    [['Pending (0)', 'To pay out (0)', 'Reported (0)', 'Verified (0)', 'Rejected (0)', 'Paid out (0)'], []]);
  await evaluate(`AppState.user.id = 'reviewer-1'; drawReviewList()`);
  await tick('Rent for December', 'payee'); await sleep(100);
  check('unticking a check sends it back to pending', [await lastToast(), await evaluate(`AppState.needs.find(n => n.title === 'Rent for December').verified`)],
    ['Back to pending: a check was unticked.', false]);
  check('with the tab empty, focus moves to the tab', await evaluate(`document.activeElement.matches('[data-review-filter][aria-pressed=true]')`), true);

  await evaluate(`document.querySelector('[data-review-filter=pending]').click()`); await sleep(100);
  await evaluate(`${reviewItem('Rent for December')}.querySelector('.review-note').value = ''`);
  await evaluate(`${reviewButton('Rent for December', 'rejected')}.click()`); await sleep(100);
  check('rejecting needs a reason', [await lastToast(), await evaluate(`document.activeElement.classList.contains('review-note')`)],
    ['Add a note saying why before rejecting.', true]);
  await evaluate(`document.activeElement.value = 'Landlord could not be reached.'`);
  await evaluate(`${reviewButton('Rent for December', 'rejected')}.click()`); await sleep(100);
  check('a rejected request leaves the feed', [await lastToast(), await evaluate(`AppState.needs.some(n => n.title === 'Rent for December')`)],
    ['Rejected. It no longer shows in the feed.', false]);
  await evaluate(`document.querySelector('[data-review-filter=rejected]').click()`); await sleep(100);
  check('and is listed under Rejected', [await reviewCounts(), await reviewItems()],
    [['Pending (0)', 'To pay out (0)', 'Reported (0)', 'Verified (0)', 'Rejected (1)', 'Paid out (0)'], ['Rent for December']]);
  await evaluate(`${reviewButton('Rent for December', 'pending')}.click()`); await sleep(100);
  check('back to pending returns it to the feed', await evaluate(`AppState.needs.some(n => n.title === 'Rent for December')`), true);
  await evaluate(`navigate('page-review', { onEnter: renderReview })`); await sleep(100);
  check('and reopening the page keeps every request', await reviewCounts(), ['Pending (1)', 'To pay out (0)', 'Reported (0)', 'Verified (0)', 'Rejected (0)', 'Paid out (0)']);
});

await test('trust team: page fits', async () => {
  for (const w of [320, 1440]) {
    await load(w);
    await evaluate(`AppState.user.isTrustTeam = true; navigate('page-review', { onEnter: renderReview }); AppState.reviewFilter = 'pending'; drawReviewList()`); await sleep(200);
    check(`review ${w}px fits`, await evaluate(`document.documentElement.scrollWidth <= ${w}`), true);
  }
});

await test('supabase: trust team review', async () => {
  await loadRemote();
  check('ordinary users get no Review link', await evaluate(`[AppState.user.isTrustTeam, document.getElementById('dnav-review').hidden]`), [false, true]);

  await loadRemote({ trustTeam: true });
  check('the profile says who is on the Trust Team', await evaluate(`[AppState.user.isTrustTeam, document.getElementById('dnav-review').hidden]`), [true, false]);
  await evaluate(`document.getElementById('dnav-review').click()`); await sleep(400);
  check('the queue loads, with the requests this reviewer decided', await reviewCounts(), ['Pending (1)', 'To pay out (1)', 'Reported (1)', 'Verified (0)', 'Rejected (1)', 'Paid out (0)']);
  check('with the poster\'s full name', await evaluate(`${reviewItem('Remote pending rent')}.querySelector('.meta').textContent.split(' · ')[0]`), 'Yaw Kwarteng (shown as Yaw K.)');
  check('and the ID and payee to check against', await evaluate(`[...${reviewItem('Remote pending rent')}.querySelectorAll('.review-details dd')].map(d => d.textContent)`),
    ['Ghana Card · GHA-725-0', 'Landlord: Mr Owusu · 0241234567 · Ref: Room 4']);
  await evaluate(`${reviewItem('Remote pending rent')}.querySelector('[data-review-id-photo]').click()`); await sleep(200);
  check('the ID photo opens through a short-lived link', (await calls('sign proofs')).pop(), 'poster-1/id-card.jpg');
  check('older requests say they have no details', await evaluate(`(() => { document.querySelector('[data-review-filter=rejected]').click();
    const t = ${reviewItem('Remote rejected bill')}.querySelector('.review-details').textContent; document.querySelector('[data-review-filter=pending]').click(); return t.startsWith('No ID or payee details'); })()`), true);

  await evaluate(`${reviewItem('Remote pending rent')}.querySelector('[data-review-download]').click()`); await sleep(200);
  check('the document opens through a short-lived link', (await calls('sign proofs')).pop(), 'poster-1/lease.pdf');

  await evaluate(`window.__fail['rpc set_need_checks'] = { message: 'boom' }`);
  await tick('Remote pending rent', 'identity'); await sleep(200);
  check('a failed save unticks the box and says so', [await evaluate(`${reviewItem('Remote pending rent')}.querySelector('[data-check=identity]').checked`), await lastToast()],
    [false, 'Could not save that check. Please try again.']);

  for (const k of ['identity', 'document', 'payee']) { await tick('Remote pending rent', k); await sleep(150); }
  check('each tick is saved on its own', (await calls('rpc set_need_checks')).slice(-3),
    [{ p_need_id: 4, p_identity: true, p_document: null, p_payee: null },
     { p_need_id: 4, p_identity: null, p_document: true, p_payee: null },
     { p_need_id: 4, p_identity: null, p_document: null, p_payee: true }]);
  await evaluate(`${reviewButton('Remote pending rent', 'verified')}.click()`); await sleep(300);
  check('verifying is saved with the note', (await calls('rpc set_need_verification')).pop(), { p_need_id: 4, p_status: 'verified', p_note: null });
  check('and the database agrees', await evaluate(`__db.needs.find(n => n.id === 4).verification_status`), 'verified');
  check('the feed shows it verified', await evaluate(`AppState.needs.find(n => n.id === 4).verified`), true);
  check('and it moves to Verified by me', await reviewCounts(), ['Pending (0)', 'To pay out (1)', 'Reported (1)', 'Verified (1)', 'Rejected (1)', 'Paid out (0)']);
  await evaluate(`__db.need_reviews.find(r => r.need_id === 4).reviewer_id = 'someone-else'; renderReview()`); await sleep(300);
  check('a request another reviewer decided is not listed', await reviewCounts(), ['Pending (0)', 'To pay out (1)', 'Reported (1)', 'Verified (0)', 'Rejected (1)', 'Paid out (0)']);

  await evaluate(`document.querySelector('[data-review-filter=rejected]').click()`); await sleep(100);
  await evaluate(`${reviewButton('Remote rejected bill', 'pending')}.click()`); await sleep(300);
  check('a request brought back from Rejected joins the feed', await evaluate(`AppState.needs.some(n => n.id === 5)`), true);
  check('with no document, its document check stays off', await evaluate(`(() => { document.querySelector('[data-review-filter=pending]').click(); return ${reviewItem('Remote rejected bill')}.querySelector('[data-check=document]').disabled; })()`), true);
});

await test('trust team: reviewer mode', async () => {
  await load();
  await evaluate(`AppState.user.isTrustTeam = true; navigate('page-review', { onEnter: renderReview })`); await sleep(200);
  const visibleLinks = () => evaluate(`[...document.querySelectorAll('.desktop-nav .nav-links a, .desktop-nav .nav-post-btn')].filter(a => a.getClientRects().length).map(a => a.textContent.trim())`);
  check('the top bar offers only the review queue', await visibleLinks(), ['Review queue']);
  check('and says this is the Trust Team', [await evaluate(`document.body.classList.contains('role-reviewer')`),
    await evaluate(`document.querySelector('.desktop-nav .staff-tag').getClientRects().length > 0`)], [true, true]);
  check('it looks different from the donor app', await evaluate(`getComputedStyle(document.querySelector('.desktop-nav')).backgroundColor`), 'rgb(18, 36, 27)');
  for (const page of ['page-discover', 'page-post', 'page-activity', 'page-pay']) {
    await evaluate(`navigate('${page}')`); await sleep(100);
    check(`${page.replace('page-', '')} sends a reviewer to the queue`, await evaluate(`AppState.currentPage`), 'page-review');
  }
  await evaluate(`document.querySelector('.desktop-nav .nav-logo').click()`); await sleep(100);
  check('so does the logo', [await evaluate(`AppState.currentPage`), await evaluate(`document.querySelector('.desktop-nav .nav-logo').getAttribute('aria-label')`)],
    ['page-review', 'SwipeHelp, go to the review queue']);

  await evaluate(`document.getElementById('desktop-avatar').click()`); await sleep(200);
  check('the profile shows review work, not giving',
    [await evaluate(`document.getElementById('profile-role').textContent`), await evaluate(`[...document.querySelectorAll('#profile-stats .stat-label')].map(l => l.textContent)`),
     await evaluate(`[...document.querySelectorAll('#profile-stats .stat-value')].map(l => l.textContent)`), await evaluate(`document.getElementById('profile-requests-section').hidden`)],
    ['Trust Team reviewer', ['Waiting for review', 'Verified by you', 'Rejected by you', 'Paid out by you'], ['1', '0', '0', '0'], true]);
  await evaluate(`document.querySelector('#page-profile .desktop-page-header .back-btn').click()`); await sleep(100);
  check('and Back returns to the queue', await evaluate(`AppState.currentPage`), 'page-review');

  await load(390);
  await evaluate(`AppState.user.isTrustTeam = true; navigate('page-review', { onEnter: renderReview })`); await sleep(200);
  check('on a phone the queue is home: no back button, avatar opens the profile',
    [await evaluate(`!!document.querySelector('#page-review .topbar .back-btn')`), await evaluate(`document.querySelector('#page-review .topbar h2').textContent.replace(/\\s+/g, ' ').trim()`)],
    [false, 'Review queue Trust Team']);
  await evaluate(`document.querySelector('#page-review .topbar .avatar').click()`); await sleep(200);
  check('which it does', await evaluate(`AppState.currentPage`), 'page-profile');

  await evaluate(`leaveApp()`);
  check('logging out leaves reviewer mode', await evaluate(`document.body.classList.contains('role-reviewer')`), false);
  await evaluate(`enterApp({ id: 'd', name: 'Donor D', initials: 'DD', role: 'donor' })`); await sleep(200);
  check('the next donor gets the normal app',
    [await evaluate(`AppState.currentPage`), await evaluate(`document.getElementById('dnav-review').hidden`), await evaluate(`document.getElementById('profile-requests-section').hidden`)],
    ['page-discover', true, false]);
});

await test('supabase: a reviewer signs in to the queue', async () => {
  await loadRemote({ trustTeam: true });
  check('a Trust Team login opens the review queue', await evaluate(`AppState.currentPage`), 'page-review');
});

/* ---------- My Activity by account type ---------- */
const activityTitle = () => evaluate(`document.querySelector('.activity-desktop-header [data-activity-title]').textContent`);
const statLabels = () => evaluate(`[...document.querySelectorAll('#activity-stats .stat-label')].map(e => e.textContent)`);
const sectionTitles = () => evaluate(`[...document.querySelectorAll('#activity-list .section-title')].map(e => e.textContent)`);

await test('my activity: someone who needs help', async () => {
  await load();
  await evaluate(`enterApp({ id: 's1', name: 'Ama Mensah', email: 'ama@example.com', initials: 'AM', role: 'seeker' })`); await sleep(150);
  await evaluate(`navigate('page-activity', { onEnter: renderActivity })`); await sleep(150);
  check('no requests yet: says so and offers to post one', [await activityTitle(), await evaluate(`document.querySelector('#activity-list .empty-state h3').textContent`)],
    ['My Requests', 'No requests yet']);
  await evaluate(`document.querySelector('[data-activity-post]').click()`); await sleep(150);
  check('the button opens Post a need', await evaluate(`AppState.currentPage`), 'page-post');

  await evaluate(`(async () => { AppState.needs.unshift(await Backend.postNeed({ title: 'Bus fare', category: 'Other', goal: 120, story: 'To an interview.', details: { idType: 'passport', idNumber: 'P123456', payeeType: 'vendor', payeeName: 'STC', payeePhone: '0241234567' } }, AppState.user)); })()`);
  await evaluate(`navigate('page-activity', { onEnter: renderActivity })`); await sleep(150);
  check('a posted request shows up to follow', [await statLabels(), await sectionTitles(),
    await evaluate(`[...document.querySelectorAll('.request-track h3')].map(e => e.textContent)`)],
    [['Requests posted', 'Raised so far', 'Donors', 'Verified'], ['Your requests'], ['Bus fare']]);
  check('with where it stands and which checks are done',
    [await evaluate(`document.querySelector('.request-track .review-status').textContent`), await evaluate(`document.querySelectorAll('.request-track .check-chip').length`),
     await evaluate(`document.querySelector('.request-track .request-stage').textContent.startsWith('The Trust Team is checking your request.')`)],
    ['Pending review', 3, true]);
  check('the profile lists it too', await evaluate(`(renderProfile(), document.querySelector('#profile-requests .act-sub').textContent.split(' · ')[0])`), 'Pending review');

  await evaluate(`AppState.myRequests = [{ ...AppState.needs[0], id: 77, title: 'Old request', status: 'rejected', verified: false, verifiedHow: 'The invoice was unreadable.', createdAt: 1 }]; renderActivity()`);
  check('a rejected request explains why', await evaluate(`(() => { const t = [...document.querySelectorAll('.request-track')].find(e => e.querySelector('h3').textContent === 'Old request'); return [t.querySelector('.review-status').textContent, t.querySelector('.request-note').textContent]; })()`),
    ['Not approved', 'Reason: The invoice was unreadable.']);
  const oldTrack = `[...document.querySelectorAll('.request-track')].find(e => e.querySelector('h3').textContent === 'Old request')`;
  check('and offers to fix and resubmit it', await evaluate(`${oldTrack}.querySelector('[data-resubmit]').textContent`), 'Fix and resubmit');
  await evaluate(`AppState.myRequests[0].resubmits = 3; renderActivity()`);
  check('until it has been resubmitted three times', [await evaluate(`!!${oldTrack}.querySelector('[data-resubmit]')`),
    await evaluate(`${oldTrack}.querySelector('.request-stage').textContent.includes('resubmitted three times')`)], [false, true]);
  await evaluate(`AppState.addToActivity({ type: 'donation', needId: 1, title: 'School fees', name: 'Ama M.', amount: 10 }); renderActivity()`);
  check('gifts they made are listed after their requests', await sectionTitles(), ['Your requests', 'Your contributions']);
});

await test('my activity: someone who wants to help', async () => {
  await load();
  await evaluate(`enterApp({ id: 'd1', name: 'Kofi Asante', initials: 'KA', role: 'donor' }); navigate('page-activity', { onEnter: renderActivity })`); await sleep(150);
  check('shows their impact', [await activityTitle(), await statLabels(), await sectionTitles()],
    ['My Impact', ['Total given', 'Lives helped'], ['Recent contributions']]);
});

await test('supabase: following your own requests', async () => {
  await loadRemote();
  await evaluate(`__db.needs.push({ ...__db.needs[0], id: 9, owner_id: 'user-1', title: 'My rejected request', verification_status: 'rejected', verification_note: 'Invoice unreadable.' }); AppState.user.role = 'seeker'; loadAppData()`); await sleep(300);
  check('your own requests are loaded, rejected ones included', (await calls('select needs')).some(f => JSON.stringify(f) === JSON.stringify([['eq', 'owner_id', 'user-1']])), true);
  await evaluate(`navigate('page-activity', { onEnter: renderActivity })`); await sleep(150);
  check('and shown with the reason', await evaluate(`[document.querySelector('.request-track h3').textContent, document.querySelector('.request-track .request-note').textContent]`),
    ['My rejected request', 'Reason: Invoice unreadable.']);
  check('a rejected request stays out of the feed', await evaluate(`AppState.needs.some(n => n.id === 9)`), false);
});


/* ---------- Payouts ---------- */
const attach = (selector, name, type = 'application/pdf') => evaluate(`(() => { const dt = new DataTransfer();
  dt.items.add(new File(['x'], ${JSON.stringify(name)}, { type: ${JSON.stringify(type)} })); document.querySelector(${JSON.stringify(selector)}).files = dt.files; })()`);

await test('trust team: paying out in demo mode', async () => {
  await load();
  const title = await evaluate(`AppState.needs[1].title`);
  await evaluate(`Object.assign(AppState.user, { id: 'reviewer-1', isTrustTeam: true }); AppState.needs[1].amount = AppState.needs[1].goal;
    navigate('page-review', { onEnter: renderReview })`); await sleep(200);
  check('a funded, verified request waits to be paid out', (await reviewCounts())[1], 'To pay out (1)');
  await evaluate(`document.querySelector('[data-review-filter=payout]').click()`); await sleep(100);
  check('listed with the amount to pay', [await reviewItems(), await evaluate(`${reviewItem(title)}.querySelector('.review-status').textContent`),
    await evaluate(`${reviewItem(title)}.querySelector('.payout-amount').textContent`)], [[title], 'Ready to pay', 'Pay GH₵ 480 to:']);
  const form = `${reviewItem(title)}.querySelector('.payout-form')`;
  await evaluate(`${form}.requestSubmit()`); await sleep(100);
  check('who was paid is required', [await lastToast(), await evaluate(`document.activeElement.name`)], ['Enter who was paid.', 'paid_to']);
  await evaluate(`${form}.paid_to.value = 'ECG Accra East'; ${form}.reference.value = 'MP241209'; ${form}.requestSubmit()`); await sleep(100);
  check('and a receipt', [await lastToast(), await evaluate(`document.activeElement.name`)], ['Attach the payment receipt.', 'receipt']);
  await evaluate(`(() => { const dt = new DataTransfer(); dt.items.add(new File(['x'], 'ecg receipt.pdf', { type: 'application/pdf' })); ${form}.receipt.files = dt.files; ${form}.requestSubmit(); })()`);
  await sleep(200);
  check('recording it moves it to Paid out', [await lastToast(), (await reviewCounts())[1], (await reviewCounts())[5]],
    ['Payout recorded. Everyone who gave can now see the receipt.', 'To pay out (0)', 'Paid out (1)']);
  await evaluate(`document.querySelector('[data-review-filter=paid]').click()`); await sleep(100);
  check('where it shows the payout and its receipt, and the review is final',
    [await evaluate(`${reviewItem(title)}.querySelector('.review-status').textContent`),
     await evaluate(`${reviewItem(title)}.querySelector('.payout-summary p').textContent.startsWith('GH₵ 480 paid to ECG Accra East on ')`),
     await evaluate(`${reviewItem(title)}.querySelector('.payout-summary a').getAttribute('download')`),
     await evaluate(`${reviewItem(title)}.querySelectorAll('[data-check], [data-review-status]').length`)],
    ['Paid out', true, 'ecg receipt.pdf', 0]);
  check('donors can no longer give to it', await evaluate(`contributeBlockedReason(AppState.needs[1])`),
    'This request has been paid out, so it can no longer take contributions.');
});

await test('supabase: paying out', async () => {
  await loadRemote({ trustTeam: true });
  await evaluate(`__db.need_resubmissions.push({ need_id: 4, rejection_reason: 'The ID photo was blurry.', reply: 'New photo attached.', created_at: new Date().toISOString() }); renderReview()`); await sleep(300);
  check('a resubmitted request shows why it was rejected and what the poster said',
    await evaluate(`[...${reviewItem('Remote pending rent')}.querySelectorAll('.review-resubmitted p')].map(p => p.textContent)`),
    ['Resubmitted after being rejected.', 'Reason given: “The ID photo was blurry.”', 'The poster says: “New photo attached.”']);

  await evaluate(`document.querySelector('[data-review-filter=payout]').click()`); await sleep(100);
  const form = `${reviewItem('Remote funded laptop')}.querySelector('.payout-form')`;
  check('the payee to pay is shown and filled in',
    [await evaluate(`[...${reviewItem('Remote funded laptop')}.querySelectorAll('.review-details dd')].pop().textContent`), await evaluate(`${form}.paid_to.value`)],
    ['Shop or supplier: Compu Ghana Ltd · 0302123456', 'Compu Ghana Ltd']);
  const pay = () => evaluate(`(() => { const dt = new DataTransfer(); dt.items.add(new File(['x'], 'receipt.pdf', { type: 'application/pdf' }));
    ${form}.reference.value = 'MP123456'; ${form}.receipt.files = dt.files; ${form}.requestSubmit(); })()`);

  await evaluate(`window.__fail['rpc record_payout'] = { code: 'P0001', message: 'This request has already been paid out.' }`);
  await pay(); await sleep(400);
  check('if recording fails, it says why and removes the receipt', [await lastToast(), (await calls('remove receipts')).length], ['This request has already been paid out.', 1]);

  await pay(); await sleep(400);
  const upload = (await calls('upload receipts')).pop();
  check('the receipt goes in the request\'s folder', [upload.path.startsWith('6/receipt-'), upload.path.endsWith('-receipt.pdf')], [true, true]);
  check('and the payout is recorded with it', (await calls('rpc record_payout')).pop(),
    { p_need_id: 6, p_paid_to: 'Compu Ghana Ltd', p_reference: 'MP123456', p_receipt_path: upload.path, p_receipt_name: 'receipt.pdf' });
  check('it moves to Paid out', [(await reviewCounts())[1], (await reviewCounts())[5]], ['To pay out (0)', 'Paid out (1)']);
  await evaluate(`document.querySelector('[data-review-filter=paid]').click()`); await sleep(100);
  await evaluate(`${reviewItem('Remote funded laptop')}.querySelector('[data-receipt]').click()`); await sleep(200);
  check('the receipt opens through a short-lived link', (await calls('sign receipts')).pop(), upload.path);
  await evaluate(`renderReview()`); await sleep(300);
  check('and is still there after reloading', [(await reviewCounts())[5], await evaluate(`${reviewItem('Remote funded laptop')}.querySelector('.review-status').textContent`)],
    ['Paid out (1)', 'Paid out']);
});

await test('supabase: donors and posters see where the money went', async () => {
  await loadRemote();
  await evaluate(`(() => {
    const at = new Date().toISOString();
    __db.contributions.push({ need_id: 2, donor_id: 'user-1', donor_name: 'Kofi A.', amount: '50', created_at: at });
    __db.needs.find(n => n.id === 2).paid_out_at = at;
    __db.needs.push({ ...__db.needs[0], id: 9, owner_id: 'user-1', title: 'My paid request', paid_out_at: at });
    __db.payouts.push({ need_id: 2, reviewer_id: 'r', amount: '480', paid_to: 'ECG Accra East', reference: 'MP1', receipt_path: '2/receipt-a.pdf', receipt_name: 'a.pdf', paid_at: at },
      { need_id: 9, reviewer_id: 'r', amount: '1450', paid_to: 'Accra Academy', reference: 'MP2', receipt_path: '9/receipt-b.pdf', receipt_name: 'b.pdf', paid_at: at });
    loadAppData();
  })()`); await sleep(400);
  check("payouts are loaded with the user's data", (await calls('select payouts')).length > 0, true);
  check('a paid-out request takes no more gifts', await evaluate(`contributeBlockedReason(AppState.needs.find(n => n.id === 2))`),
    'This request has been paid out, so it can no longer take contributions.');
  await evaluate(`navigate('page-activity', { onEnter: renderActivity })`); await sleep(150);
  check('a donor sees who was paid under their gift',
    await evaluate(`document.querySelector('#activity-list .activity-item .payout-summary p').textContent.startsWith('GH₵ 480 paid to ECG Accra East on ')`), true);
  await evaluate(`document.querySelector('#activity-list .activity-item [data-receipt]').click()`); await sleep(200);
  check('and can open the receipt', (await calls('sign receipts')).pop(), '2/receipt-a.pdf');

  await evaluate(`AppState.user.role = 'seeker'; renderActivity()`);
  const track = `[...document.querySelectorAll('.request-track')].find(e => e.querySelector('h3').textContent === 'My paid request')`;
  check('the poster sees it paid out, with the receipt',
    [await evaluate(`${track}.querySelector('.review-status').textContent`), await evaluate(`${track}.querySelector('.payout-summary p').textContent.startsWith('GH₵ 1,450 paid to Accra Academy')`),
     await evaluate(`!!${track}.querySelector('[data-receipt]')`)], ['Paid out', true, true]);
});

await test('supabase: fixing a rejected request', async () => {
  await loadRemote();
  await evaluate(`__db.needs.push({ ...__db.needs[0], id: 9, owner_id: 'user-1', title: 'My rejected request', amount_raised: '0', proof_path: 'user-1/doc-old.pdf', proof_name: 'old.pdf',
      verification_status: 'rejected', verification_note: 'Invoice unreadable.', identity_checked: false, document_checked: false, payee_checked: false });
    __db.need_details.push({ need_id: 9, owner_id: 'user-1', id_type: 'voter_id', id_number: 'V123456', id_photo_path: 'user-1/id-old.jpg',
      payee_type: 'school', payee_name: 'Accra Academy', payee_phone: '0241234567', payee_reference: null });
    AppState.user.role = 'seeker'; loadAppData()`); await sleep(400);
  await evaluate(`navigate('page-activity', { onEnter: renderActivity })`); await sleep(150);
  const track = `[...document.querySelectorAll('.request-track')].find(e => e.querySelector('h3').textContent === 'My rejected request')`;
  await evaluate(`${track}.querySelector('[data-resubmit]').click()`); await sleep(100);
  const form = `${track}.querySelector('.resubmit-form')`;
  check('the form opens filled in with what was sent, at the story',
    [await evaluate(`[${form}.id_type.value, ${form}.id_number.value, ${form}.payee_name.value, ${form}.amount.value]`), await evaluate(`document.activeElement.name`),
     await evaluate(`${track}.querySelector('[data-resubmit]').hidden`)],
    [['voter_id', 'V123456', 'Accra Academy', '2000'], 'story', true]);
  check('the ID photo and document on record can be kept',
    await evaluate(`[...${form}.querySelectorAll('.form-hint-below')].map(p => p.textContent.trim())`),
    ['Leave empty to keep the photo you sent before.', 'Leave empty to keep old.pdf.']);
  check('every field has a label', await evaluate(`[...${form}.querySelectorAll('input, select, textarea')].every(e => ${form}.querySelector('label[for="' + e.id + '"]'))`), true);
  await evaluate(`${form}.querySelector('[data-resubmit-cancel]').click()`); await sleep(50);
  check('Cancel closes it', [await evaluate(`!!${form}`), await evaluate(`document.activeElement.dataset.resubmit`)], [false, '9']);

  await evaluate(`${track}.querySelector('[data-resubmit]').click()`); await sleep(100);
  await evaluate(`${form}.payee_phone.value = 'call me'; ${form}.requestSubmit()`); await sleep(100);
  check('the same rules as posting apply', [await lastToast(), await evaluate(`document.activeElement.name`)],
    ['Enter a phone number for whoever should be paid, like 024 123 4567.', 'payee_phone']);
  await evaluate(`(() => { const f = ${form}; f.payee_phone.value = '024 765 4321'; f.reply.value = 'Clearer invoice attached.';
    const dt = new DataTransfer(); dt.items.add(new File(['x'], 'new invoice.pdf', { type: 'application/pdf' })); f.proof.files = dt.files; f.requestSubmit(); })()`);
  await sleep(600);
  const sent = (await calls('rpc resubmit_need')).pop();
  check('it is sent with the fixes, keeping the ID photo',
    [sent.p_need_id, sent.p_payee_phone, sent.p_reply, sent.p_id_photo_path, sent.p_proof_path.startsWith('user-1/doc-'), sent.p_proof_name],
    [9, '0247654321', 'Clearer invoice attached.', null, true, 'new invoice.pdf']);
  check('and goes back for review', [await lastToast(), await evaluate(`${track}.querySelector('.review-status').textContent`),
    await evaluate(`AppState.needs.some(n => n.id === 9)`)], ['Sent back to the Trust Team for review.', 'Pending review', true]);
});

/* ---------- Live updates ---------- */
const emit = (type, id, changes = {}) => evaluate(`__emitChange(${JSON.stringify(type)}, { ...(__db.needs.find(n => n.id === ${id}) || __db.needs[0]), id: ${id}, ...${JSON.stringify(changes)} })`);

await test('supabase: live updates for donors', async () => {
  await loadRemote();
  check('the app listens for changes once signed in', await calls('channel subscribe'), ['needs-live', 'notifications-live']);
  await emit('UPDATE', 1, { amount_raised: '1500', donor_count: 4 }); await sleep(150);
  check('a gift made elsewhere updates the card on screen',
    [await evaluate(`AppState.needs[0].amount`), await evaluate(`document.querySelector('.need-card .stats-pct').textContent`)], [1500, '75% funded']);
  await emit('UPDATE', 2, { donor_count: 5 }); await sleep(100);
  check('without losing the recent gifts already shown', await evaluate(`AppState.needs[1].recentDonors.length`), 1);
  await emit('INSERT', 50, { title: 'Brand new request', amount_raised: '0', donor_count: 0 }); await sleep(100);
  check('new requests join the feed', await evaluate(`AppState.needs.some(n => n.title === 'Brand new request')`), true);
  await emit('UPDATE', 3, { verification_status: 'rejected' }); await sleep(100);
  check('rejected ones leave it', await evaluate(`AppState.needs.some(n => n.id === 3)`), false);

  await payFor(1); await sleep(300);
  await setValue('custom-amount', '20');
  await emit('UPDATE', 2, { amount_raised: '400' }); await sleep(100);
  check('on the pay page the totals update, keeping an amount that still fits',
    [await evaluate(`document.getElementById('amount-hint').textContent`), await evaluate(`document.getElementById('custom-amount').value`)],
    ['This request needs GH₵ 80 more.', '20']);
  await setValue('custom-amount', '60');
  await emit('UPDATE', 2, { amount_raised: '450' }); await sleep(100);
  check('and clearing one that no longer does',
    [await evaluate(`document.getElementById('amount-hint').textContent`), await evaluate(`document.getElementById('custom-amount').value`),
     await evaluate(`document.getElementById('pay-submit-btn').textContent`)],
    ['This request needs GH₵ 30 more.', '', 'Choose an amount']);

  await emit('INSERT', 51, { owner_id: 'user-1', title: 'Posted on my phone', verification_status: 'pending' }); await sleep(100);
  check('a request posted on another device shows in your own list', await evaluate(`AppState.myRequests.some(n => n.title === 'Posted on my phone')`), true);

  await evaluate(`leaveApp()`);
  check('logging out stops listening', await calls('channel remove'), ['needs-live', 'notifications-live']);
});

await test('supabase: live updates for the Trust Team', async () => {
  await loadRemote({ trustTeam: true });
  await evaluate(`document.getElementById('dnav-review').click()`); await sleep(400);
  await evaluate(`document.activeElement.blur()`);
  await emit('UPDATE', 4, { verification_status: 'verified', identity_checked: true, document_checked: true, payee_checked: true }); await sleep(150);
  check('a request another reviewer verified leaves the shared queue, and is not listed as mine',
    await reviewCounts(), ['Pending (0)', 'To pay out (1)', 'Reported (1)', 'Verified (0)', 'Rejected (1)', 'Paid out (0)']);

  await evaluate(`document.querySelector('[data-review-filter=payout]').click()`); await sleep(100);
  const form = `${reviewItem('Remote funded laptop')}.querySelector('.payout-form')`;
  await evaluate(`${form}.reference.value = 'MP77'; ${form}.reference.focus()`);
  await emit('UPDATE', 1, { amount_raised: '1600' }); await sleep(150);
  check('while a reviewer is typing, the list is not redrawn under them',
    [await evaluate(`${form}.reference.value`), await evaluate(`document.activeElement.name`), await evaluate(`document.getElementById('review-live').hidden`)],
    ['MP77', 'reference', false]);
  await evaluate(`document.getElementById('review-live-btn').click()`); await sleep(100);
  check('Show latest redraws and hides the bar', await evaluate(`document.getElementById('review-live').hidden`), true);

  await evaluate(`document.activeElement.blur()`);
  await emit('INSERT', 60, { owner_id: 'poster-1', title: 'Remote new request', verification_status: 'pending', identity_checked: false,
    document_checked: false, payee_checked: false, verified_by: null, verification_note: null }); await sleep(900);
  check('a new request is fetched with its poster and joins the queue',
    [await evaluate(`AppState.review.find(n => n.id === 60)?.ownerName`), (await reviewCounts())[0]], ['Yaw Kwarteng', 'Pending (1)']);
});

/* ---------- Sharing, password reset, profile ---------- */
await test('sharing a request', async () => {
  await load();
  await evaluate(`window.__copied = null; Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async t => { window.__copied = t; } } })`);
  const title = await cardTitle();
  await evaluate(`document.querySelector('.need-card [data-action=share]').click()`); await sleep(200);
  check('without a share sheet, the link is copied', [await evaluate(`new URL(window.__copied).search`), await lastToast()],
    ['?need=1', 'Link copied. Paste it into WhatsApp, a text message or anywhere you like.']);
  check('sharing does not swipe the card', await cardTitle(), title);
  await evaluate(`window.__shared = null; Object.defineProperty(navigator, 'share', { configurable: true, value: async d => { window.__shared = d; } })`);
  await evaluate(`document.querySelector('.need-card [data-action=share]').click()`); await sleep(200);
  check('with one, it opens with the title and link', await evaluate(`[window.__shared.title, new URL(window.__shared.url).search, window.__shared.text]`),
    [title, '?need=1', `${title}: help Ama M. on SwipeHelp.`]);
  check('the button has a name', await evaluate(`document.querySelector('.need-card [data-action=share]').getAttribute('aria-label')`), 'Share this request');
});

await test('supabase: opening a shared link', async () => {
  await evaluate(`localStorage.clear()`);
  await loadRemote({ signedIn: false, query: '?need=2' });
  check('a visitor sees the request on the landing page', [await evaluate(`AppState.currentPage`), await evaluate(`document.getElementById('shared-need').hidden`),
    await evaluate(`document.getElementById('shared-title').textContent`)], ['page-landing', false, 'Remote electricity bill']);
  check('and the address is tidied', await evaluate(`location.search`), '');
  await evaluate(`document.querySelector('[data-shared-join]').click()`); await sleep(200);
  check('Sign up to help opens sign-up as a donor', [await evaluate(`document.getElementById('modal-register').classList.contains('open')`),
    await evaluate(`document.querySelector('#register-form [name=role]:checked').value`)], [true, 'donor']);
  await evaluate(`closeModals(); document.getElementById('login-email').value = 'kofi@example.com'; document.getElementById('login-password').value = 'correct-horse';
    document.getElementById('login-form').requestSubmit()`); await sleep(800);
  check('after logging in, it is the first card, marked as shared',
    [await cardTitle(), await evaluate(`!!document.querySelector('.need-card .verif-pill-shared')`), await evaluate(`document.getElementById('shared-need').hidden`)],
    ['Remote electricity bill', true, true]);

  await loadRemote({ query: '?need=3' }); await sleep(300);
  check('signed in, a shared request comes first even if it was saved', await cardTitle(), 'Remote rent');
  await evaluate(`document.getElementById('btn-pass').click()`); await sleep(700);
  check('moving past it goes back to the usual feed', [await cardTitle(), await evaluate(`AppState.sharedNeedId`)], ['Remote school fees', null]);

  await loadRemote({ query: '?need=999' }); await sleep(300);
  check('a request that is gone says so', await lastToast(), 'That request is no longer available.');
});

await test('my requests: share your own', async () => {
  await load();
  await evaluate(`window.__copied = null; Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async t => { window.__copied = t; } } })`);
  await evaluate(`enterApp({ id: 's1', name: 'Ama Mensah', initials: 'AM', role: 'seeker' })`); await sleep(150);
  await evaluate(`(async () => { AppState.needs.unshift(await Backend.postNeed({ title: 'Bus fare', category: 'Other', goal: 120, story: 'x', details: { idType: 'passport', idNumber: 'P123456', payeeType: 'vendor', payeeName: 'STC', payeePhone: '0241234567' } }, AppState.user)); navigate('page-activity', { onEnter: renderActivity }); })()`);
  await sleep(200);
  await evaluate(`document.querySelector('.request-track [data-share]').click()`); await sleep(200);
  check('a poster can share their request from My Requests', await evaluate(`new URL(window.__copied).searchParams.get('need') === String(AppState.myRequests[0]?.id ?? AppState.needs[0].id)`), true);
});

await test('supabase: password reset', async () => {
  await loadRemote({ signedIn: false });
  await evaluate(`openModal('modal-login'); document.getElementById('login-email').value = 'kofi@example.com'; document.getElementById('forgot-password').click()`); await sleep(200);
  check('Forgot password opens the reset form with the email filled in',
    [await evaluate(`document.getElementById('modal-reset').classList.contains('open')`), await evaluate(`document.getElementById('reset-email').value`)], [true, 'kofi@example.com']);
  await evaluate(`document.getElementById('reset-email').value = 'not an email'; document.getElementById('reset-form').requestSubmit()`); await sleep(100);
  check('a bad address is caught', [await lastToast(), (await calls('auth reset')).length], ['Enter the email address you signed up with.', 0]);
  await evaluate(`document.getElementById('reset-email').value = 'kofi@example.com'; document.getElementById('reset-form').requestSubmit()`); await sleep(300);
  check('a reset link is requested', (await calls('auth reset')).pop().email, 'kofi@example.com');
  check('without saying whether the account exists', [await lastToast(), await evaluate(`document.getElementById('modal-reset').classList.contains('open')`)],
    ["If there's an account for kofi@example.com, a reset link is on its way. Check your inbox and spam folder.", false]);
  await evaluate(`window.__fail['auth reset'] = { message: 'Email rate limit exceeded' }; openModal('modal-reset'); document.getElementById('reset-email').value = 'kofi@example.com'; document.getElementById('reset-form').requestSubmit()`); await sleep(300);
  check('a refusal from Supabase is shown', await lastToast(), 'Email rate limit exceeded');
  await evaluate(`closeModals()`);

  await evaluate(`__emitAuth('PASSWORD_RECOVERY', { user: { id: 'user-1', email: 'kofi@example.com', user_metadata: {} } })`); await sleep(200);
  check('arriving from the link asks for a new password', await evaluate(`document.getElementById('modal-new-password').classList.contains('open')`), true);
  const setPw = (a, b) => evaluate(`(() => { const f = document.getElementById('new-password-form'); f.password.value = ${JSON.stringify(a)}; f.confirm.value = ${JSON.stringify(b)}; f.requestSubmit(); })()`);
  await setPw('short', 'short'); await sleep(100);
  check('too short is refused', await lastToast(), 'Password must be at least 8 characters.');
  await setPw('longenough', 'longenougj'); await sleep(100);
  check('so is a mismatch', [await lastToast(), await evaluate(`document.activeElement.id`)], ["The two passwords don't match.", 'new-password-confirm']);
  await setPw('longenough', 'longenough'); await sleep(300);
  check('a matching one is saved', [(await calls('auth updateUser')).pop(), await lastToast(), await evaluate(`document.getElementById('modal-new-password').classList.contains('open')`)],
    [['password'], 'Your password has been changed.', false]);
});

await test('supabase: editing your profile', async () => {
  await loadRemote();
  await evaluate(`navigate('page-profile', { onEnter: renderProfile })`); await sleep(150);
  await evaluate(`document.getElementById('btn-edit-profile').click()`); await sleep(100);
  const form = `document.getElementById('profile-edit-form')`;
  check('the form opens filled in, at the name', [await evaluate(`${form}.full_name.value`), await evaluate(`${form}.querySelector('[name=role]:checked').value`),
    await evaluate(`document.activeElement.id`), await evaluate(`document.getElementById('btn-edit-profile').getAttribute('aria-expanded')`)],
    ['Kofi Asante', 'donor', 'profile-name-input', 'true']);
  await evaluate(`${form}.full_name.value = ' '; ${form}.requestSubmit()`); await sleep(100);
  check('a name is required', await lastToast(), 'Enter your full name.');
  await evaluate(`${form}.full_name.value = '  Kofi   Mensah '; ${form}.querySelector('[name=role][value=seeker]').checked = true; ${form}.requestSubmit()`); await sleep(300);
  check('the change is saved to the profile', await calls('update profiles'), [{ full_name: 'Kofi Mensah', role: 'seeker' }]);
  check('and shown everywhere at once',
    [await evaluate(`AppState.user.name`), await evaluate(`AppState.user.role`), await evaluate(`document.getElementById('profile-name').textContent`),
     await evaluate(`document.getElementById('desktop-avatar').textContent.trim()`), await evaluate(`${form}.hidden`), await lastToast()],
    ['Kofi Mensah', 'seeker', 'Kofi Mensah', 'KM', true, 'Profile saved. My Activity now shows your requests first.']);
  await evaluate(`navigate('page-activity', { onEnter: renderActivity })`); await sleep(150);
  check('My Activity follows the new choice', await activityTitle(), 'My Requests');

  await evaluate(`window.__fail['update profiles'] = { message: 'boom' }; navigate('page-profile', { onEnter: renderProfile }); document.getElementById('btn-edit-profile').click(); ${form}.requestSubmit()`); await sleep(300);
  check('a failed save says so and keeps the form open', [await lastToast(), await evaluate(`${form}.hidden`), await evaluate(`AppState.user.name`)],
    ['Could not save your profile. Please try again.', false, 'Kofi Mensah']);

  await loadRemote({ trustTeam: true });
  await evaluate(`navigate('page-profile', { onEnter: renderProfile }); document.getElementById('btn-edit-profile').click()`); await sleep(100);
  check('Trust Team accounts can change their name but have no role to choose', await evaluate(`document.getElementById('profile-role-field').hidden`), true);
});

await test('new forms fit small screens', async () => {
  for (const w of [320, 1440]) {
    await load(w);
    await evaluate(`navigate('page-profile', { onEnter: renderProfile }); document.getElementById('btn-edit-profile').click()`); await sleep(150);
    check(`profile form ${w}px fits`, await evaluate(`document.documentElement.scrollWidth <= ${w}`), true);
    await evaluate(`leaveApp(); openModal('modal-reset')`); await sleep(150);
    check(`reset form ${w}px fits`, await evaluate(`document.documentElement.scrollWidth <= ${w} && document.querySelector('#modal-reset .modal-box').getBoundingClientRect().right <= ${w}`), true);
  }
});

/* ---------- Two windows ---------- */
await test('supabase: another window changes account', async () => {
  await loadRemote();
  await evaluate(`__emitAuth('SIGNED_IN', window.__session)`); await sleep(300);
  check('the same account signing in again changes nothing', [await evaluate(`AppState.user.name`), await evaluate(`document.querySelectorAll('.toast').length`)], ['Kofi Asante', 0]);
  await evaluate(`__emitAuth('SIGNED_IN', { user: { id: 'poster-1', email: 'yaw@example.com', user_metadata: {} } })`); await sleep(400);
  check('signing in as someone else there switches this window too',
    [await evaluate(`AppState.user.name`), await evaluate(`AppState.user.role`), await lastToast()],
    ['Yaw Kwarteng', 'seeker', 'You signed in as Yaw Kwarteng in another window, so this window has switched to that account.']);
  await evaluate(`__emitAuth('SIGNED_OUT', null)`); await sleep(200);
  check('logging out there logs out here', await evaluate(`[AppState.user, AppState.currentPage]`), [null, 'page-landing']);
});


await test('supabase: reporting a request', async () => {
  await loadRemote();
  const reportBtn = `document.querySelector('#swipe-container .need-card [data-action="report"]')`;
  check('each card has a Report button', await evaluate(`${reportBtn}.textContent.trim()`), 'Report');
  check('but not on your own requests', await evaluate(`buildNeedCard({ ...AppState.needs[0], ownerId: AppState.user.id }).querySelector('[data-action="report"]')`), null);
  await evaluate(`${reportBtn}.click()`); await sleep(250);
  check('it opens the report form for that request', [await evaluate(`document.getElementById('modal-report').classList.contains('open')`),
    await evaluate(`document.getElementById('report-need-title').textContent`), await evaluate(`document.activeElement.name`)], [true, 'Remote school fees', 'reason']);
  const submit = () => evaluate(`document.getElementById('report-form').requestSubmit()`);
  await submit(); await sleep(100);
  check('a reason is needed', [await lastToast(), (await calls('rpc report_need')).length], ['Choose why you are reporting this request.', 0]);
  await evaluate(`document.querySelector('#report-form [value=other]').click()`); await submit(); await sleep(100);
  check('"Something else" needs details', await lastToast(), 'Say what is wrong with this request.');
  await evaluate(`document.querySelector('#report-form [value=scam]').click(); document.getElementById('report-details').value = '  Same story as another request '`);
  await submit(); await sleep(300);
  check('the report is sent', (await calls('rpc report_need')).pop(), { p_need_id: 1, p_reason: 'scam', p_details: 'Same story as another request' });
  check('the form closes and thanks them', [await evaluate(`document.querySelectorAll('.modal-overlay.open').length`), await lastToast()],
    [0, 'Thanks for reporting. The Trust Team will look into it.']);
  check('the card now says Reported, with focus back on it', [await evaluate(`${reportBtn}.textContent.trim()`),
    await evaluate(`${reportBtn}.getAttribute('aria-disabled')`), await evaluate(`document.activeElement === ${reportBtn}`)], ['Reported', 'true', true]);
  await evaluate(`${reportBtn}.click()`); await sleep(100);
  check('it cannot be reported twice', [await lastToast(), (await calls('rpc report_need')).length],
    ['You have reported this request. The Trust Team will look into it.', 1]);
  check('one report does not pause it', await evaluate(`contributeBlockedReason(AppState.needs[0])`), '');

  await loadRemote();
  await evaluate(`__db.need_reports.push({ id: 9, need_id: 1, reporter_id: 'user-1', reason: 'scam', status: 'open', created_at: new Date().toISOString() }); loadAppData()`); await sleep(300);
  check('reports are remembered between visits', await evaluate(`${reportBtn}.textContent.trim()`), 'Reported');

  await loadRemote();
  await evaluate(`window.__otherReports = 2; ${reportBtn}.click()`); await sleep(250);
  await evaluate(`document.querySelector('#report-form [value=duplicate]').click(); document.getElementById('report-form').requestSubmit()`); await sleep(300);
  check('the third report pauses the request', [await lastToast(), await evaluate(`document.querySelector('#swipe-container .verif-pill-held')?.textContent`),
    await evaluate(`[document.getElementById('btn-contribute').textContent, document.getElementById('btn-contribute').getAttribute('aria-disabled')]`)],
    ['Thanks for reporting. This request is now paused while the Trust Team checks it.', '⏸ Paused for review', ['Paused', 'true']]);
  await evaluate(`document.activeElement.blur()`);
  await right(); await sleep(ANIM);
  check('and gifts are refused with the reason', [await lastToast(), await evaluate(`AppState.currentPage`)],
    ['This request is paused while the Trust Team looks into reports about it.', 'page-discover']);
  await evaluate(`__emitChange('UPDATE', { ...__db.needs[0], held_at: null })`); await sleep(200);
  check('when the Trust Team reopens it, the card updates live',
    [await evaluate(`!!document.querySelector('#swipe-container .verif-pill-held')`), await evaluate(`document.getElementById('btn-contribute').textContent`)], [false, 'Contribute']);
});

await test('reporting in demo mode', async () => {
  await load(1440);
  await evaluate(`document.querySelector('#swipe-container [data-action="report"]').click()`); await sleep(250);
  await evaluate(`document.querySelector('#report-form [value=offensive]').click(); document.getElementById('report-form').requestSubmit()`); await sleep(200);
  check('a report is kept on the request', [await lastToast(), await evaluate(`AppState.needs[0].reports.map(r => [r.reason, r.status])`),
    await evaluate(`document.querySelector('#swipe-container [data-action="report"]').textContent.trim()`)],
    ['Thanks for reporting. The Trust Team will look into it.', [['offensive', 'open']], 'Reported']);
});

await test('supabase: the Trust Team handles reports', async () => {
  const openReported = async () => {
    await loadRemote({ trustTeam: true });
    await evaluate(`document.getElementById('dnav-review').click()`); await sleep(400);
    await evaluate(`document.querySelector('[data-review-filter=reported]').click()`); await sleep(100);
  };
  await openReported();
  const item = reviewItem('Remote electricity bill');
  check('reported requests are listed with each report and who sent it', [
    await evaluate(`${item}.querySelector('.review-status').textContent`),
    await evaluate(`[...${item}.querySelectorAll('.report-list li')].map(li => li.querySelector('strong').textContent + ' | ' + li.querySelector('.report-by').textContent.split(' · ')[0])`)],
    ['2 reports', ['Looks like a scam | Esi Owusu', 'Posted more than once | Kwame Boateng']]);
  check('with what they said', await evaluate(`${item}.querySelector('.report-list li').textContent.includes('“Same photo as another request”')`), true);
  await evaluate(`${item}.querySelector('[data-report-outcome=upheld]').click()`); await sleep(100);
  check('removing needs a note for the poster', [await lastToast(), (await calls('rpc resolve_reports')).length, await evaluate(`document.activeElement.classList.contains('review-note')`)],
    ['Add a note saying why the request is being removed. Its poster will see it.', 0, true]);
  await evaluate(`${item}.querySelector('[data-report-outcome=dismissed]').click()`); await sleep(300);
  check('dismissing the reports', [(await calls('rpc resolve_reports')).pop(), await lastToast()],
    [{ p_need_id: 2, p_outcome: 'dismissed', p_note: null }, 'Reports dismissed. The request is open to gifts again.']);
  check('empties the tab', [(await reviewCounts())[2], await evaluate(`document.querySelector('#review-list .review-empty')?.textContent`)], ['Reported (0)', 'No open reports.']);

  await openReported();
  await evaluate(`${item}.querySelector('.review-note').value = ' The bill belongs to someone else. '; ${item}.querySelector('[data-report-outcome=upheld]').click()`); await sleep(300);
  check('removing a reported request', [(await calls('rpc resolve_reports')).pop(), await lastToast()],
    [{ p_need_id: 2, p_outcome: 'upheld', p_note: 'The bill belongs to someone else.' }, 'Removed. Its poster can see your note.']);
  check('rejects it with the note and takes it out of the feed',
    [await evaluate(`[reviewStatus(AppState.review.find(n => n.id === 2)), AppState.review.find(n => n.id === 2).verifiedHow]`), await evaluate(`AppState.needs.some(n => n.id === 2)`)],
    [['rejected', 'The bill belongs to someone else.'], false]);

  await evaluate(`document.activeElement.blur(); __db.need_reports.push({ id: 7, need_id: 3, reporter_id: 'reporter-1', reason: 'offensive', details: null, status: 'open', created_at: new Date().toISOString() });
    __emitChange('UPDATE', { ...__db.needs.find(n => n.id === 3), held_at: new Date().toISOString() })`); await sleep(900);
  check('a request paused by reports arrives in the queue live', [(await reviewCounts())[2], await evaluate(`${reviewItem('Remote rent')}.querySelector('.review-status').textContent`)],
    ['Reported (1)', '1 report · Paused']);
});

await test('supabase: thank-you notes', async () => {
  await loadRemote();
  await evaluate(`(() => {
    const at = new Date().toISOString();
    __db.contributions.push({ need_id: 2, donor_id: 'user-1', donor_name: 'Kofi A.', amount: '50', created_at: at });
    __db.needs.find(n => n.id === 2).paid_out_at = at;
    __db.needs.push({ ...__db.needs[0], id: 9, owner_id: 'user-1', title: 'My paid request', paid_out_at: at });
    __db.payouts.push({ need_id: 9, reviewer_id: 'r', amount: '1450', paid_to: 'Accra Academy', reference: 'MP2', receipt_path: '9/receipt-b.pdf', receipt_name: 'b.pdf', paid_at: at });
    __db.need_updates.push({ id: 1, need_id: 2, author_id: 'someone', message: 'Thank you so much!\\nThe lights are back on.', photo_path: '2/thanks-a.jpg', photo_name: 'a.jpg', created_at: at });
    loadAppData();
  })()`); await sleep(400);
  check('thank-you notes are loaded with the user\'s data', (await calls('select need_updates')).length > 0, true);
  await evaluate(`navigate('page-activity', { onEnter: renderActivity })`); await sleep(300);
  const gift = `document.querySelector('#activity-list .activity-item')`;
  check("a donor sees the poster's thank-you under their gift",
    [await evaluate(`${gift}.querySelector('.thanks-heading').textContent`), await evaluate(`${gift}.querySelector('.thanks-message').textContent`)],
    ['Update from Ama M.', 'Thank you so much!\nThe lights are back on.']);
  check('with its photo, through a short-lived link', [(await calls('sign updates')).pop(), await evaluate(`${gift}.querySelector('.thanks-photo').getAttribute('src')`)],
    ['2/thanks-a.jpg', '#signed-2/thanks-a.jpg']);

  await evaluate(`AppState.user.role = 'seeker'; renderActivity()`);
  const track = `[...document.querySelectorAll('.request-track')].find(e => e.querySelector('h3').textContent === 'My paid request')`;
  check('once paid out, the poster can post a thank-you', await evaluate(`${track}.querySelector('[data-thanks]').textContent.trim()`), 'Post a thank-you');
  await evaluate(`${track}.querySelector('[data-thanks]').click()`); await sleep(100);
  check('the form opens with focus on the message', await evaluate(`document.activeElement.name`), 'message');
  const form = `${track}.querySelector('.thanks-form')`;
  const fill = (message, file) => evaluate(`(() => { const f = ${form}; const dt = new DataTransfer();
    ${file ? `dt.items.add(new File([new Uint8Array(${file.size})], ${JSON.stringify(file.name)}, { type: ${JSON.stringify(file.type)} }));` : ''}
    f.photo.files = dt.files; f.message.value = ${JSON.stringify(message)}; f.requestSubmit(); })()`);
  await fill('  ', null); await sleep(100);
  check('a message is needed', [await lastToast(), (await calls('rpc post_need_update')).length], ['Write a short message for the people who gave.', 0]);
  await fill('Thank you!', { name: 'big.jpg', type: 'image/jpeg', size: 6 * 1048576 }); await sleep(300);
  check('a photo over 5 MB is refused before uploading', [await lastToast(), (await calls('upload updates')).length], ['That photo is too large. The limit is 5 MB.', 0]);
  await fill('Thank you!', { name: 'notes.pdf', type: 'application/pdf', size: 10 }); await sleep(300);
  check('and so is anything but a photo', await lastToast(), 'Choose a JPG, PNG or WebP photo.');
  await evaluate(`__emitChange('UPDATE', { ...__db.needs.find(n => n.id === 9), donor_count: 4 })`); await sleep(200);
  check('live updates leave the open form alone', await evaluate(`!!${form}`), true);
  await fill('  Thank you all! The fees are paid.  ', { name: 'class.jpg', type: 'image/jpeg', size: 10 }); await sleep(400);
  const upload = (await calls('upload updates')).pop();
  check("the photo goes in the request's folder", upload.path.startsWith('9/thanks-'), true);
  check('and the thank-you is posted with it', (await calls('rpc post_need_update')).pop(),
    { p_need_id: 9, p_message: 'Thank you all! The fees are paid.', p_photo_path: upload.path, p_photo_name: 'class.jpg' });
  check('it shows under the request', [await lastToast(), await evaluate(`${track}.querySelector('.thanks-message').textContent`),
    await evaluate(`${track}.querySelector('[data-thanks]').textContent.trim()`), await evaluate(`document.activeElement === ${track}`)],
    ['Posted. Everyone who gave can see it now.', 'Thank you all! The fees are paid.', 'Post another update', true]);

  await evaluate(`window.__fail['rpc post_need_update'] = { code: 'P0001', message: 'You have already posted five updates on this request.' }; ${track}.querySelector('[data-thanks]').click()`);
  await fill('One more', { name: 'b.jpg', type: 'image/jpeg', size: 10 }); await sleep(400);
  check('if posting fails, it says why and removes the photo', [await lastToast(), (await calls('remove updates')).length],
    ['You have already posted five updates on this request.', 1]);
  check('requests not yet paid out have no thank-you button',
    await evaluate(`buildRequestTracker({ ...AppState.needs[0], ownerId: 'user-1', paidOutAt: null }).includes('data-thanks')`), false);
});

await test('installing the app', async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8'));
  const shell = [...fs.readFileSync(path.join(root, 'sw.js'), 'utf8').match(/const SHELL = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]).filter(f => f !== './');
  check('every icon and offline file exists', [...manifest.icons.map(i => i.src), ...shell, 'icons/apple-touch-icon.png', 'icons/og-image.png']
    .filter(f => !fs.existsSync(path.join(root, f))), []);
  check('the manifest has the icons browsers need to install it',
    [manifest.display, manifest.icons.some(i => i.sizes === '192x192'), manifest.icons.some(i => i.sizes === '512x512'), manifest.icons.some(i => i.purpose === 'maskable')],
    ['standalone', true, true, true]);

  await load(375);
  check('the page links its manifest and home-screen icon',
    await evaluate(`[document.querySelector('link[rel=manifest]').getAttribute('href'), document.querySelector('link[rel=apple-touch-icon]').getAttribute('href')]`),
    ['manifest.webmanifest', 'icons/apple-touch-icon.png']);
  check('shared links get a title, description and picture', await evaluate(`['og:title', 'og:description', 'og:image'].map(p => !!document.querySelector('meta[property="' + p + '"]')?.content)`),
    [true, true, true]);
  check('opened from a file, no service worker is registered', await evaluate(`navigator.serviceWorker?.controller ?? null`), null);
  await evaluate(`navigate('page-profile', { onEnter: renderProfile })`); await sleep(100);
  check('until the browser offers to install, nothing is shown', await evaluate(`document.getElementById('profile-install').hidden`), true);
  await evaluate(`window.__prompted = 0; const e = new Event('beforeinstallprompt', { cancelable: true });
    e.prompt = async () => { window.__prompted++; }; e.userChoice = Promise.resolve({ outcome: 'accepted' }); window.dispatchEvent(e); 1`);
  check('then Profile offers Install', [await evaluate(`document.getElementById('profile-install').hidden`), await evaluate(`document.getElementById('btn-install').hidden`)], [false, false]);
  await evaluate(`document.getElementById('btn-install').click()`); await sleep(100);
  check('which opens the browser\'s install prompt, once', [await evaluate(`window.__prompted`), await evaluate(`document.getElementById('profile-install').hidden`)], [1, true]);
  await evaluate(`window.dispatchEvent(new Event('appinstalled'))`); await sleep(50);
  check('and says when it is installed', await lastToast(), 'SwipeHelp is installed. Open it from your home screen.');
});

await test('supabase: a slow saved sign-in', async () => {
  await loadRemote({ sessionDelay: 2000 });
  const covering = () => evaluate(`(() => { const r = document.getElementById('open-login').getBoundingClientRect();
    return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('#boot-loader') !== null; })()`);
  check('while it loads, the page is covered', [await evaluate(`!document.getElementById('boot-loader').hidden`), await covering()], [true, true]);
  check('and says it is loading', await evaluate(`document.getElementById('boot-loader').textContent.trim()`), 'Loading SwipeHelp…');
  /* Even if Log in opens somehow, the saved account closes it rather than hiding behind it */
  await evaluate(`openModal('modal-login')`);
  await sleep(2200);
  check('the saved account opens with nothing left over it',
    [await evaluate(`AppState.currentPage`), await evaluate(`document.querySelectorAll('.modal-overlay.open').length`), await evaluate(`document.getElementById('boot-loader').hidden`)],
    ['page-discover', 0, true]);

  await loadRemote({ signedIn: false });
  check('with no saved sign-in, the landing page is usable', [await evaluate(`AppState.currentPage`), await evaluate(`document.getElementById('boot-loader').hidden`)], ['page-landing', true]);
});

await test('mobile landing header and hero', async () => {
  for (const w of [320, 375, 414, 768]) {
    await load(w, { app: false });
    const m = await evaluate(`(() => {
      const shown = id => document.getElementById(id).getClientRects().length > 0;
      const inner = document.querySelector('.lh-inner');
      document.querySelectorAll('.hero-video-glass-card').forEach(c => c.style.animation = 'none');
      const heart = document.querySelector('.star-backdrop-ambient').getBoundingClientRect();
      const card = document.querySelector('.hero-video-glass-card').getBoundingClientRect();
      const hero = document.querySelector('.hero-section').getBoundingClientRect();
      return [shown('open-login') && shown('open-register'), inner.scrollWidth <= inner.clientWidth, card.top >= heart.bottom - 2, card.bottom <= hero.bottom];
    })()`);
    check(`${w}px: Log in and Get started both show, fit, and the impact card sits below the heart`, m, [true, true, true, true]);
  }
});

await test('mobile landing menu', async () => {
  await load(375, { app: false });
  const menuState = () => evaluate(`[!document.getElementById('lh-menu').hidden, document.getElementById('lh-hamburger').getAttribute('aria-expanded'),
    document.querySelectorAll('.modal-overlay.open').length]`);
  check('starts closed', await menuState(), [false, 'false', 0]);
  check('the button is named Menu', await evaluate(`document.getElementById('lh-hamburger').getAttribute('aria-label')`), 'Menu');
  await evaluate(`document.getElementById('lh-hamburger').click()`);
  check('the button opens the menu, not Log in', await menuState(), [true, 'true', 0]);
  check('the menu holds the page links and account buttons', await evaluate(`[...document.querySelectorAll('#lh-menu a, #lh-menu button')].map(e => e.textContent.trim())`),
    ['How it works', 'Our mission', 'Trust & Safety', 'Log in', 'Get started free']);
  check('menu 375px fits', await evaluate(`document.getElementById('lh-menu').scrollWidth <= 375`), true);
  await evaluate(`document.getElementById('lh-hamburger').click()`);
  check('pressing it again closes it', await menuState(), [false, 'false', 0]);

  await evaluate(`document.getElementById('lh-hamburger').click(); document.querySelector('#lh-menu a[href="#mission"]').click()`);
  check('choosing a link closes it', await menuState(), [false, 'false', 0]);

  await evaluate(`document.getElementById('lh-hamburger').click()`);
  await key('Escape', 'Escape', 27);
  check('Escape closes it and returns to the button', [await menuState(), await evaluate(`document.activeElement.id`)], [[false, 'false', 0], 'lh-hamburger']);

  await evaluate(`document.getElementById('lh-hamburger').click(); document.querySelector('.hero-section').click()`);
  check('tapping outside closes it', await menuState(), [false, 'false', 0]);

  await evaluate(`document.getElementById('lh-hamburger').click(); document.querySelector('[data-menu-open="modal-login"]').click()`);
  check('Log in in the menu opens Log in', [await menuState(), await evaluate(`document.getElementById('modal-login').classList.contains('open')`)], [[false, 'false', 1], true]);
  await evaluate(`closeModals()`);
  await evaluate(`document.getElementById('lh-hamburger').click(); document.querySelector('[data-menu-open="modal-register"]').click()`);
  check('Get started opens sign up', await evaluate(`document.getElementById('modal-register').classList.contains('open')`), true);
  await evaluate(`closeModals()`);

  await evaluate(`document.getElementById('lh-hamburger').click()`);
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await sleep(200);
  check('growing to desktop closes it', [await menuState(), await evaluate(`getComputedStyle(document.getElementById('lh-menu')).display`)], [[false, 'false', 0], 'none']);
});

await test('supabase: notifications', async () => {
  await loadRemote();
  const bell = `document.querySelector('#page-discover [data-notif-bell]') || document.querySelector('.desktop-nav [data-notif-bell]')`;
  const desktopBell = `document.querySelector('.desktop-nav [data-notif-bell]')`;
  const badge = () => evaluate(`[${desktopBell}.querySelector('.notif-count').hidden, ${desktopBell}.querySelector('.notif-count').textContent, ${desktopBell}.getAttribute('aria-label')]`);
  check('no notifications: no count', await badge(), [true, '', 'Notifications']);

  await evaluate(`__db.notifications.push(
    { id: 1, user_id: 'user-1', kind: 'gift', need_id: 1, title: 'You received a gift', body: 'Esi O. gave GH₵ 50 to Remote school fees.', created_at: new Date(Date.now() - 120000).toISOString(), read_at: null },
    { id: 2, user_id: 'user-1', kind: 'verified', need_id: 1, title: 'Your request was verified', body: 'Remote school fees now shows the Verified badge to donors.', created_at: new Date(Date.now() - 7200000).toISOString(), read_at: new Date().toISOString() });
    loadNotifications()`); await sleep(200);
  check('loaded from the database, newest first', await evaluate(`AppState.notifications.map(n => [n.id, n.kind, n.read])`), [[1, 'gift', false], [2, 'verified', true]]);
  check('the bell counts unread ones', await badge(), [false, '1', 'Notifications, 1 unread']);
  check('every bell shows the same count', await evaluate(`[...document.querySelectorAll('[data-notif-bell] .notif-count')].every(c => c.textContent === '1' && !c.hidden)`), true);

  await evaluate(`${desktopBell}.click()`); await sleep(150);
  const panel = () => evaluate(`[!document.getElementById('notif-panel').hidden, ${desktopBell}.getAttribute('aria-expanded')]`);
  check('the bell opens the list', await panel(), [true, 'true']);
  check('the list shows each one, with the unread one marked new',
    await evaluate(`[...document.querySelectorAll('#notif-list .notif-item')].map(b => [b.querySelector('strong').textContent, b.classList.contains('is-new'), b.querySelector('small').textContent])`),
    [['You received a gift', true, 'New · 2 min ago'], ['Your request was verified', false, '2 hrs ago']]);
  check('focus moves into the list', await evaluate(`document.activeElement.dataset.note`), '1');
  check('opening it marks them read', [await calls('rpc mark_notifications_read'), await badge()], [[null], [true, '', 'Notifications']]);
  check('the list sits on screen under the bell', await evaluate(`(() => { const p = document.getElementById('notif-panel').getBoundingClientRect();
    const b = ${desktopBell}.getBoundingClientRect(); return [p.top >= b.bottom, p.right <= innerWidth, p.left >= 0]; })()`), [true, true, true]);

  await key('Escape', 'Escape', 27);
  check('Escape closes it and returns to the bell', [await panel(), await evaluate(`document.activeElement === ${desktopBell}`)], [[false, 'false'], true]);

  await evaluate(`${desktopBell}.click()`); await sleep(100);
  check('opening again does not mark read twice', (await calls('rpc mark_notifications_read')).length, 1);
  await evaluate(`document.querySelector('.discover-main').click()`);
  check('clicking outside closes it', (await panel())[0], false);

  await evaluate(`__emitNote({ id: 3, kind: 'paid_out', need_id: 1, title: 'Your request was paid out', body: 'Remote school fees: the receipt is in My Requests.' })`); await sleep(150);
  check('a new one arrives live, with a toast', [await badge(), await lastToast()], [[false, '1', 'Notifications, 1 unread'], 'Your request was paid out']);
  await evaluate(`__emitNote({ id: 4, kind: 'gift', user_id: 'someone-else', title: 'Not yours' })`); await sleep(100);
  check("someone else's does not arrive", await evaluate(`AppState.notifications.length`), 3);

  await evaluate(`${desktopBell}.click()`); await sleep(100);
  await evaluate(`document.querySelector('#notif-list [data-note="3"]').click()`); await sleep(300);
  check('choosing one opens where it happened', [await evaluate(`AppState.currentPage`), (await panel())[0]], ['page-activity', false]);

  await evaluate(`__fail['select notifications'] = { message: 'relation does not exist' }; AppState.notifications = []; loadNotifications()`); await sleep(200);
  check('if they fail to load, the app carries on', [await evaluate(`AppState.currentPage`), await badge()], ['page-activity', [true, '', 'Notifications']]);
  await evaluate(`delete __fail['select notifications']`);

  await evaluate(`AppState.notifications = Array.from({ length: 12 }, (_, i) => ({ id: 100 + i, kind: 'gift', title: 'Gift', body: '', at: Date.now(), read: false })); renderBells()`);
  check('more than nine shows 9+', (await badge()).slice(0, 2), [false, '9+']);

  await evaluate(`leaveApp()`); await sleep(300);
  check('signing out clears them', [await evaluate(`AppState.notifications.length`), await evaluate(`document.getElementById('notif-panel').hidden`)], [0, true]);
});

await test('supabase: reported notifications lead the Trust Team to Reported', async () => {
  await loadRemote({ trustTeam: true });
  await evaluate(`__emitNote({ id: 9, kind: 'reported', need_id: 2, title: 'A request was reported', body: 'Remote electricity bill: looks like a scam.' })`); await sleep(150);
  await evaluate(`document.querySelector('.desktop-nav [data-notif-bell]').click()`); await sleep(100);
  await evaluate(`document.querySelector('#notif-list [data-note="9"]').click()`); await sleep(400);
  check('it opens the review queue on Reported', [await evaluate(`AppState.currentPage`), await evaluate(`AppState.reviewFilter`)], ['page-review', 'reported']);
});

await test('supabase: mobile notifications', async () => {
  await loadRemote({ width: 375 });
  await evaluate(`__emitNote({ id: 5, kind: 'thanks', need_id: 1, title: 'A thank-you from Ama M.', body: 'Remote school fees: "Thank you all!"' })`); await sleep(150);
  const bell = `document.querySelector('#page-discover .topbar [data-notif-bell]')`;
  check('the bell shows in the top bar', await evaluate(`${bell}.getClientRects().length > 0 && !${bell}.querySelector('.notif-count').hidden`), true);
  await evaluate(`${bell}.click()`); await sleep(150);
  check('the list fits the screen', await evaluate(`(() => { const r = document.getElementById('notif-panel').getBoundingClientRect(); return [r.left >= 0, r.right <= 375]; })()`), [true, true]);
});

await test('search and filters on Discover', async () => {
  await load(1440);
  const titles = () => evaluate(`discoverList().map(n => n.title)`);
  const all = await titles();
  const search = async text => { await setValue('need-search', text); await sleep(350); };
  const first = await evaluate(`AppState.needs.find(n => isOpenInFeed(n))`);
  const word = first.title.split(' ').find(w => w.length > 4);
  await search(word.toUpperCase());
  const found = await titles();
  check('a search finds matching requests, ignoring case', found.length > 0 && found.length <= all.length && found.includes(first.title), true);
  check('every match contains the word', await evaluate(`discoverList().every(n => [n.title, n.story, n.storyMore, n.name, n.location, n.category].join(' ').toLowerCase().includes(${JSON.stringify(word.toLowerCase())}))`), true);
  check('the All count follows the search', await evaluate(`document.querySelector('[data-count-for=all]').textContent === String(discoverList().length)`), true);

  await search('zzqx nothing matches');
  check('no matches: a clear message and a way out',
    await evaluate(`[document.querySelector('#no-cards-state h3').textContent, document.getElementById('btn-clear-search').hidden, document.getElementById('btn-show-skipped').hidden]`),
    ['No requests match your search', false, true]);
  await evaluate(`document.getElementById('btn-clear-search').click()`); await sleep(150);
  check('clearing brings everything back', [await titles(), await evaluate(`document.getElementById('need-search').value`), await evaluate(`document.activeElement.id`)], [all, '', 'need-search']);

  await evaluate(`document.getElementById('btn-more-filters').click()`);
  check('Filters opens the extra filters', await evaluate(`[document.getElementById('more-filters').hidden, document.getElementById('btn-more-filters').getAttribute('aria-expanded')]`), [false, 'true']);
  const places = await evaluate(`[...document.querySelectorAll('#filter-location option')].map(o => o.value)`);
  check('locations come from the requests', places[0] === '' && places.length > 1, true);
  await evaluate(`(() => { const s = document.getElementById('filter-location'); s.value = ${JSON.stringify(places[1])}; s.dispatchEvent(new Event('change')); })()`); await sleep(100);
  check('location keeps only requests there', await evaluate(`discoverList().every(n => n.location === ${JSON.stringify(places[1])})`), true);
  check('a dot shows filters are on', await evaluate(`document.getElementById('filters-on').hidden`), false);
  await evaluate(`document.getElementById('btn-clear-filters').click()`); await sleep(100);
  check('Clear all resets them', [await titles(), await evaluate(`document.getElementById('filters-on').hidden`), await evaluate(`document.getElementById('filter-location').value`)], [all, true, '']);

  await evaluate(`(() => { const n = AppState.needs.find(n => isOpenInFeed(n)); n.deadline = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    AppState.needs.filter(m => m !== n && isOpenInFeed(m)).forEach(m => { m.deadline = '2099-01-01'; }); window.__soon = n.title; })()`);
  await evaluate(`(() => { const c = document.getElementById('filter-ending'); c.checked = true; c.dispatchEvent(new Event('change')); })()`); await sleep(100);
  check('ending within 7 days', await titles(), [await evaluate(`__soon`)]);
  await evaluate(`(() => { const c = document.getElementById('filter-ending'); c.checked = false; c.dispatchEvent(new Event('change')); })()`);

  await evaluate(`(() => { const open = AppState.needs.filter(n => isOpenInFeed(n)); open.forEach(n => { n.amount = Math.round(n.goal * 0.3); });
    open[0].amount = Math.round(open[0].goal * 0.85); window.__almost = open[0].title; })()`);
  await evaluate(`(() => { const c = document.getElementById('filter-almost'); c.checked = true; c.dispatchEvent(new Event('change')); })()`); await sleep(100);
  check('at least 80% funded', await titles(), [await evaluate(`__almost`)]);
  check('words and filters combine', await evaluate(`(AppState.search.text = 'zzqx', discoverList().length)`), 0);
  await evaluate(`clearSearch()`);
});

await test('search on mobile', async () => {
  await load(375);
  check('the search bar fits', await evaluate(`(() => { const r = document.querySelector('.discover-search').getBoundingClientRect(); return r.width > 0 && r.right <= 375; })()`), true);
  await evaluate(`document.getElementById('btn-more-filters').click()`);
  check('the filters fit', await evaluate(`document.getElementById('more-filters').getBoundingClientRect().right <= 375`), true);
});

await test('supabase: a resubmitted request shows earlier reports', async () => {
  await loadRemote({ trustTeam: true });
  await evaluate(`__db.need_resubmissions.push({ need_id: 4, rejection_reason: 'Removed after reports.', reply: 'It is real.', created_at: new Date().toISOString() });
    __db.need_reports.push({ id: 7, need_id: 4, reporter_id: 'reporter-1', reason: 'scam', details: null, status: 'upheld', created_at: new Date().toISOString() },
      { id: 8, need_id: 4, reporter_id: 'reporter-2', reason: 'duplicate', details: null, status: 'upheld', created_at: new Date().toISOString() });
    renderReview()`); await sleep(300);
  check('the reviewer sees it was removed after reports, and why',
    await evaluate(`${reviewItem('Remote pending rent')}.querySelector('.review-removed')?.textContent`),
    'It was removed after 2 reports: ' + (await evaluate(`[REPORT_REASONS.scam, REPORT_REASONS.duplicate].join(', ').toLowerCase()`)) + '.');
});

await test('supabase: Trust Team two-step sign-in, first time', async () => {
  await loadRemote({ trustTeam: true, before: `window.__aal = 'aal1'; window.__factor = 'unverified';` });
  const modalOpen = () => evaluate(`document.getElementById('modal-second-step').classList.contains('open')`);
  check('a Trust Team session without the second step is asked for it, not let in',
    [await modalOpen(), await evaluate(`AppState.user`), await evaluate(`AppState.currentPage`)], [true, null, 'page-landing']);
  check('a setup left unfinished is cleared first', [await calls('auth mfa unenroll'), await calls('auth mfa enroll')], [['factor-old'], ['totp']]);
  check('it shows the steps, a QR code and the key grouped in fours', await evaluate(`[!document.getElementById('second-step-setup').hidden,
    document.getElementById('second-step-qr').src.startsWith('data:image/svg+xml'), document.getElementById('second-step-secret').textContent]`),
    [true, true, 'JBSW Y3DP EHPK 3PXP']);
  check('the code field is for one-time codes', await evaluate(`[document.activeElement.id, document.activeElement.autocomplete, document.activeElement.inputMode]`),
    ['second-step-code', 'one-time-code', 'numeric']);
  await key('Escape', 'Escape', 27);
  await evaluate(`document.getElementById('modal-second-step').click()`);
  check('Escape and clicking outside do not skip it', await modalOpen(), true);

  await setValue('second-step-code', '12ab34');
  check('only digits can be typed', await evaluate(`document.getElementById('second-step-code').value`), '1234');
  await evaluate(`document.getElementById('second-step-form').requestSubmit()`); await sleep(100);
  check('a short code is refused here', await lastToast(), 'Enter the 6-digit code from your authenticator app.');
  await setValue('second-step-code', '999999');
  await evaluate(`document.getElementById('second-step-form').requestSubmit()`); await sleep(300);
  check('a wrong code says what to do', [await lastToast(), await modalOpen()],
    ["That code didn't work. Codes change every 30 seconds, so enter the one showing now.", true]);
  await setValue('second-step-code', '123456');
  await evaluate(`document.getElementById('second-step-form').requestSubmit()`); await sleep(600);
  check('the right code opens the review queue', [await modalOpen(), await evaluate(`AppState.currentPage`), await evaluate(`AppState.user.secondStep`)],
    [false, 'page-review', null]);
  check('and says it is on', await evaluate(`[...document.querySelectorAll('.toast')].some(t => t.textContent.includes('Two-step sign-in is on'))`), true);
});

await test('supabase: Trust Team two-step sign-in, returning', async () => {
  await loadRemote({ trustTeam: true, before: `window.__aal = 'aal1'; window.__factor = 'verified';` });
  check('only the code is asked for', [await evaluate(`document.getElementById('modal-second-step').classList.contains('open')`),
    await evaluate(`document.getElementById('second-step-setup').hidden`), await calls('auth mfa enroll')], [true, true, []]);
  await evaluate(`document.getElementById('second-step-logout').click()`); await sleep(300);
  check('Log out leaves instead', [await evaluate(`document.getElementById('modal-second-step').classList.contains('open')`),
    await evaluate(`AppState.currentPage`), (await calls('auth signOut')).length], [false, 'page-landing', 1]);
});

await test('supabase: ordinary accounts have no second step', async () => {
  await loadRemote();
  check('they go straight in', [await evaluate(`document.getElementById('modal-second-step').classList.contains('open')`), await evaluate(`AppState.currentPage`),
    await calls('auth mfa level')], [false, 'page-discover', []]);
});

await test('supabase: Trust Team overview', async () => {
  await loadRemote({ trustTeam: true });
  await evaluate(`navigate('page-review', { onEnter: renderReview })`); await sleep(500);
  const stats = () => evaluate(`[...document.querySelectorAll('#overview-grid .overview-stat')].map(c => [...c.children].map(e => e.textContent))`);
  check('it shows the money and how fast the team works', await stats(), [
    ['Raised', 'GH₵ 2,300.50', 'GH₵ 800 in 30 days'], ['Paid out', 'GH₵ 500', '1 request'],
    ['Taking gifts', '3', '1 ending this week'], ['Gifts', '14', 'from 9 donors'],
    ['Time to review', '5.5 hrs', 'on average'], ['Time to pay out', '30 hrs', 'after the last gift']]);
  check('as a list of terms for screen readers, under a heading', await evaluate(`[document.getElementById('overview-grid').tagName,
    document.querySelectorAll('#overview-grid dt').length, document.getElementById('overview-title').textContent]`), ['DL', 6, 'Overview']);
  check('tabs with work waiting stand out', await evaluate(`[...document.querySelectorAll('.review-tab.has-work')].map(t => t.dataset.reviewFilter)`), ['pending', 'payout', 'reported']);
  check('the tabs come in two labelled groups', await evaluate(`[...document.querySelectorAll('.review-tab-group')].map(g => [g.querySelector('.review-tab-label').textContent, g.querySelectorAll('.review-tab').length])`),
    [['Team queue', 3], ['Your decisions', 3]]);
  await evaluate(`__overview = { pending: 0, toPayOut: 0, openReports: 0, paused: 2, open: 0, endingSoon: 0, raised: 0, raised30: 0, paidOut: 0, paidCount: 0, gifts: 0, donors: 0, reviewHours: 0.2, payoutHours: 100 }; renderTrustOverview()`); await sleep(200);
  check('short and long times read well', await evaluate(`[...document.querySelectorAll('#overview-grid .overview-value')].slice(-2).map(e => e.textContent)`), ['12 min', '4.2 days']);
  check('paused requests are called out', await evaluate(`document.querySelector('.overview-note.is-warn')?.textContent`), '2 paused by reports');
  await evaluate(`__fail['rpc trust_overview'] = { message: 'boom' }; renderTrustOverview()`); await sleep(200);
  check('if it fails, the queue still works without it', [await evaluate(`document.getElementById('trust-overview').hidden`), await evaluate(`document.querySelectorAll('[data-review-filter]').length`)], [true, 6]);
  for (const w of [320, 375, 1440]) {
    await evaluate(`delete __fail['rpc trust_overview']; renderTrustOverview()`);
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: w < 900 }); await sleep(300);
    check(`overview ${w}px fits`, await evaluate(`document.getElementById('overview-grid').getBoundingClientRect().right <= ${w}`), true);
  }
});

await test('supabase: account settings', async () => {
  await loadRemote();
  await evaluate(`navigate('page-profile', { onEnter: renderProfile })`); await sleep(300);
  check('opened from a file, there are no phone notifications', await evaluate(`document.getElementById('push-row').hidden`), true);
  /* Stand in for the browser's push service, as on a real https site */
  await evaluate(`(() => {
    let sub = null;
    const fake = { endpoint: 'https://push.example.com/send/1', toJSON: () => ({ endpoint: 'https://push.example.com/send/1', keys: { p256dh: 'p'.repeat(40), auth: 'a'.repeat(16) } }),
      unsubscribe: async () => { sub = null; return true; } };
    const reg = { pushManager: { getSubscription: async () => sub, subscribe: async o => { window.__pushKeyLength = o.applicationServerKey.length; sub = fake; return fake; } } };
    window.__permission = 'default';
    Object.defineProperty(Notification, 'permission', { configurable: true, get: () => __permission });
    Notification.requestPermission = async () => (__permission = window.__answer || 'granted');
    Object.defineProperty(navigator.serviceWorker, 'ready', { configurable: true, get: () => Promise.resolve(reg) });
    navigator.serviceWorker.getRegistration = async () => reg;
    window.pushAvailable = () => true;
    Backend.pushKey = 'BLadUKdc8hHcnav7kaJkZ3g5yEM5SHL4etC3fcxYx7E2f-L3NPzaZB3JeNspfIkaXlF3pfIGYHj93H5mXMdqMIs';
  })(); renderProfile()`); await sleep(200);
  check('the account section lists each setting', await evaluate(`[...document.querySelectorAll('.account-row')].filter(r => !r.hidden).map(r => r.querySelector('strong').textContent)`),
    ['Phone notifications', 'Password', 'Your data', 'Log out', 'Delete account']);
  const pushState = () => evaluate(`[document.getElementById('btn-push').textContent, document.getElementById('push-status').textContent.split('.')[0]]`);
  check('phone notifications start off', await pushState(), ['Turn on', 'Get a notification on this device when something happens, even with SwipeHelp closed']);
  await evaluate(`window.__answer = 'denied'; document.getElementById('btn-push').click()`); await sleep(300);
  check('if the browser says no, it explains how to allow them', [await lastToast(), await evaluate(`document.getElementById('btn-push').disabled`)],
    ["Notifications are blocked for SwipeHelp in this browser. Allow them in the browser's site settings, then try again.", true]);
  await evaluate(`window.__permission = 'default'; window.__answer = 'granted'; renderProfile()`); await sleep(200);
  await evaluate(`document.getElementById('btn-push').click()`); await sleep(300);
  check('turning them on saves this device with the site key', [await calls('rpc save_push_subscription'), await evaluate(`__pushKeyLength`), await pushState()],
    [[{ p_endpoint: 'https://push.example.com/send/1', p_p256dh: 'p'.repeat(40), p_auth: 'a'.repeat(16) }], 65, ['Turn off', 'On for this device']]);
  await evaluate(`document.getElementById('btn-push').click()`); await sleep(300);
  check('turning them off forgets this device', [await calls('rpc remove_push_subscription'), (await pushState())[0]],
    [[{ p_endpoint: 'https://push.example.com/send/1' }], 'Turn on']);
  await evaluate(`document.getElementById('btn-push').click()`); await sleep(300);

  await evaluate(`document.getElementById('btn-change-password').click()`); await sleep(200);
  check('Change opens the password form, worded for a change',
    [await evaluate(`document.getElementById('modal-new-password').classList.contains('open')`), await evaluate(`document.getElementById('new-password-title').textContent`)],
    [true, 'Change your password']);
  await setValue('new-password', 'new-horse-battery'); await setValue('new-password-confirm', 'new-horse-battery');
  await evaluate(`document.getElementById('new-password-form').requestSubmit()`); await sleep(300);
  check('and saves it', [await calls('auth updateUser'), await lastToast()], [[['password']], 'Your password has been changed.']);

  await evaluate(`window.__downloads = []; URL.createObjectURL = b => { __downloads.push(b); return 'blob:test'; }; HTMLAnchorElement.prototype.click = function () { __downloads.push(this.download); };
    document.getElementById('btn-download-data').click()`); await sleep(200);
  const exported = await evaluate(`(async () => [__downloads[1], JSON.parse(await __downloads[0].text())])()`);
  check('Download saves a dated JSON file', /^swipehelp-my-data-\d{4}-\d\d-\d\d\.json$/.test(exported[0]), true);
  check('with the profile, requests, gifts, saved, reports and notifications', [Object.keys(exported[1]), exported[1].profile, exported[1].savedRequests],
    [['exportedAt', 'profile', 'requests', 'gifts', 'savedRequests', 'reportedRequests', 'notifications'],
      { name: 'Kofi Asante', email: 'kofi@example.com', role: 'donor', trustTeam: false }, [{ id: 3, title: 'Remote rent' }]]);

  await evaluate(`window.__deleteBlocker = "One of your requests has received gifts and hasn't been paid out yet."; document.getElementById('btn-delete-account').click()`); await sleep(300);
  check('a reason it cannot be deleted yet is shown instead of the form',
    await evaluate(`[document.getElementById('delete-blocked').textContent, document.getElementById('delete-account-form').hidden]`),
    ["One of your requests has received gifts and hasn't been paid out yet.", true]);
  await evaluate(`closeModals(); window.__deleteBlocker = null; document.getElementById('btn-delete-account').click()`); await sleep(300);
  check('otherwise it explains what goes and what stays', await evaluate(`[document.getElementById('delete-account-form').hidden, document.querySelectorAll('.delete-list li').length, document.activeElement.id]`),
    [false, 4, 'delete-confirm']);
  await setValue('delete-confirm', 'delete it');
  await evaluate(`document.getElementById('delete-account-form').requestSubmit()`); await sleep(200);
  check('it needs DELETE typed', [await lastToast(), await calls('rpc delete_my_account')], ['Type DELETE to confirm.', []]);
  await setValue('delete-confirm', 'delete');
  await evaluate(`document.getElementById('delete-account-form').requestSubmit()`); await sleep(500);
  check('then the account is deleted and you are signed out', [(await calls('rpc delete_my_account')).length, await calls('auth signOut'),
    await evaluate(`AppState.currentPage`), await lastToast()], [1, ['local'], 'page-landing', 'Your account has been deleted.']);
  check('and this device stops getting its notifications', (await calls('rpc remove_push_subscription')).length, 2);
});

await test('supabase: Trust Team settings', async () => {
  await loadRemote({ trustTeam: true });
  await evaluate(`navigate('page-profile', { onEnter: renderProfile })`); await sleep(300);
  check('no Delete for Trust Team accounts', await evaluate(`document.getElementById('delete-row').hidden`), true);
  check('the Trust Team section mentions two-step sign-in', await evaluate(`document.getElementById('profile-trust').textContent.includes('Two-step sign-in is on')`), true);
});

await test('demo: settings without a backend', async () => {
  await load(1440);
  await evaluate(`navigate('page-profile', { onEnter: renderProfile })`); await sleep(200);
  check('no phone notifications in demo mode', await evaluate(`document.getElementById('push-row').hidden`), true);
});

await test('share your impact', async () => {
  await load(1440);
  await evaluate(`navigate('page-activity', { onEnter: renderActivity })`); await sleep(200);
  check('nothing to share before giving', await evaluate(`document.getElementById('share-impact-row').hidden`), true);
  await evaluate(`AppState.addToActivity({ type: 'donation', needId: AppState.needs[0].id, title: AppState.needs[0].title, name: AppState.needs[0].name, amount: 50 });
    AppState.addToActivity({ type: 'donation', needId: AppState.needs[1].id, title: AppState.needs[1].title, name: AppState.needs[1].name, amount: 25.5 });
    renderActivity()`);
  check('after giving, it can be shared', await evaluate(`document.getElementById('share-impact-row').hidden`), false);
  await evaluate(`document.getElementById('btn-share-impact').click()`); await sleep(800);
  const preview = () => evaluate(`(() => { const i = document.getElementById('impact-preview'); return [i.src.startsWith('blob:'), i.alt, i.naturalWidth]; })()`);
  check('it draws a square picture, without the amount by default', await preview(), [true, "I've helped 2 people on SwipeHelp.", 1080]);
  await evaluate(`(() => { const c = document.getElementById('impact-amount'); c.checked = true; c.dispatchEvent(new Event('change')); })()`); await sleep(600);
  check('the amount can be added', (await preview())[1], "I've helped 2 people on SwipeHelp, GH₵ 75.50 given.");
  await evaluate(`window.__saved = []; const realURL = URL.createObjectURL.bind(URL); URL.createObjectURL = b => { __saved.push(b.type); return realURL(b); };
    HTMLAnchorElement.prototype.click = function () { __saved.push(this.download); }; document.getElementById('btn-impact-download').click()`);
  check('Download saves it as a PNG', await evaluate(`__saved`), ['image/png', 'swipehelp-impact.png']);
  await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 800, deviceScaleFactor: 1, mobile: true }); await sleep(200);
  check('the dialog fits a phone', await evaluate(`document.querySelector('#modal-share-impact .modal-box').getBoundingClientRect().right <= 375`), true);
});

check('no script errors on the page', pageErrors, []);
await send('Browser.close').catch(() => {});
ws.close();
browser.kill();
/* Chrome can hold the profile for a moment after exiting */
for (let i = 0; i < 20; i++) {
  try { fs.rmSync(profile, { recursive: true, force: true }); break; } catch { await sleep(250); }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
