/* =====================================================
   SwipeHelp – Page Controllers
   Each section manages its own page render/logic
   ===================================================== */

/* ============================================================
   MODALS & LANDING PAGE HELPERS
   ============================================================ */
let modalOpener = null;

function openModal(modalId) {
  const m = document.getElementById(modalId);
  if (!m) return;
  /* Remember what opened the first modal, so closing returns focus there */
  if (!document.querySelector('.modal-overlay.open')) modalOpener = document.activeElement;
  closeModals(false, true);
  document.body.classList.add('modal-open');
  m.classList.add('open');
  const firstInput = m.querySelector('input:not([type="radio"])');
  if (firstInput) setTimeout(() => firstInput.focus(), 150);
}

/* A locked modal (two-step sign-in) stays open until it is finished or left with `force` */
function closeModals(restoreFocus = true, force = false) {
  if (!force && document.querySelector('.modal-overlay.open[data-locked]')) return;
  const wasOpen = !!document.querySelector('.modal-overlay.open');
  document.querySelectorAll('.modal-overlay').forEach(m => m.classList.remove('open'));
  document.body.classList.remove('modal-open');
  if (restoreFocus === false) return;
  if (wasOpen && modalOpener && document.contains(modalOpener)) modalOpener.focus();
  modalOpener = null;
}

/* Keep Tab and Shift+Tab inside an open modal */
function trapModalFocus(e) {
  const box = document.querySelector('.modal-overlay.open .modal-box');
  if (!box) return;
  const items = [...box.querySelectorAll('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])')]
    .filter(el => !el.disabled && el.getClientRects().length > 0);
  if (!items.length) return;
  const first = items[0];
  const last  = items[items.length - 1];
  if (!box.contains(document.activeElement)) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  } else if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

/* The landing page's menu on small screens */
function setLandingMenu(open) {
  const menu = document.getElementById('lh-menu');
  if (!menu) return;
  menu.hidden = !open;
  document.getElementById('lh-hamburger')?.setAttribute('aria-expanded', String(open));
}

function selectRole(role) {
  document.querySelectorAll('.role-card').forEach(c => {
    const radio = c.querySelector('input[type="radio"]');
    if (radio && radio.value === role) {
      c.classList.add('selected');
      radio.checked = true;
    } else {
      c.classList.remove('selected');
      if (radio) radio.checked = false;
    }
  });
}

function initModals() {
  // Header buttons
  document.getElementById('open-login')?.addEventListener('click', () => openModal('modal-login'));
  document.getElementById('open-register')?.addEventListener('click', () => openModal('modal-register'));
  document.getElementById('switch-to-login')?.addEventListener('click', () => openModal('modal-login'));
  document.getElementById('switch-to-register')?.addEventListener('click', () => openModal('modal-register'));

  // Close buttons
  document.getElementById('close-login')?.addEventListener('click', () => closeModals());
  document.getElementById('close-register')?.addEventListener('click', () => closeModals());

  // Overlay backdrop click to close
  document.querySelectorAll('.modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeModals();
    });
  });

  // ESC to close
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !document.getElementById('lh-menu')?.hidden) {
      setLandingMenu(false);
      document.getElementById('lh-hamburger')?.focus();
      return;
    }
    if (e.key === 'Escape') closeModals();
    if (e.key === 'Tab') trapModalFocus(e);
  });

  document.getElementById('forgot-password')?.addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('reset-email').value = document.getElementById('login-email').value.trim();
    openModal('modal-reset');
  });
  document.querySelectorAll('[data-close-modal]').forEach(btn => btn.addEventListener('click', () => closeModals()));
  document.querySelectorAll('[data-open-modal]').forEach(btn => btn.addEventListener('click', () => openModal(btn.dataset.openModal)));

  // Hero CTAs
  document.getElementById('hero-donate')?.addEventListener('click', () => {
    selectRole('donor');
    openModal('modal-register');
  });
  document.getElementById('hero-post')?.addEventListener('click', () => {
    selectRole('seeker');
    openModal('modal-register');
  });

  // Section CTAs
  document.getElementById('fw-donate')?.addEventListener('click', () => {
    selectRole('donor');
    openModal('modal-register');
  });
  document.getElementById('fw-post')?.addEventListener('click', () => {
    selectRole('seeker');
    openModal('modal-register');
  });

  // Bottom CTA banner
  document.getElementById('cta-donate')?.addEventListener('click', () => {
    selectRole('donor');
    openModal('modal-register');
  });
  document.getElementById('cta-post')?.addEventListener('click', () => {
    selectRole('seeker');
    openModal('modal-register');
  });

  // Footer links
  document.getElementById('fl-discover')?.addEventListener('click', (e) => {
    e.preventDefault();
    openModal('modal-login');
  });
  document.getElementById('fl-post')?.addEventListener('click', (e) => {
    e.preventDefault();
    selectRole('seeker');
    openModal('modal-register');
  });

  // Mobile menu
  const menuButton = document.getElementById('lh-hamburger');
  const menu = document.getElementById('lh-menu');
  menuButton?.addEventListener('click', () => setLandingMenu(menu.hidden));
  menu?.querySelectorAll('a').forEach(a => a.addEventListener('click', () => setLandingMenu(false)));
  menu?.querySelectorAll('[data-menu-open]').forEach(btn => btn.addEventListener('click', () => {
    setLandingMenu(false);
    menuButton.focus();
    openModal(btn.dataset.menuOpen);
  }));
  /* A tap outside the header, or growing to the desktop layout, closes it */
  document.addEventListener('click', (e) => {
    if (menu && !menu.hidden && !e.target.closest('#landing-header')) setLandingMenu(false);
  });
  window.matchMedia('(min-width: 900px)').addEventListener('change', (e) => { if (e.matches) setLandingMenu(false); });

  // App Logo returns to Discover or Landing
  document.querySelector('.desktop-nav .nav-logo')?.addEventListener('click', () => {
    navigate('page-discover', { onEnter: renderDiscover });
  });

  // The avatar opens the profile, which holds Log out
  document.querySelectorAll('.avatar, .nav-avatar').forEach(av => {
    av.addEventListener('click', () => navigate('page-profile', { onEnter: renderProfile }));
  });

  document.getElementById('btn-logout')?.addEventListener('click', async (e) => {
    const button = e.currentTarget;
    setBusy(button, true, 'Logging out…');
    try {
      /* The next person on this device shouldn't get this account's notifications */
      await turnOffPush().catch(() => {});
      await Backend.signOut();
    } catch (err) {
      showToast(err.message, 'error');
      return;
    } finally {
      setBusy(button, false);
    }
    leaveApp('Logged out');
  });
}

/* Show a button as busy while a request is in flight */
function setBusy(button, busy, busyLabel) {
  if (!button) return;
  if (busy) {
    button.dataset.label = button.textContent;
    button.textContent = busyLabel;
    button.disabled = true;
  } else {
    button.textContent = button.dataset.label || button.textContent;
    button.disabled = false;
  }
}

/* Signed in: open the app and, with a backend, load the user's data */
async function enterApp(user, page = 'page-discover') {
  if (user.secondStep) {
    await openSecondStep(user);
    return;
  }
  AppState.user = user;
  /* Nothing from the landing page stays open over the app */
  closeModals(false);
  setLandingMenu(false);
  document.getElementById('shared-need').hidden = true;
  updateAvatar();
  const onEnter = page === 'page-post' ? initPostNeed : page === 'page-discover' ? renderDiscover : undefined;
  navigate(page, { onEnter });
  if (Backend.mode !== 'demo') {
    await loadAppData();
    startLiveUpdates();
  }
  openSharedNeed();
}

async function loadAppData() {
  AppState.loading = true;
  AppState.loadError = '';
  if (AppState.currentPage === 'page-discover') renderDiscover();
  try {
    const [needs, mine] = await Promise.all([Backend.loadNeeds(), Backend.loadMyState()]);
    const copyRequested = new Set(mine.copyRequested);
    needs.forEach(n => { n.accessRequested = copyRequested.has(n.id); });
    Object.assign(AppState, {
      needs,
      saved:       mine.saved,
      skipped:     new Set(mine.skipped),
      contributed: new Set(mine.activity.map(a => a.needId)),
      activityLog: mine.activity,
      myRequests:  mine.myRequests,
      payouts:     new Map(mine.payouts.map(p => [p.needId, p])),
      updates:     groupUpdates(mine.updates),
      reported:    new Set(mine.reported),
      viewPassed:  new Set(),
      lastAction:  null,
    });
  } catch (err) {
    AppState.loadError = err.message;
  } finally {
    AppState.loading = false;
  }
  if (window._updateSidebarImpact) window._updateSidebarImpact();
  if (AppState.currentPage === 'page-discover') renderDiscover();
  if (AppState.currentPage === 'page-activity') renderActivity();
  if (AppState.currentPage === 'page-profile') renderProfile();
  await loadNotifications();
}

/* Another window signed in as someone else. The browser shares one session between windows, so
   follow it rather than keep showing the old account. */
async function switchAccount(user) {
  stopLiveUpdates();
  closeNotifications(false);
  AppState.reset();
  syncSearchControls();
  renderBells();
  setFilter('all');
  showToast(`You signed in as ${user.name} in another window, so this window has switched to that account.`);
  await enterApp(user);
}

function leaveApp(message) {
  stopLiveUpdates();
  closeModals(false, true);
  closeProfileEdit();
  closeNotifications(false);
  AppState.reset();
  syncSearchControls();
  renderBells();
  updateAvatar();
  setFilter('all');
  if (window._updateSidebarImpact) window._updateSidebarImpact();
  navigate('page-landing');
  if (message) showToast(message);
}

/* ============================================================
   AUTH – Login
   ============================================================ */
function initLogin() {
  const form = document.getElementById('login-form');
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email    = form.email.value.trim();
    const password = form.password.value;
    if (!email || !password) { showToast('Please fill in all fields.', 'error'); return; }

    const button = form.querySelector('[type="submit"]');
    setBusy(button, true, 'Logging in…');
    try {
      const user = await Backend.signIn({ email, password });
      closeModals(false);
      form.reset();
      showToast('Welcome back! 👋', 'success');
      await enterApp(user);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(button, false);
    }
  });

  /* Password toggle */
  document.getElementById('toggle-login-pw')?.addEventListener('click', () => {
    const inp = document.getElementById('login-password');
    inp.type = inp.type === 'password' ? 'text' : 'password';
  });
}

/* ============================================================
   AUTH – Register
   ============================================================ */
function initRegister() {
  const form = document.getElementById('register-form');
  if (!form) return;

  /* Role cards */
  document.querySelectorAll('.role-card').forEach(card => {
    card.addEventListener('click', () => {
      document.querySelectorAll('.role-card').forEach(c => {
        c.classList.remove('selected');
        c.querySelector('input')?.removeAttribute('checked');
      });
      card.classList.add('selected');
      const radio = card.querySelector('input[type="radio"]');
      if (radio) radio.checked = true;
    });
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name  = form.fullname.value.trim();
    const email = form.email.value.trim();
    const pw    = form.password.value;
    if (!name || !email || !pw) { showToast('Please fill in all fields.', 'error'); return; }
    if (pw.length < 8) { showToast('Password must be at least 8 characters.', 'error'); return; }

    const role   = form.role.value;
    const button = form.querySelector('[type="submit"]');
    setBusy(button, true, 'Creating account…');
    try {
      const { user, needsConfirmation } = await Backend.signUp({ name, email, password: pw, role });
      form.reset();
      selectRole('seeker');
      if (needsConfirmation) {
        openModal('modal-login');
        document.getElementById('login-email').value = email;
        showToast('Account created. Check your email for a confirmation link, then log in.', 'success');
        return;
      }
      closeModals(false);
      showToast('Account created! Welcome to SwipeHelp', 'success');
      await enterApp(user, role === 'seeker' ? 'page-post' : 'page-discover');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(button, false);
    }
  });
}

/* ============================================================
   DISCOVER – Swipe Feed
   ============================================================ */
let swipeEngine = null;

function isNeedExpired(deadlineStr) {
  if (!deadlineStr || /open/i.test(deadlineStr)) return false;
  const parsed = new Date(deadlineStr);
  if (isNaN(parsed.getTime())) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  parsed.setHours(23, 59, 59, 999);
  return parsed < today;
}

function findNeed(id) {
  return AppState.needs.find(n => n.id === id) || null;
}

function roundMoney(n) {
  return Math.round(n * 100) / 100;
}

function remainingFor(need) {
  return Math.max(roundMoney(need.goal - need.amount), 0);
}

/* Why a request can't take money right now, or '' when it can */
function contributeBlockedReason(need) {
  if (!need) return 'This request is no longer available.';
  if (need.paidOutAt) return 'This request has been paid out, so it can no longer take contributions.';
  if (need.heldAt) return 'This request is paused while the Trust Team looks into reports about it.';
  if (isNeedExpired(need.deadline)) return 'This request has expired, so it can no longer take contributions.';
  if (remainingFor(need) <= 0) return 'This request is already fully funded.';
  return '';
}

function isSavedView() {
  return AppState.activeFilter === 'saved';
}

function isContributedView() {
  return AppState.activeFilter === 'contributed';
}

/* Requests the user has given to, most recent gift first */
function contributedIds() {
  return [...new Set(AppState.activityLog.filter(e => e.type === 'donation').map(e => e.needId))]
    .filter(id => AppState.contributed.has(id) && findNeed(id));
}

/* What the user has given to one request in total */
function givenTo(needId) {
  return roundMoney(AppState.activityLog
    .filter(e => e.type === 'donation' && e.needId === needId)
    .reduce((sum, e) => sum + e.amount, 0));
}

/* Requests still to show in the feed: not skipped, saved or paid */
function isOpenInFeed(need) {
  return !AppState.skipped.has(need.id) && !AppState.saved.includes(need.id) && !AppState.contributed.has(need.id);
}

/* The cards for the current filter, in order; the first one is on screen */
function discoverList() {
  const filter = AppState.activeFilter;
  if (filter === 'saved') {
    return AppState.saved.map(findNeed)
      .filter(n => n && !AppState.contributed.has(n.id) && !AppState.viewPassed.has(n.id) && matchesSearch(n));
  }
  if (filter === 'contributed') {
    return contributedIds().filter(id => !AppState.viewPassed.has(id)).map(findNeed).filter(matchesSearch);
  }
  const list = AppState.needs.filter(n => isOpenInFeed(n) && (filter === 'all' || n.category === filter) && matchesSearch(n));
  /* A request opened from a shared link comes first, even if it was skipped or saved before */
  const shared = filter === 'all' && AppState.sharedNeedId && !searchActive() ? findNeed(AppState.sharedNeedId) : null;
  return shared ? [shared, ...list.filter(n => n !== shared)] : list;
}

function renderDiscover() {
  updateAvatar();
  const container = document.getElementById('swipe-container');
  const noCards   = document.getElementById('no-cards-state');
  if (!container) return;

  container.innerHTML = '';
  noCards.classList.remove('show');
  document.querySelector('.swipe-actions')?.classList.remove('is-hidden');
  document.querySelector('.desktop-swipe-hint')?.classList.remove('is-hidden');
  document.querySelector('.swipe-hint')?.classList.remove('is-hidden');
  if (window._updateFilterCounts) window._updateFilterCounts();
  renderUndoBar();

  if (AppState.loading || AppState.loadError) {
    showNoCards();
    return;
  }

  const need = discoverList()[0];
  if (!need) {
    showNoCards();
    return;
  }

  if (window._updateAsidePanel) window._updateAsidePanel(need);
  container.appendChild(buildNeedCard(need));
  updateActionButtons(need);

  if (!swipeEngine) {
    swipeEngine = new SwipeEngine({
      cardSelector: '.need-card',
      threshold: 70,
      /* Saving doesn't apply to requests already given to */
      canSwipe:     (direction, card) => direction === 'right' ? allowContribute(card) : !(direction === 'up' && isContributedView()),
      onSwipeRight: (card) => handleSwipeRight(card),
      onSwipeLeft:  (card) => handleSwipeLeft(card),
      onSwipeUp:    (card) => handleSwipeUp(card),
    });
  }

  /* Buttons behave exactly like swiping and the keyboard shortcuts */
  document.getElementById('btn-pass').onclick       = () => swipeEngine.triggerSwipe('left');
  document.getElementById('btn-save').onclick       = () => swipeEngine.triggerSwipe('up');
  document.getElementById('btn-contribute').onclick = () => swipeEngine.triggerSwipe('right');
}

function allowContribute(card) {
  const reason = contributeBlockedReason(findNeed(Number(card.dataset.id)));
  if (reason) showToast(reason, 'error');
  return !reason;
}

/* Contribute says why it can't be used; Save becomes Remove in the saved view */
function updateActionButtons(need) {
  const blocked    = contributeBlockedReason(need);
  const contribute = document.getElementById('btn-contribute');
  contribute.textContent = !blocked ? 'Contribute'
    : need.paidOutAt ? 'Paid out' : need.heldAt ? 'Paused' : isNeedExpired(need.deadline) ? 'Expired' : 'Fully funded';
  contribute.setAttribute('aria-disabled', blocked ? 'true' : 'false');
  contribute.classList.toggle('is-blocked', !!blocked);

  const contributedView = isContributedView();
  contribute.textContent = !blocked ? (contributedView ? 'Give again' : 'Contribute') : contribute.textContent;
  document.getElementById('btn-save').hidden = contributedView;
  document.querySelectorAll('.save-hint').forEach(el => { el.hidden = contributedView; });

  const saveLabel = isSavedView() ? 'Remove from saved' : 'Save for later';
  document.querySelector('#btn-save span').textContent = saveLabel;
  document.getElementById('btn-save').title = `${saveLabel} (Space key)`;
  document.querySelectorAll('.save-action-label').forEach(el => { el.textContent = saveLabel; });
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function downloadProofSummary(need) {
  const summaryText = [
    'SwipeHelp — Verification Record',
    '===============================',
    `Request: ${need.title}`,
    `Requester: ${need.name} (${need.location})`,
    `Category: ${need.category}`,
    `Goal: ${formatGHS(need.goal)} | Raised so far: ${formatGHS(need.amount)}`,
    `Direct payout to: ${need.payoutTo || 'Verified institution'}`,
    `Document on file: ${need.proof} (${need.proofType || 'File'})`,
    `Verification status: ${need.verified ? 'Verified' : 'Pending review'}`,
    ...VERIFICATION_CHECKS.map(([key, done, pending]) => `  ${need.checks?.[key] ? '[x] ' + done : '[ ] ' + pending}`),
    `Reviewed by: ${need.verifiedBy || 'SwipeHelp Trust Team'}`,
    `Review scope: ${need.verifiedHow || 'Private identity and documentation check'}`,
    '',
    need.verified
      ? 'Privacy note: This record confirms the checks completed without exposing'
      : 'Note: Verification is still in progress. This record shows its status without exposing',
    'personal IDs or the original document. To ask for a redacted copy, use "Request',
    'redacted copy" on the card. Requests are reviewed by the SwipeHelp Trust Team.',
  ].join('\n');

  const blob = new Blob([summaryText], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `swipehelp-verification-${need.id}.txt`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('Verification record downloaded (.txt)', 'success');
}

const STORY_PREVIEW_LENGTH = 160;

/* Story text shown up front, and the rest revealed by the More button.
   Requests may supply `storyMore`; otherwise long stories are split at a word. */
function splitStory(need) {
  const story = need.story || '';
  if (need.storyMore) return { preview: story, rest: need.storyMore, cut: false };
  if (story.length <= STORY_PREVIEW_LENGTH) return { preview: story, rest: '', cut: false };
  const space = story.lastIndexOf(' ', STORY_PREVIEW_LENGTH);
  const at = space > 0 ? space : STORY_PREVIEW_LENGTH;
  return { preview: story.slice(0, at), rest: story.slice(at), cut: true };
}

function buildStory(need) {
  const { preview, rest, cut } = splitStory(need);
  if (!rest) return `<p class="story">${escapeHtml(preview)}</p>`;
  const gap = cut ? '' : ' ';
  return `<p class="story">${escapeHtml(preview)}${cut ? '<span class="story-ellipsis">…</span>' : ''}<span id="story-rest" hidden>${gap}${escapeHtml(rest)}</span> <button type="button" class="read-more-btn" aria-expanded="false" aria-controls="story-rest" aria-label="More about this need" data-no-swipe>More</button></p>`;
}

function initStoryToggle(card) {
  const btn = card.querySelector('.read-more-btn');
  btn?.addEventListener('click', () => {
    const rest = card.querySelector('#story-rest');
    const ellipsis = card.querySelector('.story-ellipsis');
    const expanded = rest.hidden;
    const label = expanded ? 'Less' : 'More';
    rest.hidden = !expanded;
    if (ellipsis) ellipsis.hidden = expanded;
    btn.textContent = label;
    btn.setAttribute('aria-expanded', expanded);
    btn.setAttribute('aria-label', `${label} about this need`);
  });
}

/* The document behind the request, as one line; its actions open underneath */
function buildProofRow(need, proofName, hasDoc, actionsHtml, explainHtml) {
  const status = hasDoc
    ? (need.proofUrl || need.ownerId === AppState.user?.id ? 'File ready to download' : `${escapeHtml(need.proofType || 'PDF')} · Preview hidden for privacy`)
    : 'No document uploaded yet';
  const info = `
        <span class="proof-info">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2-2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
          <span class="proof-text">
            <strong>${escapeHtml(proofName)}</strong>
            <span>${status}</span>
          </span>
        </span>`;
  if (!actionsHtml && !explainHtml) return `<div class="proof-row"><div class="proof-top">${info}</div></div>`;
  return `
    <details class="proof-row proof-collapsible">
      <summary class="proof-top" data-no-swipe>${info}
        <span class="proof-toggle">Document options</span>
      </summary>
      <div class="proof-body">
        ${actionsHtml ? `<div class="proof-actions">${actionsHtml}</div>` : ''}
        ${explainHtml}
      </div>
    </details>`;
}

/* Progress told as what's left and who has already helped */
function buildProgressStory(need, expired) {
  const percent   = pct(need.amount, need.goal);
  const remaining = remainingFor(need);
  const days      = daysLeft(need.deadline);
  let time = '';
  if (!expired && days !== null && remaining > 0) {
    const label = days === 0 ? 'Last day' : `${days} ${days === 1 ? 'day' : 'days'} left`;
    time = `<span class="time-left${days <= 7 ? ' is-urgent' : ''}">⏰ ${label}</span>`;
  }
  const still = need.paidOutAt
    ? `Paid out on ${shortDate(need.paidOutAt)}. Thank you to everyone who gave!`
    : remaining <= 0
    ? 'Fully funded. Thank you to everyone who gave!'
    : expired
      ? `This request closed with ${formatGHS(remaining)} still needed.`
      : `<strong>${formatGHS(remaining)}</strong> still needed to help ${escapeHtml(need.name)}`;
  const donors = need.donors || 0;
  const proof = donors === 0
    ? 'Be the first to contribute.'
    : `👥 <strong>${donors} ${donors === 1 ? 'person has' : 'people have'}</strong> already contributed.${remaining > 0 && !expired ? ' Join them.' : ''}`;
  return `
    <div class="stats-row">
      <span class="stats-pct">${percent}% funded</span>
      ${time}
    </div>
    <p class="need-remaining">${still}</p>
    <p class="social-proof">${proof}</p>`;
}

/* The Trust Team's three checks, shown as chips on each card: [key, done label, pending label] */
const VERIFICATION_CHECKS = [
  ['identity', 'ID checked', 'ID check pending'],
  ['document', 'Document checked', 'Document check pending'],
  ['payee', 'Payee confirmed', 'Payee check pending'],
];

function buildCheckChips(need) {
  const checks = need.checks || {};
  const items = VERIFICATION_CHECKS.map(([key, done, pending]) => checks[key]
    ? `<li class="check-chip is-done" data-check="${key}"><span aria-hidden="true">✓</span> ${done}</li>`
    : `<li class="check-chip" data-check="${key}"><span aria-hidden="true">○</span> ${pending}</li>`).join('');
  return `<ul class="check-chips" aria-label="Verification checks">${items}</ul>`;
}

function buildNeedCard(need) {
  const bc        = categoryBadgeClass(need.category);
  const proofName = (need.proof || 'Supporting document').replace(/\s+attached$/i, '');
  const hasDoc    = proofName && !/^no document/i.test(proofName);
  const expired   = isNeedExpired(need.deadline);

  const verifBadge = need.verified
    ? '<span class="verif-pill">✔ Verified</span>'
    : '<span class="verif-pill verif-pill-pending">⏳ Verification pending</span>';

  const expiredBadge = expired
    ? '<span class="verif-pill verif-pill-expired">⏰ Expired</span>'
    : '';

  const heldBadge = need.heldAt && !need.paidOutAt
    ? '<span class="verif-pill verif-pill-held">⏸ Paused for review</span>'
    : '';

  /* Anyone signed in can report a request, except its poster */
  const reported = AppState.reported.has(need.id);
  const reportBtn = AppState.user && !AppState.user.isTrustTeam && !(need.ownerId && need.ownerId === AppState.user.id)
    ? `<button type="button" class="card-report${reported ? ' is-reported' : ''}" data-action="report" data-no-swipe
        aria-disabled="${reported}" aria-label="${reported ? 'You reported this request' : 'Report this request'}">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
          <path d="M4 22V4" /><path d="M4 4h12l-2 4 2 4H4" />
        </svg>${reported ? 'Reported' : 'Report'}
      </button>`
    : '';

  const sharedBadge = need.id === AppState.sharedNeedId
    ? '<span class="verif-pill verif-pill-shared">🔗 Shared with you</span>'
    : '';

  const givenBadge = AppState.contributed.has(need.id) && givenTo(need.id) > 0
    ? `<span class="verif-pill verif-pill-given">💚 You gave ${formatGHS(givenTo(need.id))}</span>`
    : '';

  const verifBy   = escapeHtml(need.verifiedBy || (need.verified ? 'SwipeHelp Trust Team' : 'Pending review'));
  const verifHow  = escapeHtml(need.verifiedHow || (need.verified
    ? 'Requester identity and institutional obligation were privately confirmed by our review team.'
    : 'Documentation submitted; SwipeHelp Trust Team is completing a private review before payout.'));

  let proofActionsHtml = '';
  let proofExplainHtml = '';
  if (need.proofUrl) {
    proofActionsHtml = `
      <a href="${need.proofUrl}" download="${escapeHtml(need.proofFileName || 'supporting-document')}" class="proof-action-btn" data-no-swipe>
        Download document
      </a>`;
  } else if (need.proofPath && need.ownerId && need.ownerId === AppState.user?.id) {
    proofActionsHtml = `
      <button type="button" class="proof-action-btn" data-action="download-own" data-no-swipe>
        Download document
      </button>`;
    proofExplainHtml = '<div class="proof-action-note">Only you and the Trust Team can open this document.</div>';
  } else if (hasDoc) {
    proofActionsHtml = `
      <button type="button" class="proof-action-btn" data-action="download-summary" data-no-swipe>
        Download verification record (.txt)
      </button>
      <button type="button" class="proof-action-btn proof-action-secondary ${need.accessRequested ? 'requested' : ''}" data-action="request-access" data-no-swipe aria-disabled="${need.accessRequested ? 'true' : 'false'}">
        ${need.accessRequested ? 'Copy requested ✓' : 'Request redacted copy'}
      </button>`;
    proofExplainHtml = `
      <details class="proof-help">
        <summary>What will I receive?</summary>
        <div class="proof-action-note">
          <p><strong>Verification record:</strong> a text file listing this request's verification status and checks. It does not include the document.</p>
          <p><strong>Redacted copy:</strong> the Trust Team reviews your request and emails the document, with personal details removed, if approved.</p>
        </div>
      </details>`;
  }

  const deadlineText = daysLeft(need.deadline) !== null
    ? (expired ? ` · Expired (${escapeHtml(need.deadline)})` : ` · Needed by ${escapeHtml(need.deadline)}`)
    : '';

  const div = document.createElement('article');
  div.className = 'need-card';
  div.setAttribute('aria-labelledby', 'need-card-title');
  div.dataset.id = need.id;
  div.dataset.category = need.category;

  div.innerHTML = `
    <div class="stamp stamp-yes" aria-hidden="true">HELP ♥</div>
    <div class="stamp stamp-no" aria-hidden="true">SKIP</div>
    <div class="stamp stamp-save" aria-hidden="true">SAVED</div>
    <div class="card-header">
      <div class="tag-row">
        <span class="badge ${bc}"><span aria-hidden="true">${categoryIcon(need.category)}</span> ${escapeHtml(need.category)}</span>
        ${verifBadge}
        ${expiredBadge}
        ${heldBadge}
        ${givenBadge}
        ${sharedBadge}
        <button type="button" class="card-share" data-action="share" data-no-swipe aria-label="Share this request">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
            <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
            <line x1="8.6" y1="13.5" x2="15.4" y2="17.5" /><line x1="15.4" y1="6.5" x2="8.6" y2="10.5" />
          </svg>Share
        </button>
        ${reportBtn}
      </div>
      ${buildCheckChips(need)}
      <div class="verif-explainer ${need.verified ? '' : 'is-pending'}">
        <strong>${verifBy}:</strong> ${verifHow}
      </div>
      <h3 id="need-card-title">${escapeHtml(need.title)}</h3>
      <p class="meta">${escapeHtml(need.name)} · ${escapeHtml(need.location)}${deadlineText}</p>
      ${buildStory(need)}
    </div>
    ${buildProofRow(need, proofName, hasDoc, proofActionsHtml, proofExplainHtml)}
    <div class="amount-row">
      <span class="amount-big">${formatGHS(need.amount)}</span>
      <span class="amount-goal">raised of ${formatGHS(need.goal)}</span>
    </div>
    ${buildProgressBar(need.amount, need.goal)}
    ${buildProgressStory(need, expired)}
  `;

  initStoryToggle(div);

  div.querySelector('[data-action="share"]').addEventListener('click', (e) => {
    e.stopPropagation();
    shareNeed(need);
  });

  div.querySelector('[data-action="report"]')?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (AppState.reported.has(need.id)) {
      showToast('You have reported this request. The Trust Team will look into it.');
      return;
    }
    openReportModal(need);
  });

  div.querySelector('[data-action="download-own"]')?.addEventListener('click', async (e) => {
    e.stopPropagation();
    try {
      window.location.href = await Backend.proofDownloadUrl(need.proofPath, need.proofFileName);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  div.querySelector('[data-action="download-summary"]')?.addEventListener('click', (e) => {
    e.stopPropagation();
    downloadProofSummary(need);
  });

  const reqBtn = div.querySelector('[data-action="request-access"]');
  reqBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (need.accessRequested) return;
    need.accessRequested = true;
    reqBtn.textContent = 'Copy requested ✓';
    reqBtn.classList.add('requested');
    reqBtn.setAttribute('aria-disabled', 'true'); /* keeps keyboard focus, unlike disabled */
    persist(Backend.requestCopy(need.id), () => { need.accessRequested = false; });
    showToast('Request sent to SwipeHelp Trust Team. They will email a redacted copy if approved.', 'success');
  });

  return div;
}

/* Save a change in the background. If it fails, undo it on screen and say so. */
function persist(promise, revert) {
  promise.catch(err => {
    revert();
    renderDiscover();
    showToast(err.message, 'error');
  });
}

function needFromCard(card) {
  return findNeed(Number(card.dataset.id));
}

function handleSwipeRight(card) {
  const need = needFromCard(card);
  /* Nothing is recorded until payment succeeds, so Back shows this request again */
  renderDiscover();
  openPayPage(need);
}

function handleSwipeLeft(card) {
  const need = needFromCard(card);
  if (!need) return;
  if (need.id === AppState.sharedNeedId) AppState.sharedNeedId = null;
  /* In the Saved and Contributed views, skipping only moves on; it isn't stored */
  const inView = isSavedView() || isContributedView();
  (inView ? AppState.viewPassed : AppState.skipped).add(need.id);
  AppState.lastAction = { type: 'skip', id: need.id, inView };
  if (!inView) persist(Backend.setSkipped(need.id, true), () => AppState.skipped.delete(need.id));
  showToast(`Skipped – ${need.title}`);
  renderDiscover();
}

function handleSwipeUp(card) {
  const need = needFromCard(card);
  if (!need) return;
  if (need.id === AppState.sharedNeedId) AppState.sharedNeedId = null;
  if (isSavedView()) {
    const index = AppState.saved.indexOf(need.id);
    AppState.saved.splice(index, 1);
    AppState.lastAction = { type: 'unsave', id: need.id, index };
    persist(Backend.setSaved(need.id, false), () => AppState.saved.splice(index, 0, need.id));
    showToast(`Removed from saved – ${need.title}`);
  } else {
    AppState.saved.push(need.id);
    AppState.lastAction = { type: 'save', id: need.id };
    persist(Backend.setSaved(need.id, true), () => { AppState.saved = AppState.saved.filter(id => id !== need.id); });
    showToast(`Saved for later – ${need.title}`, 'success');
  }
  renderDiscover();
}

function undoLastAction() {
  const action = AppState.lastAction;
  if (!action) return;
  if (action.type === 'skip') {
    (action.inView ? AppState.viewPassed : AppState.skipped).delete(action.id);
    if (!action.inView) persist(Backend.setSkipped(action.id, false), () => AppState.skipped.add(action.id));
  } else if (action.type === 'save') {
    AppState.saved = AppState.saved.filter(id => id !== action.id);
    persist(Backend.setSaved(action.id, false), () => AppState.saved.push(action.id));
  } else if (action.type === 'unsave') {
    AppState.saved.splice(action.index, 0, action.id);
    persist(Backend.setSaved(action.id, true), () => { AppState.saved = AppState.saved.filter(id => id !== action.id); });
  }
  AppState.lastAction = null;
  const hadFocus = document.activeElement?.id === 'btn-undo';
  renderDiscover();
  if (hadFocus) document.getElementById('btn-pass')?.focus();
  showToast('Undone');
}

function renderUndoBar() {
  const bar    = document.getElementById('undo-bar');
  const action = AppState.lastAction;
  const need   = action && findNeed(action.id);
  if (!bar) return;
  bar.hidden = !need;
  if (!need) return;
  const verb = { skip: 'Skipped', save: 'Saved', unsave: 'Removed from saved' }[action.type];
  bar.querySelector('.undo-text').textContent = `${verb}: ${need.title}`;
}

/* Bring back skipped requests for the current filter */
function showSkippedAgain() {
  const filter = AppState.activeFilter;
  const ids = AppState.needs
    .filter(n => AppState.skipped.has(n.id) && (filter === 'all' || n.category === filter))
    .map(n => n.id);
  ids.forEach(id => AppState.skipped.delete(id));
  persist(Backend.clearSkipped(ids), () => ids.forEach(id => AppState.skipped.add(id)));
  AppState.lastAction = null;
  renderDiscover();
  document.getElementById('btn-pass')?.focus();
}

function showNoCards() {
  const noCards   = document.getElementById('no-cards-state');
  const container = document.getElementById('swipe-container');
  const filter    = AppState.activeFilter;
  const saved     = isSavedView();
  const given     = isContributedView();
  const hasSkipped = !saved && !given && !AppState.loading && AppState.needs.some(n =>
    AppState.skipped.has(n.id) && (filter === 'all' || n.category === filter));

  if (container) container.innerHTML = '';
  if (noCards) {
    const h3 = noCards.querySelector('h3');
    const p  = noCards.querySelector('p');
    document.getElementById('btn-retry').hidden = !AppState.loadError;
    noCards.querySelector('[data-nav="page-post"]').hidden = AppState.loading || !!AppState.loadError;
    if (AppState.loading) {
      h3.textContent = 'Loading requests…';
      p.textContent  = '';
    } else if (AppState.loadError) {
      h3.textContent = "Couldn't load requests";
      p.textContent  = AppState.loadError;
    } else if (searchActive()) {
      h3.textContent = 'No requests match your search';
      p.textContent  = 'Try other words, or clear the search and filters.';
    } else if (saved) {
      h3.textContent = 'No saved requests right now';
      p.textContent  = 'Press Space or tap Save for later on any request to bookmark it here.';
    } else if (given) {
      const any = contributedIds().length > 0;
      h3.textContent = any ? "That's everything you've given to" : 'No contributions yet';
      p.textContent  = any
        ? 'Choose Contributed again to look through them from the start.'
        : 'Requests you give to appear here, so you can follow their progress or give again.';
    } else {
      h3.textContent = filter === 'all' ? "You've seen everything!" : `No more ${filter} requests`;
      p.textContent  = hasSkipped
        ? 'You can look at the requests you skipped again, or post your own need.'
        : 'Come back later, or post your own need.';
    }
    document.getElementById('btn-show-skipped').hidden = !hasSkipped || searchActive();
    document.getElementById('btn-clear-search').hidden = AppState.loading || !!AppState.loadError || !searchActive();
    /* The action buttons are about to hide; don't strand keyboard focus on them */
    const hadFocus = document.activeElement?.closest('.swipe-actions');
    noCards.classList.add('show');
    if (hadFocus) h3.focus();
  }
  document.querySelector('.swipe-actions')?.classList.add('is-hidden');
  document.querySelector('.desktop-swipe-hint')?.classList.add('is-hidden');
  document.querySelector('.swipe-hint')?.classList.add('is-hidden');
  const setT = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setT('aside-payout-to', '—');
  setT('aside-deadline', '—');
  setT('aside-donor-summary', saved ? 'No saved request selected' : given ? 'No contributed request selected' : 'All current needs reviewed');
  const donorsBox = document.getElementById('aside-recent-donors');
  if (donorsBox) donorsBox.innerHTML = '';
  if (window._updateOtherDonations) window._updateOtherDonations(null);
}

/* ============================================================
   PAY – Chip In
   ============================================================ */
let selectedAmount    = null;
let selectedMethod    = 'momo';
let currentPayNeed    = null;
let paymentInProgress = false;

function openPayPage(need) {
  if (!need) return;
  currentPayNeed = need;
  navigate('page-pay', { onEnter: () => renderPayPage(need) });
  /* The feed may have loaded a while ago: show what is still needed now */
  refreshPayTotals(need);
}

/* Fetches the request's current totals. If they changed, updates the request everywhere and
   redraws the pay page (if it is still open on this request). Returns true when they changed. */
async function refreshPayTotals(need) {
  let fresh;
  try {
    fresh = await Backend.needTotals(need.id);
  } catch {
    return false;
  }
  if (!fresh) return false;
  const changed = fresh.amount !== need.amount || fresh.donors !== need.donors || fresh.paidOutAt !== (need.paidOutAt ?? null)
    || fresh.heldAt !== (need.heldAt ?? null);
  if (!changed) return false;
  Object.assign(need, fresh);
  if (AppState.currentPage === 'page-pay' && currentPayNeed === need && !paymentInProgress) renderPayTotals(need);
  return true;
}

/* ============================================================
   SHARING A REQUEST
   A link like index.html?need=12 opens that request: at the front of the feed when signed in,
   or as a preview on the landing page for visitors. The id is kept until they sign in, even
   across the email confirmation step.
   ============================================================ */
const SHARED_KEY = 'swipehelp.sharedNeed';

function shareLink(needId) {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('need', needId);
  return url.href;
}

async function shareNeed(need) {
  const url = shareLink(need.id);
  if (navigator.share) {
    try {
      await navigator.share({ title: need.title, text: `${need.title}: help ${need.name} on SwipeHelp.`, url });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return; /* they closed the share sheet */
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    showToast('Link copied. Paste it into WhatsApp, a text message or anywhere you like.', 'success');
  } catch {
    showToast(`Copy this link to share it: ${url}`);
  }
}

function rememberSharedNeed(id) {
  try { localStorage.setItem(SHARED_KEY, String(id)); } catch { /* private mode: this visit only */ }
}
function takeSharedNeedId() {
  try {
    const id = Number(localStorage.getItem(SHARED_KEY));
    localStorage.removeItem(SHARED_KEY);
    return id || null;
  } catch {
    return null;
  }
}

/* Signed in with a shared link waiting: show that request first */
function openSharedNeed() {
  const id = takeSharedNeedId();
  if (!id || AppState.user?.isTrustTeam) return;
  if (!findNeed(id)) {
    showToast('That request is no longer available.');
    return;
  }
  AppState.sharedNeedId = id;
  setFilter('all');
  navigate('page-discover', { onEnter: renderDiscover });
}

/* A visitor opened a shared link: show the request on the landing page */
async function showSharedPreview(id) {
  const box = document.getElementById('shared-need');
  let need = null;
  try {
    need = Backend.mode === 'demo' ? findNeed(id) : await Backend.loadPublicNeed(id);
  } catch { /* nothing to show */ }
  if (!need || AppState.user) return;
  const story = need.story.length > 220 ? `${need.story.slice(0, 220).trimEnd()}…` : need.story;
  const blocked = contributeBlockedReason(need);
  box.innerHTML = `
    <div class="shared-need-inner">
      <p class="shared-label">🔗 Someone shared this request with you</p>
      <article class="shared-card" aria-labelledby="shared-title">
        <div class="tag-row">
          <span class="badge ${categoryBadgeClass(need.category)}"><span aria-hidden="true">${categoryIcon(need.category)}</span> ${escapeHtml(need.category)}</span>
          ${need.verified ? '<span class="verif-pill">✔ Verified</span>' : '<span class="verif-pill verif-pill-pending">⏳ Verification pending</span>'}
        </div>
        <h2 id="shared-title">${escapeHtml(need.title)}</h2>
        <p class="meta">${escapeHtml(need.name)} · ${escapeHtml(need.location)}</p>
        <p class="shared-story">${escapeHtml(story)}</p>
        ${buildProgressBar(need.amount, need.goal)}
        <p class="shared-money"><strong>${formatGHS(need.amount)}</strong> raised of ${formatGHS(need.goal)} ·
          ${need.donors} ${need.donors === 1 ? 'donor' : 'donors'}</p>
        ${blocked ? `<p class="shared-closed">${escapeHtml(blocked)}</p>` : ''}
        <div class="shared-actions">
          <button type="button" class="btn btn-primary" data-shared-join>${blocked ? 'Sign up to help others' : 'Sign up to help'}</button>
          <button type="button" class="btn btn-outline" data-shared-login>I have an account</button>
        </div>
      </article>
    </div>`;
  box.querySelector('[data-shared-join]').addEventListener('click', () => { selectRole('donor'); openModal('modal-register'); });
  box.querySelector('[data-shared-login]').addEventListener('click', () => openModal('modal-login'));
  box.hidden = false;
}

/* ============================================================
   PASSWORD RESET
   ============================================================ */
function initPasswordReset() {
  const resetForm = document.getElementById('reset-form');
  resetForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = resetForm.email.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showToast('Enter the email address you signed up with.', 'error');
      resetForm.email.focus();
      return;
    }
    const button = resetForm.querySelector('[type="submit"]');
    setBusy(button, true, 'Sending…');
    try {
      await Backend.requestPasswordReset(email);
    } catch (err) {
      showToast(err.message, 'error');
      return;
    } finally {
      setBusy(button, false);
    }
    closeModals();
    showToast(`If there's an account for ${email}, a reset link is on its way. Check your inbox and spam folder.`, 'success');
  });

  const newForm = document.getElementById('new-password-form');
  newForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const password = newForm.password.value;
    if (password.length < 8) {
      showToast('Password must be at least 8 characters.', 'error');
      newForm.password.focus();
      return;
    }
    if (newForm.confirm.value !== password) {
      showToast("The two passwords don't match.", 'error');
      newForm.confirm.focus();
      return;
    }
    const button = newForm.querySelector('[type="submit"]');
    setBusy(button, true, 'Saving…');
    try {
      await Backend.updatePassword(password);
    } catch (err) {
      showToast(err.message, 'error');
      return;
    } finally {
      setBusy(button, false);
    }
    newForm.reset();
    closeModals();
    showToast('Your password has been changed.', 'success');
  });

  Backend.onPasswordRecovery(() => openNewPassword(false));
}

/* ============================================================
   EDITING YOUR PROFILE
   ============================================================ */
function initProfileEdit() {
  const form   = document.getElementById('profile-edit-form');
  const toggle = document.getElementById('btn-edit-profile');

  toggle.addEventListener('click', () => {
    const user = AppState.user;
    if (!user) return;
    form.full_name.value = user.name || '';
    form.querySelectorAll('[name="role"]').forEach(r => { r.checked = r.value === user.role; });
    /* Trust Team accounts don't post or give, so the choice doesn't apply */
    document.getElementById('profile-role-field').hidden = !!user.isTrustTeam;
    form.hidden = false;
    toggle.hidden = true;
    toggle.setAttribute('aria-expanded', 'true');
    form.full_name.focus();
  });
  document.getElementById('profile-edit-cancel').addEventListener('click', () => {
    closeProfileEdit();
    toggle.focus();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const user = AppState.user;
    const name = form.full_name.value.trim().replace(/\s+/g, ' ');
    const role = user.isTrustTeam ? user.role : form.querySelector('[name="role"]:checked')?.value;
    if (name.length < 2) {
      showToast('Enter your full name.', 'error');
      form.full_name.focus();
      return;
    }
    if (!role) {
      showToast("Choose why you're here.", 'error');
      return;
    }
    const button = form.querySelector('[type="submit"]');
    setBusy(button, true, 'Saving…');
    let updated;
    try {
      updated = await Backend.updateProfile({ name, role }, user);
    } catch (err) {
      showToast(err.message, 'error');
      return;
    } finally {
      setBusy(button, false);
    }
    const roleChanged = updated.role !== user.role;
    Object.assign(AppState.user, { name: updated.name, role: updated.role, initials: updated.initials });
    closeProfileEdit();
    renderProfile();
    toggle.focus();
    showToast(roleChanged
      ? `Profile saved. My Activity now shows ${updated.role === 'seeker' ? 'your requests' : 'your giving'} first.`
      : 'Profile saved.', 'success');
  });
}

function closeProfileEdit() {
  const toggle = document.getElementById('btn-edit-profile');
  document.getElementById('profile-edit-form').hidden = true;
  toggle.hidden = false;
  toggle.setAttribute('aria-expanded', 'false');
}

/* ============================================================
   LIVE UPDATES
   Changes to requests (gifts, decisions, payouts, new requests) arrive from Supabase Realtime
   and are merged into what is on screen. Nothing is redrawn while someone is dragging a card,
   reading an expanded story or typing; on the review page a bar offers the latest instead.
   ============================================================ */
let stopWatchingNeeds = () => {};
let reviewReloadTimer = null;

function startLiveUpdates() {
  stopLiveUpdates();
  stopWatchingNeeds = Backend.watchNeeds(applyLiveChange);
  stopWatchingNotes = Backend.watchNotifications(AppState.user.id, addNotification);
}

function stopLiveUpdates() {
  stopWatchingNeeds();
  stopWatchingNeeds = () => {};
  stopWatchingNotes();
  stopWatchingNotes = () => {};
  clearTimeout(reviewReloadTimer);
}

/* Fields kept on this device only, which the database row doesn't carry */
const LOCAL_ONLY = new Set(['recentDonors', 'accessRequested', 'proofUrl']);
function mergeNeed(target, fresh) {
  for (const [k, v] of Object.entries(fresh)) if (!LOCAL_ONLY.has(k)) target[k] = v;
}
/* What people can see of a request: if this is unchanged, there's nothing to redraw */
const liveSig = n => JSON.stringify([n.status, n.amount, n.donors, n.goal, n.checks, n.paidOutAt ?? null, n.heldAt ?? null, n.title, n.story,
  n.storyMore ?? null, n.location, n.deadline, n.verifiedHow ?? null, n.proofFileName ?? null]);

/* Merge one change into a list. Returns true if anything visible changed. */
function applyToList(list, { type, id, need: fresh }, { keep = () => true, add = () => true } = {}) {
  const i = list.findIndex(n => n.id === id);
  if (type === 'DELETE' || (fresh && !keep(fresh))) {
    if (i < 0) return false;
    list.splice(i, 1);
    return true;
  }
  if (i < 0) {
    if (!add(fresh)) return false;
    list.push(fresh);
    return true;
  }
  const changed = liveSig(list[i]) !== liveSig(fresh);
  mergeNeed(list[i], fresh);
  return changed;
}

function applyLiveChange(change) {
  const user = AppState.user;
  if (!user) return;
  /* The feed never shows rejected requests */
  let changed = applyToList(AppState.needs, change, { keep: n => n.status !== 'rejected' });
  changed = applyToList(AppState.myRequests, change, { add: n => !!n.ownerId && n.ownerId === user.id }) || changed;

  if (AppState.review) {
    const item = AppState.review.find(n => n.id === change.id);
    if (change.type !== 'DELETE' && (!item || (reviewStatus(item) === 'rejected' && change.need.status === 'pending')
      || (!!change.need.heldAt && !item.heldAt))) {
      /* A new, resubmitted or newly paused request: fetch it with its poster, details, history and reports */
      scheduleReviewReload();
    } else if (item && change.need && change.need.status !== reviewStatus(item)) {
      /* Decided or sent back by someone else (our own decisions are applied before this arrives) */
      item.reviewerId = null;
      changed = applyToList(AppState.review, change) || changed;
    } else {
      changed = applyToList(AppState.review, change) || changed;
    }
  }
  if (changed) redrawAfterLiveChange(change.id);
}

function scheduleReviewReload() {
  clearTimeout(reviewReloadTimer);
  reviewReloadTimer = setTimeout(async () => {
    if (!AppState.user?.isTrustTeam) return;
    try {
      AppState.review = await Backend.loadReviewQueue();
    } catch {
      return;
    }
    if (AppState.currentPage === 'page-review') {
      redrawReviewWhenIdle();
      renderTrustOverview();
    } else if (AppState.currentPage === 'page-profile') renderProfile();
  }, 500);
}

function redrawAfterLiveChange(id) {
  if (window._updateFilterCounts) window._updateFilterCounts();
  if (window._updateSidebarImpact) window._updateSidebarImpact();
  switch (AppState.currentPage) {
    case 'page-discover':
      refreshShownCard();
      break;
    case 'page-pay':
      if (currentPayNeed?.id === id && !paymentInProgress) renderPayTotals(currentPayNeed);
      break;
    case 'page-activity':
      /* Not while a resubmit form is open: it would lose what was typed */
      if (!document.querySelector('#activity-list .resubmit-form, #activity-list .thanks-form')) renderActivity();
      break;
    case 'page-profile':
      renderProfile();
      break;
    case 'page-review':
      redrawReviewWhenIdle();
      break;
  }
}

/* Update the card on screen, unless someone is in the middle of using it */
function refreshShownCard() {
  if (swipeEngine?.isDragging || swipeEngine?.isAnimating) return;
  const card = document.querySelector('#swipe-container .need-card');
  const top  = discoverList()[0];
  if (!card || !top || Number(card.dataset.id) !== top.id) {
    renderDiscover();
    return;
  }
  if (card.contains(document.activeElement) || card.querySelector('[aria-expanded="true"]')) return;
  card.replaceWith(buildNeedCard(top));
  if (window._updateAsidePanel) window._updateAsidePanel(top);
  updateActionButtons(top);
}

/* Redraw the review list, or, if the reviewer is working in it, offer to */
function redrawReviewWhenIdle() {
  const list = document.getElementById('review-list');
  if (list.contains(document.activeElement)) {
    document.getElementById('review-live').hidden = false;
    return;
  }
  drawReviewList();
}

function renderPayPage(need) {
  if (!need) return;
  const remaining = remainingFor(need);

  /* Mini card */
  document.getElementById('pay-mini-title').textContent  = need.title;
  document.getElementById('pay-mini-meta').textContent   = `${need.name} · ${need.location}`;
  renderPayTotals(need);

  /* Start from 50, or the largest amount that still fits */
  const chips = [...document.querySelectorAll('.amount-chip')];
  const allowed = chips.map(c => Number(c.dataset.amount)).filter(v => v <= remaining);
  selectedAmount = allowed.includes(50) ? 50 : (allowed.length ? allowed[allowed.length - 1] : null);

  const custom = document.getElementById('custom-amount');
  custom.value = '';
  setAmountError('');
  document.querySelectorAll('#page-pay .form-control').forEach(el => el.removeAttribute('aria-invalid'));

  paymentInProgress = false;
  const btn = document.getElementById('pay-submit-btn');
  btn.disabled = false;
  btn.onclick = submitContribution;
  updateAmountSelection();
  updateImpactBanner();
}

/* The parts of the pay page that depend on what has been given so far. Called again when the
   totals change, keeping the amount chosen unless it is now more than is needed. */
function renderPayTotals(need) {
  const pctVal    = pct(need.amount, need.goal);
  const remaining = remainingFor(need);
  document.getElementById('pay-mini-pct').textContent    = `${pctVal}% complete`;
  document.getElementById('pay-mini-donors').textContent = `${need.donors} donors`;
  document.getElementById('pay-mini-rem').textContent    = `${formatGHS(remaining)} to go`;
  const bar = document.getElementById('pay-progress-bar');
  if (bar) {
    bar.style.width = pctVal + '%';
    bar.setAttribute('aria-valuenow', pctVal);
    bar.setAttribute('aria-valuetext', `${pctVal}% funded; ${formatGHS(need.amount)} raised of ${formatGHS(need.goal)} goal`);
  }

  /* Amounts larger than what's still needed can't be chosen */
  document.querySelectorAll('.amount-chip').forEach(chip => { chip.disabled = Number(chip.dataset.amount) > remaining; });
  const custom = document.getElementById('custom-amount');
  custom.max = remaining;
  document.getElementById('amount-hint').textContent = `This request needs ${formatGHS(remaining)} more.`;
  if (selectedAmount && selectedAmount > remaining) {
    selectedAmount = null;
    custom.value = '';
  }
  updateAmountSelection();
  updateImpactBanner();
}

function updateAmountSelection() {
  document.querySelectorAll('.amount-chip').forEach(chip => {
    const selected = Number(chip.dataset.amount) === selectedAmount;
    chip.classList.toggle('selected', selected);
    chip.setAttribute('aria-pressed', selected);
  });
  const btn = document.getElementById('pay-submit-btn');
  if (btn && !paymentInProgress) btn.textContent = selectedAmount ? `Contribute ${formatGHS(selectedAmount)}` : 'Choose an amount';
}

function updateImpactBanner() {
  const banner = document.getElementById('impact-banner');
  if (!currentPayNeed || !banner) return;
  if (!selectedAmount) {
    banner.textContent = 'Choose an amount to see your impact.';
    return;
  }
  const newPct = pct(currentPayNeed.amount + selectedAmount, currentPayNeed.goal);
  banner.textContent = newPct >= 100
    ? `With your ${formatGHS(selectedAmount)}, this need is fully funded.`
    : `With your ${formatGHS(selectedAmount)}, this need reaches ${newPct}%.`;
}

function setAmountError(message) {
  const el     = document.getElementById('amount-error');
  const custom = document.getElementById('custom-amount');
  if (el) {
    el.textContent = message;
    el.hidden = !message;
  }
  /* The error replaces the "needs GH₵ X more" hint rather than repeating it */
  const hint = document.getElementById('amount-hint');
  if (hint) hint.hidden = !!message;
  if (message) custom?.setAttribute('aria-invalid', 'true');
  else custom?.removeAttribute('aria-invalid');
}

/* A cedi amount: positive, with at most 2 decimal places. null if not valid. */
function parseAmount(text) {
  const t = String(text).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const value = Number(t);
  return value > 0 ? value : null;
}

function luhnValid(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

/* [field id, message] for the first payment detail that's wrong, or null */
function paymentDetailsError() {
  const value = id => (document.getElementById(id)?.value || '').trim();
  if (selectedMethod === 'momo') {
    if (!/^0\d{9}$/.test(value('momo-number').replace(/[\s-]/g, ''))) {
      return ['momo-number', 'Enter your 10-digit mobile money number, like 024 000 0000.'];
    }
    return null;
  }
  const number = value('card-number').replace(/[\s-]/g, '');
  if (!/^\d{13,19}$/.test(number) || !luhnValid(number)) return ['card-number', 'Check your card number.'];
  const expiry = /^(\d{2})\s*\/\s*(\d{2})$/.exec(value('card-expiry'));
  if (!expiry || Number(expiry[1]) < 1 || Number(expiry[1]) > 12) return ['card-expiry', 'Enter the expiry date as MM/YY.'];
  /* A card is valid until the end of its expiry month */
  if (new Date(2000 + Number(expiry[2]), Number(expiry[1]), 1) <= new Date()) return ['card-expiry', 'This card has expired.'];
  if (!/^\d{3,4}$/.test(value('card-cvv'))) return ['card-cvv', 'Enter the 3- or 4-digit security code.'];
  return null;
}

function initPayPage() {
  /* Amount chips */
  document.querySelectorAll('.amount-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      selectedAmount = Number(chip.dataset.amount);
      document.getElementById('custom-amount').value = '';
      setAmountError('');
      updateAmountSelection();
      updateImpactBanner();
    });
  });

  /* Custom amount */
  document.getElementById('custom-amount')?.addEventListener('input', (e) => {
    const text = e.target.value;
    const remaining = currentPayNeed ? remainingFor(currentPayNeed) : 0;
    const value = parseAmount(text);
    selectedAmount = null;
    if (!text.trim()) {
      setAmountError('');
    } else if (value === null) {
      setAmountError('Enter an amount in cedis, like 25 or 25.50.');
    } else if (value > remaining) {
      setAmountError(`This request only needs ${formatGHS(remaining)} more.`);
    } else {
      selectedAmount = value;
      setAmountError('');
    }
    updateAmountSelection();
    updateImpactBanner();
  });

  /* Payment method */
  document.querySelectorAll('.pay-method').forEach(el => {
    el.addEventListener('click', () => {
      document.querySelectorAll('.pay-method').forEach(m => {
        m.classList.remove('selected');
        m.querySelector('input').checked = false;
      });
      el.classList.add('selected');
      el.querySelector('input').checked = true;
      selectedMethod = el.dataset.method;
      const momoField = document.getElementById('momo-field');
      if (momoField) momoField.style.display = selectedMethod === 'momo' ? 'block' : 'none';
    });
  });
}

async function submitContribution() {
  const need = currentPayNeed;
  if (!need || paymentInProgress) return;

  const blocked = contributeBlockedReason(need);
  if (blocked) { showToast(blocked, 'error'); return; }
  if (!selectedAmount || selectedAmount > remainingFor(need)) {
    showToast('Choose or enter an amount first.', 'error');
    document.getElementById('custom-amount')?.focus();
    return;
  }

  document.querySelectorAll('#page-pay .form-control').forEach(el => el.removeAttribute('aria-invalid'));
  const problem = paymentDetailsError();
  if (problem) {
    const field = document.getElementById(problem[0]);
    field?.setAttribute('aria-invalid', 'true');
    field?.focus();
    showToast(problem[1], 'error');
    return;
  }

  /* Block a second click while this payment is going through */
  paymentInProgress = true;
  const btn = document.getElementById('pay-submit-btn');
  btn.disabled = true;
  btn.textContent = 'Processing…';

  const amount = selectedAmount;
  const anonymous = document.getElementById('pay-anonymous').checked;
  let totals;
  try {
    totals = await Backend.contribute(need.id, amount, selectedMethod, anonymous);
  } catch (err) {
    paymentInProgress = false;
    btn.disabled = false;
    updateAmountSelection();
    /* Usually someone else gave while this page was open: catch up so the page and the
       message agree */
    if (await refreshPayTotals(need)) {
      const reason = contributeBlockedReason(need);
      showToast(reason || `Someone else just gave to this request, so it now needs ${formatGHS(remainingFor(need))} more. Choose your amount again.`, 'error');
    } else {
      showToast(err.message, 'error');
    }
    return;
  }

  AppState.addToActivity({ type: 'donation', needId: need.id, title: need.title, name: need.name, amount });
  need.amount = totals ? totals.amount : roundMoney(need.amount + amount);
  /* Demo mode counts people, not payments, like the database: a repeat donor isn't added again */
  need.donors = totals ? totals.donors : need.donors + (AppState.contributed.has(need.id) ? 0 : 1);
  need.recentDonors = [
    { name: anonymous ? 'Anonymous' : (AppState.user?.name || 'You'), amount, at: Date.now() },
    ...(need.recentDonors || []),
  ];
  AppState.contributed.add(need.id);
  if (AppState.lastAction?.id === need.id) AppState.lastAction = null;

  if (window._updateSidebarImpact) window._updateSidebarImpact();

  if (need.id === AppState.sharedNeedId) AppState.sharedNeedId = null;
  showToast(`💚 ${formatGHS(amount)} contributed! Thank you.`, 'success');
  setTimeout(() => {
    navigate('page-activity', { onEnter: renderActivity });
  }, 500);
}

/* ============================================================
   POST A NEED
   ============================================================ */
/* [field name, message] for the first thing missing from the Post a need form, or null */
function postFormProblem({ title, amount, story, deadline, details }) {
  if (!title) return ['need_title', 'Say what you need.'];
  if (!amount || amount < 1) return ['amount', 'Enter an amount of at least GH₵ 1.'];
  if (!story) return ['story', 'Tell supporters your story.'];
  if (deadline) {
    const days = daysLeft(deadline.replace(/-/g, '/'));
    if (days === null || days < 0 || days > 730) return ['deadline', 'Choose a deadline between today and two years from now, or leave it empty.'];
  }
  if (!details.idType) return ['id_type', 'Choose the type of ID you are using.'];
  if (details.idNumber.length < 4) return ['id_number', 'Enter your ID number as it appears on the card.'];
  if (!details.idPhoto) return ['id_photo', 'Add a photo of your ID.'];
  if (!details.payeeType) return ['payee_type', 'Choose who should be paid.'];
  if (details.payeeName.length < 2) return ['payee_name', 'Enter the name of the school, hospital, landlord or business to be paid.'];
  if (!/^\+?[0-9]{9,15}$/.test(details.payeePhone)) return ['payee_phone', 'Enter a phone number for whoever should be paid, like 024 123 4567.'];
  return null;
}

function initPostNeed() {
  const form = document.getElementById('post-form');
  if (!form || form.dataset.bound === 'true') return;
  form.dataset.bound = 'true';

  /* File upload */
  const uploadZone  = document.getElementById('upload-zone');
  const fileInput   = document.getElementById('proof-file');
  const filePreview = document.getElementById('file-preview');
  const fileName    = document.getElementById('file-name');

  uploadZone?.addEventListener('click', () => fileInput?.click());
  uploadZone?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput?.click();
    }
  });
  fileInput?.addEventListener('change', () => {
    const f = fileInput.files[0];
    if (f) {
      fileName.textContent = f.name;
      filePreview.classList.add('show');
    }
  });
  document.getElementById('remove-file')?.addEventListener('click', (e) => {
    e.stopPropagation();
    fileInput.value = '';
    filePreview.classList.remove('show');
  });

  /* Suggest who gets paid from the category, until the poster picks */
  const SUGGESTED_PAYEE = { Education: 'school', Health: 'hospital', Rent: 'landlord', Utilities: 'utility' };
  const payeeType = form.payee_type;
  /* The deadline picker offers today to two years ahead */
  const isoDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today = new Date();
  form.deadline.min = isoDay(today);
  form.deadline.max = isoDay(new Date(today.getFullYear() + 2, today.getMonth(), today.getDate()));
  payeeType.addEventListener('change', () => { payeeType.dataset.chosen = 'true'; });
  form.category.addEventListener('change', () => {
    if (payeeType.dataset.chosen !== 'true') payeeType.value = SUGGESTED_PAYEE[form.category.value] || '';
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title    = form.need_title.value.trim();
    const category = form.category.value;
    const amount   = parseInt(form.amount.value);
    const story    = form.story.value.trim();
    const deadline = form.deadline.value || null;   // optional: 'YYYY-MM-DD', or none
    const details  = {
      idType:         form.id_type.value,
      idNumber:       form.id_number.value.trim(),
      idPhoto:        form.id_photo.files[0] || null,
      payeeType:      form.payee_type.value,
      payeeName:      form.payee_name.value.trim(),
      payeePhone:     form.payee_phone.value.replace(/[\s-]/g, ''),
      payeeReference: form.payee_reference.value.trim(),
    };

    /* The first problem, with the field to fix it in */
    const problem = postFormProblem({ title, amount, story, deadline, details });
    if (problem) {
      showToast(problem[1], 'error');
      form[problem[0]]?.focus();
      return;
    }

    const uploadedFile = fileInput?.files[0] || null;
    const button = form.querySelector('[type="submit"]');
    setBusy(button, true, 'Posting…');
    let newNeed;
    try {
      newNeed = await Backend.postNeed({ title, category, goal: amount, story, deadline, file: uploadedFile, details }, AppState.user);
    } catch (err) {
      showToast(err.message, 'error');
      return;
    } finally {
      setBusy(button, false);
    }

    AppState.needs.unshift(newNeed);
    setFilter('all');
    if (window._updateFilterCounts) window._updateFilterCounts();
    form.reset();
    delete payeeType.dataset.chosen;
    filePreview.classList.remove('show');

    showToast('✅ Your need has been posted!', 'success');
    setTimeout(() => navigate('page-discover', { onEnter: renderDiscover }), 600);
  });
}

/* ============================================================
   ACTIVITY
   ============================================================ */
function donationStats() {
  const donations = AppState.activityLog.filter(e => e.type === 'donation');
  return {
    total:  roundMoney(donations.reduce((s, e) => s + e.amount, 0)),
    /* People helped, not payments: two gifts to one request count once */
    helped: new Set(donations.map(e => e.needId)).size,
  };
}

/* The user's own requests: the database's list (which includes rejected ones) plus any in the
   feed, using the feed's copy where both exist since it is the freshest */
function myRequests() {
  const uid = AppState.user?.id;
  if (!uid) return [];
  const byId = new Map();
  AppState.myRequests.forEach(n => byId.set(n.id, n));
  AppState.needs.filter(n => n.ownerId === uid).forEach(n => byId.set(n.id, n));
  return [...byId.values()].sort((a, b) => (b.createdAt ?? b.id) - (a.createdAt ?? a.id));
}

/* ---------- payouts ---------- */
function payoutFor(needId) {
  return AppState.payouts.get(needId) || (AppState.review || []).find(n => n.id === needId)?.payout || null;
}
function payoutOf(need) {
  return need.payout || payoutFor(need.id);
}
function isPaidOut(need) {
  return !!(need.paidOutAt || payoutOf(need));
}
/* Verified, not yet paid, and either fully funded or past its deadline with money raised */
function payoutDue(need) {
  return reviewStatus(need) === 'verified' && !isPaidOut(need) && !need.heldAt && need.amount > 0
    && (need.amount >= need.goal || isNeedExpired(need.deadline));
}
const shortDate = ms => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/* "GH₵ 480 paid to ECG on Dec 9, 2026 · Ref MP123", with the receipt */
function buildPayoutSummary(payout) {
  if (!payout) return '';
  let receipt = '';
  if (payout.receiptUrl) {
    receipt = `<a class="proof-action-btn" href="${payout.receiptUrl}" download="${escapeHtml(payout.receiptName || 'receipt')}">Download receipt</a>`;
  } else if (payout.receiptPath) {
    receipt = `<button type="button" class="proof-action-btn" data-receipt="${payout.needId}">Download receipt</button>`;
  }
  return `
    <div class="payout-summary">
      <p><strong>${formatGHS(payout.amount)} paid to ${escapeHtml(payout.paidTo)}</strong> on ${shortDate(payout.paidAt)} · Ref ${escapeHtml(payout.reference)}</p>
      ${receipt}
    </div>`;
}

function wireReceiptButtons(container) {
  container.querySelectorAll('[data-receipt]').forEach(btn => btn.addEventListener('click', async () => {
    const payout = payoutFor(Number(btn.dataset.receipt));
    if (!payout) return;
    try {
      window.location.href = await Backend.receiptDownloadUrl(payout.receiptPath, payout.receiptName);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }));
}

/* Where a request stands, from its poster's point of view: [key, label] */
function requestStage(need) {
  const status = reviewStatus(need);
  if (status === 'rejected') return ['rejected', 'Not approved'];
  if (isPaidOut(need)) return ['paid', 'Paid out'];
  if (need.heldAt) return ['held', 'Paused'];
  if (need.amount >= need.goal) return ['funded', 'Fully funded'];
  if (isNeedExpired(need.deadline)) return ['expired', 'Expired'];
  return status === 'verified' ? ['verified', 'Verified'] : ['pending', 'Pending review'];
}

const STAGE_TEXT = {
  pending:  'The Trust Team is checking your request. Donors can already see it, marked “Verification pending”.',
  verified: 'Donors see your request with the Verified badge.',
  funded:   'Your goal has been reached. The Trust Team will now pay whoever should be paid, and the receipt will appear here.',
  paid:     'The money went straight to whoever should be paid. The people who gave can see the receipt too. Let them know how it went with a thank-you.',
  held:     "Some people reported this request, so new gifts are paused while the Trust Team checks it. If all is well, it reopens. You'll see the outcome here.",
  expired:  'The deadline has passed, so donors can no longer give to this request.',
  rejected: 'Donors can no longer see this request. Fix what the Trust Team asked for and send it back for review.',
};
const MAX_RESUBMITS = 3;

function buildRequestTracker(need) {
  const [stage, label] = requestStage(need);
  const canResubmit = (need.resubmits || 0) < MAX_RESUBMITS;
  let stageText = STAGE_TEXT[stage];
  if (stage === 'rejected' && !canResubmit) {
    stageText = "Donors can no longer see this request. It has been resubmitted three times, so it can't be sent back again. You can post a new request.";
  } else if (stage === 'expired' && need.amount > 0 && reviewStatus(need) === 'verified') {
    stageText += ' What was raised will be paid to whoever should be paid, and the receipt will appear here.';
  }
  const posted = need.createdAt
    ? `Posted ${new Date(need.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} · `
    : '';
  const note = need.verifiedHow
    ? `<p class="request-note"><strong>${stage === 'rejected' ? 'Reason' : 'Trust Team note'}:</strong> ${escapeHtml(need.verifiedHow)}</p>`
    : '';
  return `
    <article class="request-track is-${stage}" data-id="${need.id}" tabindex="-1">
      <div class="review-head">
        <span class="badge ${categoryBadgeClass(need.category)}"><span aria-hidden="true">${categoryIcon(need.category)}</span> ${escapeHtml(need.category)}</span>
        <span class="review-status status-${stage}">${label}</span>
      </div>
      <h3>${escapeHtml(need.title)}</h3>
      <p class="meta">${posted}${need.deadline ? escapeHtml(need.deadline) : 'Open until funded'}</p>
      ${stage === 'rejected' ? '' : `
        ${buildProgressBar(need.amount, need.goal)}
        <p class="request-money"><strong>${formatGHS(need.amount)}</strong> raised of ${formatGHS(need.goal)} · ${need.donors} ${need.donors === 1 ? 'donor' : 'donors'}</p>
        ${buildCheckChips(need)}`}
      ${stage === 'paid' ? buildPayoutSummary(payoutOf(need)) : ''}
      <p class="request-stage">${stageText}</p>
      ${note}
      ${stage === 'paid' ? buildThanksSection(need) : ''}
      ${['pending', 'verified'].includes(stage) ? `
        <button type="button" class="btn btn-outline request-fix" data-share="${need.id}">Share your request</button>` : ''}
      ${stage === 'rejected' && canResubmit ? `
        <button type="button" class="btn btn-outline request-fix" data-resubmit="${need.id}" aria-expanded="false">Fix and resubmit</button>
        <div class="resubmit-slot"></div>` : ''}
    </article>`;
}

/* The fixes for a rejected request: everything the Trust Team checks, filled in as it was sent */
function buildResubmitForm(need) {
  const d = need.details || {};
  const id = `resubmit-${need.id}`;
  const options = (map, chosen) => '<option value="">Choose…</option>'
    + Object.entries(map).map(([v, label]) => `<option value="${v}"${v === chosen ? ' selected' : ''}>${escapeHtml(label)}</option>`).join('');
  const hasPhoto = !!(d.idPhotoPath || d.idPhotoUrl);
  const docName = hasDocument(need) ? (need.proofFileName || need.proof.replace(/\s+attached$/i, '')) : '';
  const value = v => escapeHtml(v ?? '');

  const form = document.createElement('form');
  form.className = 'resubmit-form';
  form.noValidate = true;
  form.setAttribute('aria-label', `Fix and resubmit: ${need.title}`);
  form.innerHTML = `
    <p class="form-hint">Change what the reason above asks for. The Trust Team checks everything again before your
      request shows as verified.</p>
    <div class="form-group">
      <label class="form-label" for="${id}-story">Your story</label>
      <textarea class="form-control" id="${id}-story" name="story" rows="4" maxlength="4000">${value(need.story)}</textarea>
    </div>
    <div class="form-group">
      <label class="form-label" for="${id}-amount">Amount (GH₵)</label>
      <input class="form-control" type="number" id="${id}-amount" name="amount" min="1" value="${need.goal}" />
    </div>
    <fieldset class="form-section">
      <legend>Your ID</legend>
      <div class="form-row">
        <div>
          <label class="form-label" for="${id}-id-type">Type of ID</label>
          <select class="form-control" id="${id}-id-type" name="id_type">${options(ID_TYPES, d.idType)}</select>
        </div>
        <div>
          <label class="form-label" for="${id}-id-number">ID number</label>
          <input class="form-control" type="text" id="${id}-id-number" name="id_number" maxlength="40" autocomplete="off" value="${value(d.idNumber)}" />
        </div>
      </div>
      <label class="form-label" for="${id}-id-photo">Photo of your ID${hasPhoto ? ' <span class="form-optional">(optional)</span>' : ''}</label>
      <input class="form-control form-file" type="file" id="${id}-id-photo" name="id_photo" accept=".jpg,.jpeg,.png,.webp,.pdf"
        ${hasPhoto ? `aria-describedby="${id}-id-photo-hint"` : ''} />
      ${hasPhoto ? `<p class="form-hint form-hint-below" id="${id}-id-photo-hint">Leave empty to keep the photo you sent before.</p>` : ''}
    </fieldset>
    <fieldset class="form-section">
      <legend>Who should be paid</legend>
      <div class="form-row">
        <div>
          <label class="form-label" for="${id}-payee-type">They are a…</label>
          <select class="form-control" id="${id}-payee-type" name="payee_type">${options(PAYEE_TYPES, d.payeeType)}</select>
        </div>
        <div>
          <label class="form-label" for="${id}-payee-name">Their name</label>
          <input class="form-control" type="text" id="${id}-payee-name" name="payee_name" maxlength="120" value="${value(d.payeeName)}" />
        </div>
      </div>
      <div class="form-row">
        <div>
          <label class="form-label" for="${id}-payee-phone">Their phone number</label>
          <input class="form-control" type="tel" id="${id}-payee-phone" name="payee_phone" autocomplete="off" value="${value(d.payeePhone)}" />
        </div>
        <div>
          <label class="form-label" for="${id}-payee-ref">Reference <span class="form-optional">(optional)</span></label>
          <input class="form-control" type="text" id="${id}-payee-ref" name="payee_reference" maxlength="120" value="${value(d.payeeReference)}" />
        </div>
      </div>
    </fieldset>
    <div class="form-group">
      <label class="form-label" for="${id}-proof">Quote or invoice <span class="form-optional">(optional)</span></label>
      <input class="form-control form-file" type="file" id="${id}-proof" name="proof" accept=".jpg,.jpeg,.png,.webp,.pdf" aria-describedby="${id}-proof-hint" />
      <p class="form-hint form-hint-below" id="${id}-proof-hint">${docName
        ? `Leave empty to keep ${escapeHtml(docName)}.`
        : 'Your request can only be verified once one is attached.'}</p>
    </div>
    <div class="form-group">
      <label class="form-label" for="${id}-reply">Message to the Trust Team <span class="form-optional">(optional)</span></label>
      <textarea class="form-control" id="${id}-reply" name="reply" rows="2" maxlength="500"
        placeholder="e.g. I've attached a clearer photo of the invoice."></textarea>
    </div>
    <div class="resubmit-actions">
      <button type="submit" class="btn btn-primary">Resubmit for review</button>
      <button type="button" class="btn btn-outline" data-resubmit-cancel>Cancel</button>
    </div>`;

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const amount  = Number(form.amount.value);
    const story   = form.story.value.trim();
    const file    = form.proof.files[0] || null;
    const details = {
      idType:         form.id_type.value,
      idNumber:       form.id_number.value.trim(),
      idPhoto:        form.id_photo.files[0] || null,
      payeeType:      form.payee_type.value,
      payeeName:      form.payee_name.value.trim(),
      payeePhone:     form.payee_phone.value.replace(/[\s-]/g, ''),
      payeeReference: form.payee_reference.value.trim(),
    };
    /* The same rules as posting, except that the ID photo already sent can be kept */
    const problem = postFormProblem({ title: need.title, amount, story, deadline: null,
      details: { ...details, idPhoto: details.idPhoto || (hasPhoto ? 'kept' : null) } })
      || (amount < need.amount ? ['amount', `The amount can't be less than the ${formatGHS(need.amount)} already raised.`] : null);
    if (problem) {
      showToast(problem[1], 'error');
      form[problem[0]]?.focus();
      return;
    }

    const button = form.querySelector('[type="submit"]');
    setBusy(button, true, 'Sending…');
    let updated;
    try {
      updated = await Backend.resubmitNeed(need, { story, goal: amount, file, details, reply: form.reply.value.trim() }, AppState.user);
    } catch (err) {
      setBusy(button, false);
      showToast(err.message, 'error');
      return;
    }
    if (!updated) {
      /* Demo mode: make the same changes here */
      updated = Object.assign(need, {
        story, goal: amount, status: 'pending', verified: false, verifiedBy: 'Pending review', verifiedHow: undefined,
        checks: { identity: false, document: false, payee: false }, resubmits: (need.resubmits || 0) + 1,
        details: { ...need.details, ...details, idPhoto: undefined,
          idPhotoUrl: details.idPhoto ? URL.createObjectURL(details.idPhoto) : need.details?.idPhotoUrl },
        ...(file ? { proof: `${file.name} attached`, proofFileName: file.name, proofUrl: URL.createObjectURL(file) } : {}),
      });
    }
    /* It is pending again, so it is back in the feed */
    for (const list of [AppState.myRequests, AppState.needs]) {
      const i = list.findIndex(n => n.id === updated.id);
      if (i >= 0) list[i] = updated; else list.push(updated);
    }
    showToast('Sent back to the Trust Team for review.', 'success');
    renderActivity();
    document.querySelector(`.request-track[data-id="${updated.id}"]`)?.focus();
  });
  return form;
}

/* Open and close the resubmit form inside a rejected request */
function wireRequestTrackers(container) {
  container.querySelectorAll('[data-share]').forEach(btn => btn.addEventListener('click', () => {
    const need = myRequests().find(n => n.id === Number(btn.dataset.share));
    if (need) shareNeed(need);
  }));
  container.querySelectorAll('[data-resubmit]').forEach(btn => {
    btn.addEventListener('click', () => {
      const need = myRequests().find(n => n.id === Number(btn.dataset.resubmit));
      if (!need) return;
      const slot = btn.nextElementSibling;
      const form = buildResubmitForm(need);
      slot.replaceChildren(form);
      btn.hidden = true;
      btn.setAttribute('aria-expanded', 'true');
      form.story.focus();
      form.querySelector('[data-resubmit-cancel]').addEventListener('click', () => {
        slot.replaceChildren();
        btn.hidden = false;
        btn.setAttribute('aria-expanded', 'false');
        btn.focus();
      });
    });
  });
  container.querySelectorAll('[data-thanks]').forEach(btn => {
    btn.addEventListener('click', () => {
      const need = myRequests().find(n => n.id === Number(btn.dataset.thanks));
      if (!need) return;
      const slot = btn.nextElementSibling;
      const form = buildThanksForm(need);
      slot.replaceChildren(form);
      btn.hidden = true;
      btn.setAttribute('aria-expanded', 'true');
      form.message.focus();
      form.querySelector('[data-thanks-cancel]').addEventListener('click', () => {
        slot.replaceChildren();
        btn.hidden = false;
        btn.setAttribute('aria-expanded', 'false');
        btn.focus();
      });
    });
  });
  wireReceiptButtons(container);
  resolveUpdatePhotos(container);
}

/* ---------- thank-you notes ---------- */
const MAX_UPDATES = 5;

/* [update, ...] newest first -> Map of request id -> its updates */
function groupUpdates(list) {
  const byNeed = new Map();
  list.forEach(u => byNeed.set(u.needId, [...(byNeed.get(u.needId) || []), u]));
  return byNeed;
}

function updatesFor(needId) {
  return AppState.updates.get(needId) || [];
}

function buildUpdatesList(needId, heading) {
  const list = updatesFor(needId);
  if (!list.length) return '';
  const photo = u => u.photoUrl
    ? `<img class="thanks-photo" src="${u.photoUrl}" alt="Photo shared with this update" />`
    : u.photoPath ? `<img class="thanks-photo" data-photo-path="${escapeHtml(u.photoPath)}" alt="Photo shared with this update" />` : '';
  return `
    <div class="thanks-list">
      <h4 class="thanks-heading">${heading}</h4>
      ${list.map(u => `
        <div class="thanks-note">
          <p class="thanks-meta">${shortDate(u.at)}</p>
          <p class="thanks-message">${escapeHtml(u.message)}</p>
          ${photo(u)}
        </div>`).join('')}
    </div>`;
}

function buildThanksSection(need) {
  const count = updatesFor(need.id).length;
  const more = count < MAX_UPDATES
    ? `<button type="button" class="btn btn-outline request-fix" data-thanks="${need.id}" aria-expanded="false">${count ? 'Post another update' : 'Post a thank-you'}</button>
       <div class="thanks-slot"></div>`
    : '<p class="request-stage">You have posted the most updates allowed for this request.</p>';
  return buildUpdatesList(need.id, 'Your updates') + more;
}

function buildThanksForm(need) {
  const id = `thanks-${need.id}`;
  const form = document.createElement('form');
  form.className = 'thanks-form';
  form.noValidate = true;
  form.innerHTML = `
    <label class="form-label" for="${id}-message">Message to the people who gave</label>
    <textarea class="form-control" id="${id}-message" name="message" rows="4" maxlength="1000"
      placeholder="e.g. Thank you! The fees are paid and I'm back in class."></textarea>
    <label class="form-label" for="${id}-photo">Photo <span class="form-optional">(optional)</span></label>
    <input class="form-control form-file" type="file" id="${id}-photo" name="photo" accept="image/jpeg,image/png,image/webp" />
    <p class="form-hint">Only you, the people who gave and the Trust Team can see this.</p>
    <div class="review-actions">
      <button type="submit" class="btn btn-primary">Post update</button>
      <button type="button" class="btn btn-outline" data-thanks-cancel>Cancel</button>
    </div>`;
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const message = form.message.value.trim();
    if (!message) {
      showToast('Write a short message for the people who gave.', 'error');
      form.message.focus();
      return;
    }
    const button = form.querySelector('[type="submit"]');
    setBusy(button, true, 'Posting…');
    let update;
    try {
      update = await Backend.postNeedUpdate(need, { message, file: form.photo.files[0] || null }, AppState.user);
    } catch (err) {
      setBusy(button, false);
      showToast(err.message, 'error');
      return;
    }
    AppState.updates.set(need.id, [update, ...updatesFor(need.id)]);
    showToast('Posted. Everyone who gave can see it now.', 'success');
    renderActivity();
    document.querySelector(`#activity-list .request-track[data-id="${need.id}"]`)?.focus();
  });
  return form;
}

/* Thank-you photos are private, so each needs a signed link, which lasts an hour */
const photoLinks = new Map();
function resolveUpdatePhotos(container) {
  container.querySelectorAll('img[data-photo-path]').forEach(async img => {
    const path = img.dataset.photoPath;
    let link = photoLinks.get(path);
    if (!link || link.expires < Date.now()) {
      link = { url: Backend.updatePhotoUrl(path), expires: Date.now() + 50 * 60000 };
      photoLinks.set(path, link);
    }
    try {
      const url = await link.url;
      if (url) img.src = url;
      else img.remove();
    } catch {
      photoLinks.delete(path);
      img.remove();
    }
  });
}

function renderActivity() {
  updateAvatar();
  const list = document.getElementById('activity-list');
  const stats = document.getElementById('activity-stats');
  if (!list) return;

  /* "I need help" accounts follow their requests; "I want to help" accounts see their giving */
  const seeker = AppState.user?.role === 'seeker';
  document.querySelectorAll('[data-activity-title]').forEach(el => { el.textContent = seeker ? 'My Requests' : 'My Impact'; });

  const mine = myRequests();
  const { total, helped } = donationStats();
  const cards = seeker
    ? [
      ['Requests posted', mine.length],
      ['Raised so far', formatGHS(roundMoney(mine.reduce((s, n) => s + n.amount, 0)))],
      ['Donors', mine.reduce((s, n) => s + n.donors, 0)],
      ['Verified', mine.filter(n => reviewStatus(n) === 'verified').length],
    ]
    : [['Total given', formatGHS(total)], ['Lives helped', helped]];
  if (stats) {
    stats.innerHTML = cards.map(([label, value]) => `
      <div class="stat-card">
        <div class="stat-label">${label}</div>
        <div class="stat-value">${value}</div>
      </div>`).join('');
  }

  document.getElementById('share-impact-row').hidden = !helped;

  const section = (title, body) => `<section class="activity-section"><h3 class="section-title">${title}</h3>${body}</section>`;
  const requestsHtml = mine.length
    ? mine.map(buildRequestTracker).join('')
    : `<div class="empty-state">
        <div class="empty-icon">📝</div>
        <h3>No requests yet</h3>
        <p>Post a need and you can follow its review and every contribution here.</p>
        <button type="button" class="btn btn-primary" data-activity-post>Post a need</button>
      </div>`;
  const gifts = AppState.activityLog;
  /* Where the money went, and the poster's thank-you, shown once per request under its latest gift */
  const payoutShown = new Set();
  const giftPayout = entry => {
    if (payoutShown.has(entry.needId)) return '';
    payoutShown.add(entry.needId);
    return buildPayoutSummary(AppState.payouts.get(entry.needId))
      + buildUpdatesList(entry.needId, `Update from ${escapeHtml(entry.name || 'the poster')}`);
  };
  const giftsHtml = gifts.length
    ? gifts.map(entry => `
      <div class="activity-item">
        <div class="activity-icon" aria-hidden="true">💚</div>
        <div class="activity-info">
          <div class="act-title">${escapeHtml(entry.title)}</div>
          <div class="act-sub">${escapeHtml(entry.name)} · ${entry.ts ? entry.ts.toLocaleDateString() : 'Today'}</div>
          ${giftPayout(entry)}
        </div>
        <span class="activity-amt">${formatGHS(entry.amount)}</span>
      </div>`).join('')
    : `<div class="empty-state">
        <div class="empty-icon">🤲</div>
        <h3>No activity yet</h3>
        <p>Start swiping to discover real needs and make a difference.</p>
      </div>`;

  list.innerHTML = seeker
    ? section('Your requests', requestsHtml) + (gifts.length ? section('Your contributions', giftsHtml) : '')
    : section('Recent contributions', giftsHtml) + (mine.length ? section('Your requests', mine.map(buildRequestTracker).join('')) : '');
  list.querySelector('[data-activity-post]')?.addEventListener('click', () => navigate('page-post', { onEnter: initPostNeed }));
  wireRequestTrackers(list);
}

/* ============================================================
   PROFILE
   ============================================================ */
const ROLE_LABELS = { donor: 'Here to help others', seeker: 'Here to get help' };

function renderProfile() {
  updateAvatar();
  const user = AppState.user;
  if (!user) return;
  const setT = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setT('profile-avatar', user.initials || 'U');
  setT('profile-name', user.name || 'You');
  setT('profile-email', user.email || '');
  const roleLabel = user.isTrustTeam ? 'Trust Team reviewer' : ROLE_LABELS[user.role] || '';
  setT('profile-role', roleLabel);
  document.getElementById('profile-role').hidden = !roleLabel;
  renderAccountSettings();

  if (user.isTrustTeam) {
    const review = AppState.review;
    const count = tab => (review ? review.filter(n => inReviewTab(n, tab)).length : '–');
    document.getElementById('profile-stats').innerHTML = [
      ['Waiting for review', count('pending')],
      ['Verified by you', count('verified')],
      ['Rejected by you', count('rejected')],
      ['Paid out by you', count('paid')],
    ].map(([label, value]) => `
      <div class="stat-card">
        <div class="stat-label">${label}</div>
        <div class="stat-value">${value}</div>
      </div>`).join('');
    return;
  }

  const { total, helped } = donationStats();
  const mine = myRequests();
  const saved = AppState.saved.filter(id => !AppState.contributed.has(id)).length;
  document.getElementById('profile-stats').innerHTML = [
    ['Total given', formatGHS(total)],
    ['Lives helped', helped],
    ['Saved for later', saved],
    ['Requests posted', mine.length],
  ].map(([label, value]) => `
    <div class="stat-card">
      <div class="stat-label">${label}</div>
      <div class="stat-value">${value}</div>
    </div>`).join('');

  const list = document.getElementById('profile-requests');
  if (mine.length === 0) {
    list.innerHTML = `
      <div class="profile-empty">
        <p>You haven't posted a need yet.</p>
        <button type="button" class="btn btn-outline" data-profile-post>Post a need</button>
      </div>`;
    list.querySelector('[data-profile-post]').addEventListener('click', () => navigate('page-post', { onEnter: initPostNeed }));
    return;
  }
  const STAGE_ICONS = { pending: '⏳', verified: '✔', funded: '🎉', paid: '💸', expired: '⏰', rejected: '✖' };
  list.innerHTML = mine.map(n => `
    <div class="activity-item">
      <div class="activity-icon" aria-hidden="true">${STAGE_ICONS[requestStage(n)[0]]}</div>
      <div class="activity-info">
        <div class="act-title">${escapeHtml(n.title)}</div>
        <div class="act-sub">${requestStage(n)[1]} · ${formatGHS(n.amount)} of ${formatGHS(n.goal)} raised</div>
      </div>
      <span class="activity-amt">${pct(n.amount, n.goal)}%</span>
    </div>`).join('');
}

/* ============================================================
   TRUST TEAM REVIEW
   ============================================================ */
/* The three checks, as the reviewer sees them: [key, label, what it means] */
const REVIEW_CHECKS = [
  ['identity', 'ID checked', 'The person asking is who they say they are.'],
  ['document', 'Document checked', 'The bill, invoice or receipt is genuine and matches the request.'],
  ['payee', 'Payee confirmed', 'The school, hospital, landlord or provider to be paid is real.'],
];
const REVIEW_STATUS_LABELS = { pending: 'Pending', verified: 'Verified', rejected: 'Rejected' };
const REVIEW_EMPTY = {
  pending:  'Nothing is waiting for review.',
  payout:   'No funded requests are waiting to be paid out.',
  verified: "You haven't verified any requests yet.",
  rejected: "You haven't rejected any requests.",
  paid:     "You haven't recorded any payouts yet.",
  reported: 'No open reports.',
};

/* Pending and To pay out are shared queues. The other tabs show only the requests this reviewer
   decided or paid: each decision and payout belongs to the person who made it. */
function inReviewTab(need, tab) {
  const status = reviewStatus(need);
  if (tab === 'pending') return status === 'pending';
  if (tab === 'payout') return payoutDue(need);
  if (tab === 'reported') return openReports(need).length > 0 && need.ownerId !== AppState.user?.id;
  if (tab === 'paid') return !!need.payout && need.payout.reviewerId === AppState.user?.id;
  return status === tab && !!need.reviewerId && need.reviewerId === AppState.user?.id;
}
const REVIEW_SAVED = {
  verified: 'Marked verified.',
  rejected: 'Rejected. It no longer shows in the feed.',
  pending:  'Moved back to pending.',
};

const ID_TYPES = { ghana_card: 'Ghana Card', passport: 'Passport', voter_id: 'Voter ID', drivers_licence: "Driver's licence" };
const PAYEE_TYPES = {
  school: 'School or university', hospital: 'Hospital or clinic', landlord: 'Landlord',
  utility: 'Utility company', vendor: 'Shop or supplier', other: 'Other',
};

/* The ID and payee the poster gave, which the ID and payee checks are made against */
function buildReviewDetails(need) {
  const d = need.details;
  if (!d) {
    return '<p class="review-details review-doc-note">No ID or payee details on record: this request was posted before they were required.</p>';
  }
  let photo = '';
  if (d.idPhotoUrl) {
    photo = `<a class="proof-action-btn" href="${d.idPhotoUrl}" download="${escapeHtml(d.idPhotoName || 'id-photo')}">Download ID photo</a>`;
  } else if (d.idPhotoPath) {
    photo = '<button type="button" class="proof-action-btn" data-review-id-photo>Download ID photo</button>';
  }
  const reference = d.payeeReference ? ` · Ref: ${escapeHtml(d.payeeReference)}` : '';
  return `
    <dl class="review-details">
      <div><dt>ID</dt><dd>${escapeHtml(ID_TYPES[d.idType] || d.idType)} · ${escapeHtml(d.idNumber)}</dd>${photo}</div>
      <div><dt>Payee</dt><dd>${escapeHtml(PAYEE_TYPES[d.payeeType] || d.payeeType)}: ${escapeHtml(d.payeeName)} · ${escapeHtml(d.payeePhone)}${reference}</dd></div>
    </dl>`;
}

function reviewStatus(need) {
  return need.status || (need.verified ? 'verified' : 'pending');
}

function hasDocument(need) {
  return !!need.proof && !/^no document/i.test(need.proof);
}

function allChecked(need) {
  return REVIEW_CHECKS.every(([key]) => need.checks?.[key]);
}

async function renderReview() {
  updateAvatar();
  const list = document.getElementById('review-list');
  const tabs = document.getElementById('review-tabs');
  if (!AppState.user?.isTrustTeam) {
    tabs.hidden = true;
    list.innerHTML = '<div class="profile-empty"><p>This page is for the SwipeHelp Trust Team.</p></div>';
    return;
  }
  tabs.hidden = false;

  if (Backend.mode === 'demo') {
    /* The feed's own requests, plus any rejected here (which leave the feed) */
    const rejected = (AppState.review || []).filter(n => reviewStatus(n) === 'rejected');
    AppState.review = [...AppState.needs, ...rejected];
    drawReviewList();
    renderTrustOverview();
    return;
  }

  list.innerHTML = '<p class="review-empty">Loading requests…</p>';
  try {
    AppState.review = await Backend.loadReviewQueue();
  } catch (err) {
    list.innerHTML = `
      <div class="profile-empty">
        <p>${escapeHtml(err.message)}</p>
        <button type="button" class="btn btn-outline" data-review-retry>Try again</button>
      </div>`;
    list.querySelector('[data-review-retry]').addEventListener('click', renderReview);
    return;
  }
  if (AppState.currentPage === 'page-review') drawReviewList();
  renderTrustOverview();
}

function drawReviewList() {
  document.getElementById('review-live').hidden = true;
  const all = AppState.review || [];
  const filter = AppState.reviewFilter;
  document.querySelectorAll('[data-review-filter]').forEach(tab => {
    const f = tab.dataset.reviewFilter;
    tab.setAttribute('aria-pressed', String(f === filter));
    tab.querySelector('.review-count').textContent = `(${all.filter(n => inReviewTab(n, f)).length})`;
  });

  const shown = all.filter(n => inReviewTab(n, filter));
  const list = document.getElementById('review-list');
  list.innerHTML = '';
  if (!shown.length) {
    list.innerHTML = `<p class="review-empty">${REVIEW_EMPTY[filter]}</p>`;
    return;
  }
  shown.forEach(n => list.appendChild(filter === 'payout' ? buildPayoutItem(n) : filter === 'reported' ? buildReportItem(n) : buildReviewItem(n)));
}

/* Redraw after a change, keeping keyboard focus where the reviewer was. If the request moved to
   another tab, focus goes to the one that took its place. */
function redrawReview(needId, selector) {
  const before = [...document.querySelectorAll('#review-list .review-item')];
  const index = before.findIndex(el => el.dataset.id === String(needId));
  drawReviewList();
  const same = document.querySelector(`#review-list .review-item[data-id="${needId}"]`);
  if (same) {
    ((selector && same.querySelector(selector)) || same).focus();
    return;
  }
  const items = document.querySelectorAll('#review-list .review-item');
  const next = items[Math.min(index, items.length - 1)];
  (next || document.querySelector('[data-review-filter][aria-pressed="true"]'))?.focus();
}

/* Why a resubmitted request was rejected before, and what its poster said */
function buildResubmitHistory(need) {
  const latest = need.resubmissions?.[0];
  if (!latest) return '';
  const times = need.resubmissions.length;
  /* Removed after reports before: say so, so the reviewer knows what to look for */
  const upheld = (need.reports || []).filter(r => r.status === 'upheld');
  const reasons = [...new Set(upheld.map(r => REPORT_REASONS[r.reason] || r.reason))].join(', ').toLowerCase();
  return `
    <div class="review-resubmitted">
      <p><strong>Resubmitted after being rejected${times > 1 ? ` (${times} times)` : ''}.</strong></p>
      ${upheld.length ? `<p class="review-removed">It was removed after ${upheld.length} ${upheld.length === 1 ? 'report' : 'reports'}: ${escapeHtml(reasons)}.</p>` : ''}
      ${latest.reason ? `<p>Reason given: “${escapeHtml(latest.reason)}”</p>` : ''}
      <p>${latest.reply ? `The poster says: “${escapeHtml(latest.reply)}”` : 'The poster left no message.'}</p>
    </div>`;
}

function buildReviewItem(need) {
  const status  = reviewStatus(need);
  const paid    = isPaidOut(need);
  const doc     = hasDocument(need);
  const ready   = allChecked(need);
  const id      = `review-${need.id}`;
  const note    = AppState.reviewDrafts.get(need.id) ?? need.verifiedHow ?? '';
  const who     = need.ownerName && need.ownerName !== need.name ? `${need.ownerName} (shown as ${need.name})` : need.name;
  const posted  = need.createdAt
    ? ` · Posted ${new Date(need.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
    : '';
  const docName = (need.proof || '').replace(/\s+attached$/i, '');

  let docHtml = '<span>No document attached. It can\'t be verified until one is added.</span>';
  if (doc) {
    const file = `<span>📄 ${escapeHtml(docName)}${need.proofType ? ` · ${escapeHtml(need.proofType)}` : ''}</span>`;
    if (need.proofUrl) {
      docHtml = `${file}<a class="proof-action-btn" href="${need.proofUrl}" download="${escapeHtml(need.proofFileName || 'supporting-document')}">Download document</a>`;
    } else if (need.proofPath) {
      docHtml = `${file}<button type="button" class="proof-action-btn" data-review-download>Download document</button>`;
    } else {
      docHtml = `${file}<span class="review-doc-note">Only the file name is on record; no file was uploaded.</span>`;
    }
  }

  const checksHtml = REVIEW_CHECKS.map(([key, label, help]) => {
    const off = key === 'document' && !doc;
    return `
      <label class="review-check${off ? ' is-off' : ''}">
        <input type="checkbox" data-check="${key}" ${need.checks?.[key] ? 'checked' : ''} ${off ? 'disabled' : ''} aria-describedby="${id}-${key}-help">
        <span><strong>${label}</strong><small id="${id}-${key}-help">${off ? 'Needs a document first.' : help}</small></span>
      </label>`;
  }).join('');

  const showHint = status !== 'verified' && !ready && !paid;
  const actions = paid ? '' : [
    status !== 'verified' && `<button type="button" class="btn btn-primary" data-review-status="verified" ${ready ? '' : `disabled aria-describedby="${id}-hint"`}>Mark verified</button>`,
    status !== 'rejected' && '<button type="button" class="btn btn-reject" data-review-status="rejected">Reject</button>',
    status !== 'pending' && '<button type="button" class="btn btn-outline" data-review-status="pending">Back to pending</button>',
  ].filter(Boolean).join('');

  const el = document.createElement('article');
  el.className = `review-item is-${paid ? 'paid' : status}`;
  el.dataset.id = need.id;
  el.tabIndex = -1;
  el.setAttribute('aria-labelledby', `${id}-title`);
  el.innerHTML = `
    <div class="review-head">
      <span class="badge ${categoryBadgeClass(need.category)}"><span aria-hidden="true">${categoryIcon(need.category)}</span> ${escapeHtml(need.category)}</span>
      <span class="review-status status-${paid ? 'paid' : status}">${paid ? 'Paid out' : REVIEW_STATUS_LABELS[status]}</span>
    </div>
    <h3 id="${id}-title">${escapeHtml(need.title)}</h3>
    <p class="meta">${escapeHtml(who)} · ${escapeHtml(need.location)}${posted}</p>
    <p class="review-facts">Goal ${formatGHS(need.goal)} · ${formatGHS(need.amount)} raised</p>
    ${status === 'pending' ? buildResubmitHistory(need) : ''}
    <details class="review-story">
      <summary>Read the story</summary>
      <p>${escapeHtml(need.story)}</p>
      ${need.storyMore ? `<p>${escapeHtml(need.storyMore)}</p>` : ''}
    </details>
    <div class="review-doc">${docHtml}</div>
    ${buildReviewDetails(need)}
    ${paid ? `
    ${buildPayoutSummary(payoutOf(need))}
    <p class="review-hint">Paid out, so this review is final.</p>` : `
    <fieldset class="review-checks">
      <legend>Checks</legend>
      ${checksHtml}
    </fieldset>
    <label class="review-note-label" for="${id}-note">Note shown to donors <span>(required to reject)</span></label>
    <textarea id="${id}-note" class="review-note" rows="2" maxlength="500"
      placeholder="e.g. Identity and the fee invoice were confirmed with the school.">${escapeHtml(note)}</textarea>
    <div class="review-actions">${actions}</div>
    ${showHint ? `<p class="review-hint" id="${id}-hint">Tick all three checks to verify.</p>` : ''}`}`;

  el.querySelector('.review-note')?.addEventListener('input', e => AppState.reviewDrafts.set(need.id, e.target.value));
  wireReceiptButtons(el);
  el.querySelector('[data-review-download]')?.addEventListener('click', async () => {
    try {
      window.location.href = await Backend.proofDownloadUrl(need.proofPath, need.proofFileName);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
  wireIdPhoto(el, need);
  el.querySelectorAll('[data-check]').forEach(box => {
    box.addEventListener('change', () => saveReviewCheck(need, box.dataset.check, box.checked));
  });
  el.querySelectorAll('[data-review-status]').forEach(btn => {
    btn.addEventListener('click', () => saveReviewStatus(need, btn.dataset.reviewStatus, btn));
  });
  return el;
}

function wireIdPhoto(el, need) {
  el.querySelector('[data-review-id-photo]')?.addEventListener('click', async () => {
    try {
      window.location.href = await Backend.proofDownloadUrl(need.details.idPhotoPath, need.details.idPhotoPath.split('/').pop());
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

/* A funded (or expired) verified request waiting for the Trust Team to pay whoever should be paid */
function buildPayoutItem(need) {
  const id  = `payout-${need.id}`;
  const who = need.ownerName && need.ownerName !== need.name ? `${need.ownerName} (shown as ${need.name})` : need.name;
  const why = need.amount >= need.goal
    ? 'Fully funded'
    : `Deadline passed with ${formatGHS(need.amount)} of ${formatGHS(need.goal)} raised`;

  const el = document.createElement('article');
  el.className = 'review-item is-payout';
  el.dataset.id = need.id;
  el.tabIndex = -1;
  el.setAttribute('aria-labelledby', `${id}-title`);
  el.innerHTML = `
    <div class="review-head">
      <span class="badge ${categoryBadgeClass(need.category)}"><span aria-hidden="true">${categoryIcon(need.category)}</span> ${escapeHtml(need.category)}</span>
      <span class="review-status status-funded">Ready to pay</span>
    </div>
    <h3 id="${id}-title">${escapeHtml(need.title)}</h3>
    <p class="meta">${escapeHtml(who)} · ${why}</p>
    <p class="payout-amount">Pay <strong>${formatGHS(need.amount)}</strong> to:</p>
    ${buildReviewDetails(need)}
    <form class="payout-form" novalidate>
      <div class="form-row">
        <div>
          <label class="form-label" for="${id}-to">Paid to</label>
          <input class="form-control" type="text" id="${id}-to" name="paid_to" maxlength="120" value="${escapeHtml(need.details?.payeeName || '')}" />
        </div>
        <div>
          <label class="form-label" for="${id}-ref">Transaction reference</label>
          <input class="form-control" type="text" id="${id}-ref" name="reference" maxlength="80" autocomplete="off"
            placeholder="e.g. the MoMo transaction ID" />
        </div>
      </div>
      <label class="form-label" for="${id}-receipt">Receipt</label>
      <input class="form-control form-file" type="file" id="${id}-receipt" name="receipt" accept=".jpg,.jpeg,.png,.webp,.pdf" />
      <div class="review-actions"><button type="submit" class="btn btn-primary">Record payout</button></div>
      <p class="review-hint">Pay ${formatGHS(need.amount)} first, then record it here. Once recorded, the review is final
        and the poster and everyone who gave can see the receipt.</p>
    </form>`;

  wireIdPhoto(el, need);
  const form = el.querySelector('.payout-form');
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const paidTo    = form.paid_to.value.trim();
    const reference = form.reference.value.trim();
    const file      = form.receipt.files[0] || null;
    const problem = paidTo.length < 2 ? ['paid_to', 'Enter who was paid.']
      : reference.length < 3 ? ['reference', 'Enter the transaction reference from the payment.']
      : !file ? ['receipt', 'Attach the payment receipt.'] : null;
    if (problem) {
      showToast(problem[1], 'error');
      form[problem[0]].focus();
      return;
    }
    const button = form.querySelector('[type="submit"]');
    setBusy(button, true, 'Recording…');
    let payout;
    try {
      payout = await Backend.recordPayout(need, { paidTo, reference, file }, AppState.user);
    } catch (err) {
      setBusy(button, false);
      showToast(err.message, 'error');
      return;
    }
    need.payout = payout;
    need.paidOutAt = payout.paidAt;
    const inFeed = AppState.needs.find(n => n.id === need.id);
    if (inFeed) inFeed.paidOutAt = payout.paidAt;
    showToast('Payout recorded. Everyone who gave can now see the receipt.', 'success');
    redrawReview(need.id);
  });
  return el;
}

/* ---------- reports ---------- */
const REPORT_REASONS = {
  scam:      'Looks like a scam',
  duplicate: 'Posted more than once',
  offensive: 'Offensive or inappropriate',
  other:     'Something else',
};
const REPORTS_TO_PAUSE = 3;

function openReports(need) {
  return (need.reports || []).filter(r => r.status === 'open');
}

function buildReportItem(need) {
  const id   = `report-${need.id}`;
  const open = openReports(need);
  const paid = isPaidOut(need);
  const who  = need.ownerName && need.ownerName !== need.name ? `${need.ownerName} (shown as ${need.name})` : need.name;

  const el = document.createElement('article');
  el.className = 'review-item is-reported';
  el.dataset.id = need.id;
  el.tabIndex = -1;
  el.setAttribute('aria-labelledby', `${id}-title`);
  el.innerHTML = `
    <div class="review-head">
      <span class="badge ${categoryBadgeClass(need.category)}"><span aria-hidden="true">${categoryIcon(need.category)}</span> ${escapeHtml(need.category)}</span>
      <span class="review-status status-reported">${open.length} ${open.length === 1 ? 'report' : 'reports'}${need.heldAt ? ' · Paused' : ''}</span>
    </div>
    <h3 id="${id}-title">${escapeHtml(need.title)}</h3>
    <p class="meta">${escapeHtml(who)} · ${escapeHtml(need.location)} · ${paid ? 'Paid out' : REVIEW_STATUS_LABELS[reviewStatus(need)]}</p>
    <p class="review-facts">Goal ${formatGHS(need.goal)} · ${formatGHS(need.amount)} raised</p>
    <details class="review-story">
      <summary>Read the story</summary>
      <p>${escapeHtml(need.story)}</p>
      ${need.storyMore ? `<p>${escapeHtml(need.storyMore)}</p>` : ''}
    </details>
    <ul class="report-list" aria-label="Reports">
      ${open.map(r => `
        <li>
          <strong>${escapeHtml(REPORT_REASONS[r.reason] || r.reason)}</strong>${r.details ? `: “${escapeHtml(r.details)}”` : ''}
          <span class="report-by">${escapeHtml(r.reporterName)} · ${timeAgo(r.at)}</span>
        </li>`).join('')}
    </ul>
    ${paid ? '' : `
    <label class="review-note-label" for="${id}-note">Note to the poster <span>(required to remove)</span></label>
    <textarea id="${id}-note" class="review-note" rows="2" maxlength="500" placeholder="e.g. The invoice had been edited."></textarea>`}
    <div class="review-actions">
      <button type="button" class="btn btn-outline" data-report-outcome="dismissed">Dismiss reports</button>
      ${paid ? '' : '<button type="button" class="btn btn-reject" data-report-outcome="upheld">Remove request</button>'}
    </div>
    <p class="review-hint">${paid
      ? "Paid out, so it can't be removed. Dismissing closes the reports."
      : 'Dismissing reopens it to gifts. Removing rejects it and shows your note to its poster.'}</p>`;

  el.querySelectorAll('[data-report-outcome]').forEach(btn => btn.addEventListener('click', async () => {
    const outcome = btn.dataset.reportOutcome;
    const noteBox = el.querySelector('.review-note');
    const note = noteBox?.value.trim() || '';
    if (outcome === 'upheld' && !note) {
      showToast('Add a note saying why the request is being removed. Its poster will see it.', 'error');
      noteBox.focus();
      return;
    }
    setBusy(btn, true, 'Saving…');
    try {
      await Backend.resolveReports(need.id, outcome, note);
    } catch (err) {
      setBusy(btn, false);
      showToast(err.message, 'error');
      return;
    }
    need.reports = (need.reports || []).map(r => (r.status === 'open' ? { ...r, status: outcome } : r));
    need.heldAt = null;
    if (outcome === 'upheld') applyReviewStatus(need, 'rejected', note);
    syncFeedNeed(need);
    showToast(outcome === 'upheld' ? 'Removed. Its poster can see your note.' : 'Reports dismissed. The request is open to gifts again.', 'success');
    redrawReview(need.id);
  }));
  return el;
}

let reportingNeed = null;

function openReportModal(need) {
  reportingNeed = need;
  const form = document.getElementById('report-form');
  form.reset();
  document.getElementById('report-need-title').textContent = need.title;
  openModal('modal-report');
  setTimeout(() => form.querySelector('input[name="reason"]')?.focus(), 150);
}

/* Demo mode keeps reports on the request, as the database would */
function recordDemoReport(need, reason, details) {
  need.reports = [...(need.reports || []),
    { id: Date.now(), reason, details, status: 'open', reporterName: AppState.user?.name || 'You', at: Date.now() }];
  return openReports(need).length >= REPORTS_TO_PAUSE && !need.heldAt && !need.paidOutAt;
}

function initReportForm() {
  const form = document.getElementById('report-form');
  if (!form) return;
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const need = reportingNeed;
    if (!need) return;
    const reason  = form.reason.value;
    const details = form.details.value.trim();
    if (!reason) {
      showToast('Choose why you are reporting this request.', 'error');
      form.querySelector('input[name="reason"]').focus();
      return;
    }
    if (reason === 'other' && !details) {
      showToast('Say what is wrong with this request.', 'error');
      form.details.focus();
      return;
    }
    const button = form.querySelector('[type="submit"]');
    setBusy(button, true, 'Sending…');
    let paused;
    try {
      paused = await Backend.reportNeed(need.id, reason, details);
    } catch (err) {
      showToast(err.message, 'error');
      return;
    } finally {
      setBusy(button, false);
    }
    if (Backend.mode === 'demo') paused = recordDemoReport(need, reason, details);
    AppState.reported.add(need.id);
    if (paused) need.heldAt = Date.now();
    reportingNeed = null;
    closeModals(false);
    showToast(paused
      ? 'Thanks for reporting. This request is now paused while the Trust Team checks it.'
      : 'Thanks for reporting. The Trust Team will look into it.', 'success');
    redrawAfterLiveChange(need.id);
    /* Back to where they were: the card's report button, now showing Reported */
    (document.querySelector(`.need-card[data-id="${need.id}"] [data-action="report"]`) || document.getElementById('btn-pass'))?.focus();
  });
}

function applyReviewStatus(need, status, note) {
  need.status      = status;
  need.verified    = status === 'verified';
  need.verifiedBy  = status === 'pending' ? 'Pending review' : 'SwipeHelp Trust Team';
  need.verifiedHow = note || undefined;
  need.reviewerId  = status === 'pending' ? null : AppState.user?.id;
}

/* Keep the swipe feed in step: rejected requests leave it, others show the new checks and status */
function syncFeedNeed(need) {
  const i = AppState.needs.findIndex(n => n.id === need.id);
  if (reviewStatus(need) === 'rejected') {
    if (i >= 0) AppState.needs.splice(i, 1);
  } else if (i >= 0) {
    Object.assign(AppState.needs[i], {
      status: need.status, verified: need.verified, verifiedBy: need.verifiedBy,
      verifiedHow: need.verifiedHow, checks: { ...need.checks }, heldAt: need.heldAt ?? null,
    });
  } else {
    AppState.needs.push(Backend.mode === 'demo' ? need : { ...need });
  }
}

async function saveReviewCheck(need, key, checked) {
  const before = { ...need.checks };
  const wasVerified = reviewStatus(need) === 'verified';
  need.checks = { ...need.checks, [key]: checked };
  let status;
  try {
    status = await Backend.setNeedChecks(need.id, { [key]: checked });
  } catch (err) {
    need.checks = before;
    redrawReview(need.id, `[data-check="${key}"]`);
    showToast(err.message, 'error');
    return;
  }
  /* The database sends a verified request back to pending when a check is unticked; demo mode does the same */
  status ||= wasVerified && !allChecked(need) ? 'pending' : reviewStatus(need);
  if (status !== reviewStatus(need)) {
    applyReviewStatus(need, status, need.verifiedHow);
    showToast('Back to pending: a check was unticked.');
  }
  syncFeedNeed(need);
  redrawReview(need.id, `[data-check="${key}"]`);
}

async function saveReviewStatus(need, status, button) {
  const noteBox = document.getElementById(`review-${need.id}-note`);
  const note = noteBox.value.trim();
  if (status === 'rejected' && !note) {
    showToast('Add a note saying why before rejecting.', 'error');
    noteBox.focus();
    return;
  }
  setBusy(button, true, 'Saving…');
  try {
    await Backend.setNeedStatus(need.id, status, note);
  } catch (err) {
    setBusy(button, false);
    showToast(err.message, 'error');
    return;
  }
  AppState.reviewDrafts.delete(need.id);
  applyReviewStatus(need, status, note);
  syncFeedNeed(need);
  showToast(REVIEW_SAVED[status], 'success');
  redrawReview(need.id);
}

function initReviewTabs() {
  document.getElementById('review-live-btn').addEventListener('click', () => {
    drawReviewList();
    document.querySelector('[data-review-filter][aria-pressed="true"]')?.focus();
  });
  document.querySelectorAll('[data-review-filter]').forEach(tab => {
    tab.addEventListener('click', () => {
      AppState.reviewFilter = tab.dataset.reviewFilter;
      drawReviewList();
    });
  });
}

/* ============================================================
   AVATAR
   ============================================================ */
function updateAvatar() {
  document.querySelectorAll('.avatar, .nav-avatar').forEach(el => {
    el.textContent = AppState.user?.initials || 'U';
  });
  /* Trust Team accounts get the reviewer mode: its own look, and no giving or posting */
  const trustTeam = !!AppState.user?.isTrustTeam;
  document.body.classList.toggle('role-reviewer', trustTeam);
  document.getElementById('dnav-review').hidden = !trustTeam;
  document.getElementById('profile-trust').hidden = !trustTeam;
  document.getElementById('profile-requests-section').hidden = trustTeam;
  document.querySelector('.desktop-nav .nav-logo').setAttribute('aria-label',
    trustTeam ? 'SwipeHelp, go to the review queue' : 'SwipeHelp, go to Discover');
}

/* What to draw when each page opens from a link or back button */
const PAGE_ENTER = {
  'page-discover': renderDiscover,
  'page-post':     initPostNeed,
  'page-activity': renderActivity,
  'page-profile':  renderProfile,
  'page-review':   renderReview,
};

/* ============================================================
   CATEGORY FILTER CHIPS
   ============================================================ */
function setFilter(filter) {
  AppState.activeFilter = filter;
  if (filter === 'saved' || filter === 'contributed') AppState.viewPassed.clear();
  document.querySelectorAll('[data-filter]').forEach(c => {
    const selected = c.dataset.filter === filter;
    c.classList.toggle('active', selected);
    c.setAttribute('aria-pressed', selected);
  });
}

function initChipFilters() {
  document.querySelectorAll('[data-filter]').forEach(chip => {
    chip.addEventListener('click', () => {
      setFilter(chip.dataset.filter);
      renderDiscover();
    });
  });
  document.getElementById('btn-undo')?.addEventListener('click', undoLastAction);
  document.getElementById('btn-show-skipped')?.addEventListener('click', showSkippedAgain);
}

/* ============================================================
   LANDING: live totals
   ============================================================ */
async function renderLandingStats() {
  const bar = document.getElementById('landing-stats');
  if (!bar) return;
  let needs;
  try {
    needs = Backend.mode === 'demo' ? AppState.needs : await Backend.loadNeeds();
  } catch {
    return; /* No numbers is better than wrong ones: the bar stays hidden */
  }
  if (!needs.length) return;
  const totals = platformStats(needs);
  document.getElementById('ls-posted').textContent   = totals.posted.toLocaleString('en-GH');
  document.getElementById('ls-raised').textContent   = formatGHSShort(totals.raised);
  document.getElementById('ls-funded').textContent   = totals.funded.toLocaleString('en-GH');
  document.getElementById('ls-verified').textContent = `${totals.verified}%`;
  bar.hidden = false;
}

/* ============================================================
   NOTIFICATIONS
   Written by the database (see 20261217000000_notifications_and_safety.sql) and read here.
   Opening the list marks them read; new ones arrive live.
   ============================================================ */
let stopWatchingNotes = () => {};
let notesOpener = null;

const NOTE_ICONS = {
  verified: '✔', rejected: '✖', paused: '⏸', reopened: '▶', gift: '💚',
  paid_out: '🧾', gave_paid_out: '🧾', thanks: '💌', reported: '🚩',
};

async function loadNotifications() {
  try {
    AppState.notifications = await Backend.loadNotifications();
  } catch {
    return; /* The bell just stays empty; everything else still works */
  }
  renderBells();
}

function addNotification(note) {
  if (AppState.notifications.some(n => n.id === note.id)) return;
  AppState.notifications.unshift(note);
  renderBells();
  if (!document.getElementById('notif-panel').hidden) drawNotifications();
  showToast(note.title);
}

function unreadCount() {
  return AppState.notifications.filter(n => !n.read).length;
}

function renderBells() {
  const unread = unreadCount();
  document.querySelectorAll('[data-notif-bell]').forEach(bell => {
    const count = bell.querySelector('.notif-count');
    count.hidden = !unread;
    count.textContent = !unread ? '' : unread > 9 ? '9+' : String(unread);
    bell.setAttribute('aria-label', unread ? `Notifications, ${unread} unread` : 'Notifications');
  });
}

function drawNotifications(unreadIds = new Set()) {
  const list = document.getElementById('notif-list');
  if (!AppState.notifications.length) {
    list.innerHTML = `<li class="notif-empty">Nothing yet. You'll hear here when your requests are reviewed,
      receive gifts or are paid out, and when requests you gave to send a thank-you.</li>`;
    return;
  }
  list.innerHTML = AppState.notifications.map(n => `
    <li>
      <button type="button" class="notif-item${unreadIds.has(n.id) ? ' is-new' : ''}" data-note="${n.id}">
        <span class="notif-icon" aria-hidden="true">${NOTE_ICONS[n.kind] || '🔔'}</span>
        <span class="notif-text">
          <strong>${escapeHtml(n.title)}</strong>
          ${n.body ? `<span>${escapeHtml(n.body)}</span>` : ''}
          <small>${unreadIds.has(n.id) ? 'New · ' : ''}${timeAgo(n.at)}</small>
        </span>
      </button>
    </li>`).join('');
  list.querySelectorAll('[data-note]').forEach(btn => btn.addEventListener('click', () => {
    const note = AppState.notifications.find(n => n.id === Number(btn.dataset.note));
    closeNotifications(false);
    if (note) openNotificationTarget(note);
  }));
}

/* Under the bell that opened it, kept on screen */
function placeNotifications(bell) {
  const panel = document.getElementById('notif-panel');
  const r = bell.getBoundingClientRect();
  const width = Math.min(380, window.innerWidth - 24);
  panel.style.top = `${Math.round(r.bottom + 8)}px`;
  panel.style.right = `${Math.max(12, Math.min(Math.round(window.innerWidth - r.right), window.innerWidth - width - 12))}px`;
}

function openNotifications(bell) {
  const panel = document.getElementById('notif-panel');
  notesOpener = bell;
  placeNotifications(bell);
  const unreadIds = new Set(AppState.notifications.filter(n => !n.read).map(n => n.id));
  drawNotifications(unreadIds);
  panel.hidden = false;
  document.querySelectorAll('[data-notif-bell]').forEach(b => b.setAttribute('aria-expanded', String(b === bell)));
  (panel.querySelector('.notif-item') || document.getElementById('notif-close')).focus();
  if (unreadIds.size) {
    AppState.notifications.forEach(n => { n.read = true; });
    renderBells();
    Backend.markNotificationsRead().catch(() => {});
  }
}

function closeNotifications(restoreFocus = true) {
  const panel = document.getElementById('notif-panel');
  if (!panel || panel.hidden) return;
  panel.hidden = true;
  document.querySelectorAll('[data-notif-bell]').forEach(b => b.setAttribute('aria-expanded', 'false'));
  if (restoreFocus && notesOpener && document.contains(notesOpener)) notesOpener.focus();
  notesOpener = null;
}

/* Where each notification leads: reports to the review queue, everything else to My Requests / My Impact */
function openNotificationTarget(note) {
  if (note.kind === 'reported' && AppState.user?.isTrustTeam) {
    AppState.reviewFilter = 'reported';
    navigate('page-review', { onEnter: renderReview });
    return;
  }
  navigate('page-activity', { onEnter: renderActivity });
  const track = document.querySelector(`#activity-list .request-track[data-id="${note.needId}"]`);
  if (track) {
    track.scrollIntoView({ block: 'center' });
    track.focus({ preventScroll: true });
  }
}

function initNotifications() {
  document.querySelectorAll('[data-notif-bell]').forEach(bell => bell.addEventListener('click', e => {
    e.stopPropagation();
    if (!document.getElementById('notif-panel').hidden && notesOpener === bell) closeNotifications();
    else openNotifications(bell);
  }));
  document.getElementById('notif-close').addEventListener('click', () => closeNotifications());
  document.addEventListener('click', e => {
    if (!e.target.closest('#notif-panel, [data-notif-bell]')) closeNotifications(false);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !document.getElementById('notif-panel').hidden) {
      e.stopImmediatePropagation();
      closeNotifications();
    }
  }, true);
  /* Phones resize as the address bar hides; keep the list under its bell, or close it if the bell went away */
  window.addEventListener('resize', () => {
    if (!notesOpener) return;
    if (notesOpener.getClientRects().length) placeNotifications(notesOpener);
    else closeNotifications(false);
  });
  renderBells();
}

/* Open the notification a phone notification was about, once the app has loaded */
function openNotificationById(id) {
  const note = AppState.notifications.find(n => n.id === id);
  if (note) openNotificationTarget(note);
}

/* ============================================================
   TWO-STEP SIGN-IN (Trust Team)
   Trust Team accounts can move money, so after the password they also enter a code from an
   authenticator app. The database refuses Trust Team actions from a session without it.
   ============================================================ */
let secondStepFactor = null;
let secondStepKind = null;

async function openSecondStep(user) {
  const setup = user.secondStep === 'enroll';
  secondStepKind = user.secondStep;
  secondStepFactor = null;
  document.getElementById('second-step-sub').textContent = setup
    ? 'Trust Team accounts can move money, so they need a code from your phone as well as your password. Set it up once; after that you enter a code each time you log in.'
    : 'Enter the 6-digit code from your authenticator app to open the review queue.';
  document.getElementById('second-step-setup').hidden = !setup;
  document.getElementById('second-step-qr').removeAttribute('src');
  document.getElementById('second-step-secret').textContent = '';
  document.getElementById('second-step-form').reset();
  openModal('modal-second-step');
  try {
    const started = await Backend.startSecondStep(user.secondStep);
    secondStepFactor = started.factorId;
    if (setup) {
      document.getElementById('second-step-qr').src = started.qr;
      document.getElementById('second-step-secret').textContent = started.secret.replace(/(.{4})(?=.)/g, '$1 ');
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function initSecondStep() {
  const form = document.getElementById('second-step-form');
  if (!form) return;
  const input = form.code;
  input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, '').slice(0, 6); });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (!/^\d{6}$/.test(input.value)) {
      showToast('Enter the 6-digit code from your authenticator app.', 'error');
      input.focus();
      return;
    }
    if (!secondStepFactor) {
      showToast('Still getting ready. Try again in a moment.', 'error');
      return;
    }
    const button = form.querySelector('[type="submit"]');
    setBusy(button, true, 'Checking…');
    let user;
    try {
      user = await Backend.finishSecondStep(secondStepFactor, input.value);
    } catch (err) {
      showToast(err.message, 'error');
      input.select();
      return;
    } finally {
      setBusy(button, false);
    }
    const wasSetup = secondStepKind === 'enroll';
    closeModals(false, true);
    form.reset();
    if (wasSetup) showToast('Two-step sign-in is on. Next time, you will enter a code from the app after your password.', 'success');
    await enterApp(user);
  });
  document.getElementById('second-step-logout').addEventListener('click', async () => {
    try { await Backend.signOut(); } catch { /* leaving anyway */ }
    leaveApp();
  });
}

/* ============================================================
   ACCOUNT SETTINGS: phone notifications, password, your data, deleting the account
   ============================================================ */
function renderAccountSettings() {
  const trust = !!AppState.user?.isTrustTeam;
  /* Trust Team accounts are removed by the project owner, not from here */
  document.getElementById('delete-row').hidden = trust;
  renderPushRow();
}

function openNewPassword(changing) {
  document.getElementById('new-password-title').textContent = changing ? 'Change your password' : 'Choose a new password';
  document.getElementById('new-password-sub').textContent = changing
    ? "Choose a new password. You'll use it the next time you log in."
    : "You're signed in from your reset link. Choose a new password to finish.";
  openModal('modal-new-password');
}

/* ---------- phone notifications ---------- */
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const installedApp = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

function pushAvailable() {
  return Backend.mode !== 'demo' && !!Backend.pushKey && /^https?:$/.test(window.location.protocol)
    && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

async function currentPushSubscription() {
  if (!pushAvailable()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

async function renderPushRow() {
  const row = document.getElementById('push-row');
  const status = document.getElementById('push-status');
  const button = document.getElementById('btn-push');
  /* iPhones only allow it once SwipeHelp is on the Home Screen */
  if (!pushAvailable()) {
    const iosTab = Backend.mode !== 'demo' && !!Backend.pushKey && isIos() && !installedApp();
    row.hidden = !iosTab;
    if (iosTab) {
      status.textContent = 'On iPhone and iPad, first add SwipeHelp to your Home Screen (Share, then Add to Home Screen), then turn this on from there.';
      button.hidden = true;
    }
    return;
  }
  row.hidden = false;
  button.hidden = false;
  const sub = await currentPushSubscription().catch(() => null);
  const blocked = Notification.permission === 'denied';
  button.textContent = sub ? 'Turn off' : 'Turn on';
  button.disabled = blocked && !sub;
  status.textContent = sub
    ? 'On for this device. You get a notification when something happens, even with SwipeHelp closed.'
    : blocked
      ? "Notifications are blocked for SwipeHelp in this browser. Allow them in the browser's site settings, then come back here."
      : 'Get a notification on this device when something happens, even with SwipeHelp closed.';
}

function keyBytes(base64url) {
  const raw = atob(base64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - base64url.length % 4) % 4));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}

async function turnOnPush() {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(permission === 'denied'
      ? "Notifications are blocked for SwipeHelp in this browser. Allow them in the browser's site settings, then try again."
      : 'Notifications were not allowed.');
  }
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription()
    || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(Backend.pushKey) });
  await Backend.savePushDevice(sub);
}

async function turnOffPush() {
  const sub = await currentPushSubscription();
  if (!sub) return;
  try {
    await Backend.removePushDevice(sub.endpoint);
  } finally {
    await sub.unsubscribe();
  }
}

/* ---------- your data ---------- */
function myDataExport() {
  const user = AppState.user;
  const iso = t => (t ? new Date(t).toISOString() : null);
  return {
    exportedAt: new Date().toISOString(),
    profile: { name: user.name, email: user.email || null, role: user.role, trustTeam: !!user.isTrustTeam },
    requests: myRequests().map(n => ({
      id: n.id, title: n.title, category: n.category, story: n.story, moreStory: n.storyMore || null,
      location: n.location || null, goal: n.goal, raised: n.amount, donors: n.donors, deadline: n.deadline || null,
      status: reviewStatus(n),
      payout: AppState.payouts.get(n.id)
        ? (({ amount, paidTo, reference, paidAt }) => ({ amount, paidTo, reference, paidAt: iso(paidAt) }))(AppState.payouts.get(n.id))
        : null,
      thankYous: (AppState.updates.get(n.id) || []).map(u => ({ message: u.message, postedAt: iso(u.at) })),
    })),
    gifts: AppState.activityLog.filter(e => e.type === 'donation').map(e => ({
      requestId: e.needId, request: e.title, amount: e.amount, date: iso(e.ts),
    })),
    savedRequests: AppState.saved.map(id => ({ id, title: findNeed(id)?.title || null })),
    reportedRequests: [...AppState.reported],
    notifications: AppState.notifications.map(n => ({ title: n.title, body: n.body, date: iso(n.at), read: n.read })),
  };
}

function downloadFile(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------- deleting the account ---------- */
async function openDeleteAccount() {
  const blocked = document.getElementById('delete-blocked');
  const form = document.getElementById('delete-account-form');
  form.reset();
  blocked.hidden = true;
  form.hidden = false;
  openModal('modal-delete-account');
  let reason = null;
  try {
    reason = await Backend.accountDeletionBlocker();
  } catch (err) {
    reason = err.message;
  }
  if (reason) {
    blocked.textContent = reason;
    blocked.hidden = false;
    form.hidden = true;
  }
}

function initAccountSettings() {
  document.getElementById('btn-change-password')?.addEventListener('click', () => openNewPassword(true));
  document.getElementById('btn-download-data')?.addEventListener('click', () => {
    if (!AppState.user) return;
    const json = JSON.stringify(myDataExport(), null, 2);
    downloadFile(`swipehelp-my-data-${new Date().toISOString().slice(0, 10)}.json`, new Blob([json], { type: 'application/json' }));
    showToast('Your data is downloading.', 'success');
  });
  document.getElementById('btn-push')?.addEventListener('click', async e => {
    const button = e.currentTarget;
    const on = button.textContent === 'Turn off';
    setBusy(button, true, on ? 'Turning off…' : 'Turning on…');
    try {
      if (on) await turnOffPush();
      else await turnOnPush();
      showToast(on ? 'Phone notifications are off for this device.' : 'Phone notifications are on for this device.', 'success');
    } catch (err) {
      showToast(err.message || 'Could not change notifications. Please try again.', 'error');
    } finally {
      setBusy(button, false);
      renderPushRow();
    }
  });
  document.getElementById('btn-delete-account')?.addEventListener('click', openDeleteAccount);
  document.getElementById('delete-account-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.currentTarget;
    if (form.confirm.value.trim().toUpperCase() !== 'DELETE') {
      showToast('Type DELETE to confirm.', 'error');
      form.confirm.focus();
      return;
    }
    const button = form.querySelector('[type="submit"]');
    setBusy(button, true, 'Deleting…');
    try {
      await turnOffPush().catch(() => {});
      await Backend.deleteAccount();
    } catch (err) {
      showToast(err.message, 'error');
      return;
    } finally {
      setBusy(button, false);
    }
    leaveApp('Your account has been deleted.');
  });
}

/* ============================================================
   TRUST TEAM OVERVIEW (top of the review queue)
   ============================================================ */
function hoursLabel(h) {
  if (h === null || h === undefined) return '–';
  const hours = Number(h);
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
  if (hours < 48) return `${Math.round(hours * 10) / 10} hrs`;
  return `${Math.round(hours / 2.4) / 10} days`;
}

/* Demo mode has no database: work out what we can from the requests on screen */
function demoOverview() {
  const all = AppState.review || AppState.needs;
  const open = all.filter(n => reviewStatus(n) === 'verified' && !n.paidOutAt && n.amount < n.goal);
  const raised = roundMoney(all.reduce((s, n) => s + n.amount, 0));
  return {
    pending: all.filter(n => reviewStatus(n) === 'pending').length,
    toPayOut: all.filter(n => inReviewTab(n, 'payout')).length,
    openReports: all.reduce((s, n) => s + (n.reports || []).filter(r => r.status === 'open').length, 0),
    paused: all.filter(n => n.heldAt && !n.paidOutAt).length,
    open: open.length,
    endingSoon: open.filter(n => { const d = daysLeft(n.deadline); return d !== null && d >= 0 && d <= 7; }).length,
    raised, raised30: raised, paidOut: 0, paidCount: 0,
    gifts: all.reduce((s, n) => s + n.donors, 0), donors: null,
    reviewHours: null, payoutHours: null,
  };
}

async function renderTrustOverview() {
  const box = document.getElementById('trust-overview');
  if (!box || !AppState.user?.isTrustTeam) return;
  let o;
  try {
    o = Backend.mode === 'demo' ? demoOverview() : await Backend.loadTrustOverview();
  } catch {
    o = null;
  }
  if (!o) {
    box.hidden = true;
    return;
  }
  const money = v => formatGHS(roundMoney(Number(v) || 0));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const cards = [
    { label: 'Waiting for review', value: o.pending, tab: 'pending' },
    { label: 'To pay out', value: o.toPayOut, tab: 'payout' },
    { label: 'Open reports', value: o.openReports, tab: 'reported', warn: o.openReports > 0 },
    { label: 'Paused', value: o.paused, note: 'by reports' },
    { label: 'Taking gifts', value: o.open, note: `${o.endingSoon} ending within 7 days` },
    { label: 'Raised', value: money(o.raised), note: `${money(o.raised30)} in the last 30 days` },
    { label: 'Paid out', value: money(o.paidOut), note: plural(o.paidCount, 'request', 'requests') },
    { label: 'Gifts', value: o.gifts, note: o.donors === null ? '' : `from ${plural(o.donors, 'donor', 'donors')}` },
    { label: 'Time to review', value: hoursLabel(o.reviewHours), note: 'average, last 90 days' },
    { label: 'Time to pay out', value: hoursLabel(o.payoutHours), note: 'after the last gift, last 90 days' },
  ];
  document.getElementById('overview-grid').innerHTML = cards.map(c => {
    const inner = `<span class="overview-label">${c.label}</span><span class="overview-value">${c.value}</span>${c.note ? `<span class="overview-note">${escapeHtml(c.note)}</span>` : ''}`;
    return c.tab
      ? `<button type="button" class="overview-card${c.warn ? ' is-warn' : ''}" data-overview-tab="${c.tab}">${inner}</button>`
      : `<div class="overview-card">${inner}</div>`;
  }).join('');
  document.querySelectorAll('[data-overview-tab]').forEach(btn => btn.addEventListener('click', () => {
    const tab = document.querySelector(`[data-review-filter="${btn.dataset.overviewTab}"]`);
    tab?.click();
    tab?.focus();
  }));
  box.hidden = false;
}

/* ============================================================
   SHARE YOUR IMPACT
   A picture for WhatsApp or Instagram, drawn here. It names no one who was helped.
   ============================================================ */
const HEART_PATH = 'M12 21s-9-6-9-11a6 6 0 0 1 9-5.2A6 6 0 0 1 21 10c0 5-9 11-9 11z';
let impactBlob = null;

function impactFacts() {
  const { total, helped } = donationStats();
  const categories = [...new Set(AppState.activityLog.filter(e => e.type === 'donation')
    .map(e => findNeed(e.needId)?.category || e.category).filter(Boolean))];
  return { total, helped, categories };
}

function siteAddress() {
  return /^https?:$/.test(window.location.protocol) && !/^(localhost|127\.)/.test(window.location.hostname)
    ? window.location.host : 'swipehelp.netlify.app';
}

async function drawImpactImage(showAmount) {
  const { total, helped, categories } = impactFacts();
  const size = 1080;
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
  const ctx = canvas.getContext('2d');
  await document.fonts?.ready;
  const font = (weight, px) => `${weight} ${px}px Inter, "Segoe UI", system-ui, sans-serif`;
  const heart = (x, y, scale, color) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = color;
    ctx.fill(new Path2D(HEART_PATH));
    ctx.restore();
  };

  ctx.fillStyle = '#f8f4ec';
  ctx.fillRect(0, 0, size, size);
  /* Soft hearts in the background */
  heart(760, 80, 16, 'rgba(242,165,22,0.13)');
  heart(-60, 640, 14, 'rgba(21,122,82,0.08)');

  /* Logo */
  ctx.fillStyle = '#157a52';
  ctx.beginPath();
  ctx.roundRect(80, 80, 96, 96, 26);
  ctx.fill();
  heart(98, 96, 2.5, '#ffffff');
  ctx.fillStyle = '#111827';
  ctx.font = font(700, 48);
  ctx.textBaseline = 'middle';
  ctx.fillText('SwipeHelp', 200, 130);

  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#374151';
  ctx.font = font(600, 56);
  ctx.fillText("I've helped", 80, 400);
  ctx.fillStyle = '#157a52';
  ctx.font = font(800, 190);
  const count = String(helped);
  ctx.fillText(count, 72, 590);
  const countWidth = ctx.measureText(count).width;
  ctx.font = font(800, 84);
  ctx.fillText(helped === 1 ? 'person' : 'people', 72 + countWidth + 28, 590);

  let y = 680;
  if (showAmount) {
    ctx.fillStyle = '#8a5200';
    ctx.font = font(700, 60);
    ctx.fillText(`${formatGHS(total)} given`, 80, y);
    y += 80;
  }
  if (categories.length) {
    ctx.fillStyle = '#5b6472';
    ctx.font = font(500, 42);
    ctx.fillText(`with ${categories.slice(0, 4).join(', ').replace(/, ([^,]*)$/, ' and $1').toLowerCase()}`, 80, y);
  }

  /* Call to action */
  ctx.fillStyle = '#157a52';
  ctx.beginPath();
  ctx.roundRect(80, 880, 920, 120, 60);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = font(600, 40);
  ctx.textAlign = 'center';
  ctx.fillText(`Help someone too at ${siteAddress()}`, 540, 953);
  ctx.textAlign = 'left';

  return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
}

async function refreshImpactImage() {
  const showAmount = document.getElementById('impact-amount').checked;
  impactBlob = await drawImpactImage(showAmount);
  const img = document.getElementById('impact-preview');
  if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
  img.src = URL.createObjectURL(impactBlob);
  const { total, helped } = impactFacts();
  img.alt = `I've helped ${helped} ${helped === 1 ? 'person' : 'people'} on SwipeHelp${showAmount ? `, ${formatGHS(total)} given` : ''}.`;
  const file = new File([impactBlob], 'swipehelp-impact.png', { type: 'image/png' });
  document.getElementById('btn-impact-share').hidden = !(navigator.canShare && navigator.canShare({ files: [file] }));
}

function initShareImpact() {
  document.getElementById('btn-share-impact')?.addEventListener('click', async () => {
    openModal('modal-share-impact');
    await refreshImpactImage();
    document.querySelector('#modal-share-impact .btn:not([hidden])')?.focus();
  });
  document.getElementById('impact-amount')?.addEventListener('change', refreshImpactImage);
  document.getElementById('btn-impact-download')?.addEventListener('click', () => {
    if (impactBlob) downloadFile('swipehelp-impact.png', impactBlob);
  });
  document.getElementById('btn-impact-share')?.addEventListener('click', async () => {
    if (!impactBlob) return;
    const { helped } = impactFacts();
    try {
      await navigator.share({
        files: [new File([impactBlob], 'swipehelp-impact.png', { type: 'image/png' })],
        text: `I've helped ${helped} ${helped === 1 ? 'person' : 'people'} on SwipeHelp. Help someone too: https://${siteAddress()}`,
      });
    } catch (err) {
      if (err.name !== 'AbortError') showToast('Could not share. Download the image instead.', 'error');
    }
  });
}

/* ============================================================
   SEARCH AND FILTERS (Discover)
   ============================================================ */
function searchActive() {
  const s = AppState.search;
  return !!(s.text || s.location || s.endingSoon || s.almostFunded);
}

function matchesSearch(need) {
  if (!need) return false;
  const s = AppState.search;
  if (s.text) {
    const haystack = [need.title, need.story, need.storyMore, need.name, need.location, need.category].join(' ').toLowerCase();
    if (!s.text.toLowerCase().split(/\s+/).filter(Boolean).every(word => haystack.includes(word))) return false;
  }
  if (s.location && need.location !== s.location) return false;
  if (s.endingSoon) {
    const days = daysLeft(need.deadline);
    if (days === null || days < 0 || days > 7) return false;
  }
  /* Close to the goal, but still taking gifts */
  if (s.almostFunded && !(need.goal > 0 && need.amount < need.goal && need.amount / need.goal >= 0.8)) return false;
  return true;
}

/* The controls show what AppState.search holds; the location list comes from the requests loaded */
function syncSearchControls() {
  const s = AppState.search;
  const input = document.getElementById('need-search');
  if (!input) return;
  if (input.value.trim() !== s.text) input.value = s.text;
  const select = document.getElementById('filter-location');
  const places = [...new Set(AppState.needs.map(n => n.location).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  if (s.location && !places.includes(s.location)) places.push(s.location);
  const options = ['<option value="">Anywhere</option>', ...places.map(pl => `<option>${escapeHtml(pl)}</option>`)].join('');
  if (select.innerHTML !== options) select.innerHTML = options;
  select.value = s.location;
  document.getElementById('filter-ending').checked = s.endingSoon;
  document.getElementById('filter-almost').checked = s.almostFunded;
  document.getElementById('filters-on').hidden = !(s.location || s.endingSoon || s.almostFunded);
}

function applySearch() {
  syncSearchControls();
  renderDiscover();
}

function clearSearch() {
  AppState.search = { text: '', location: '', endingSoon: false, almostFunded: false };
  applySearch();
}

function initSearch() {
  const input = document.getElementById('need-search');
  if (!input) return;
  let typing;
  input.addEventListener('input', () => {
    clearTimeout(typing);
    typing = setTimeout(() => {
      AppState.search.text = input.value.trim();
      applySearch();
    }, 200);
  });
  const toggle = document.getElementById('btn-more-filters');
  const panel = document.getElementById('more-filters');
  toggle.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
    if (!panel.hidden) document.getElementById('filter-location').focus();
  });
  document.getElementById('filter-location').addEventListener('change', e => { AppState.search.location = e.target.value; applySearch(); });
  document.getElementById('filter-ending').addEventListener('change', e => { AppState.search.endingSoon = e.target.checked; applySearch(); });
  document.getElementById('filter-almost').addEventListener('change', e => { AppState.search.almostFunded = e.target.checked; applySearch(); });
  document.getElementById('btn-clear-filters').addEventListener('click', () => { clearSearch(); input.focus(); });
  document.getElementById('btn-clear-search').addEventListener('click', () => { clearSearch(); input.focus(); });
}

/* ============================================================
   INSTALLING THE APP
   Chrome and Edge offer an install prompt, shown from the profile page. iPhones and iPads
   have none, so there it says how to add SwipeHelp from the Share menu.
   ============================================================ */
let installPrompt = null;

function isInstalledApp() {
  return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}

function updateInstallOffer() {
  const section = document.getElementById('profile-install');
  if (!section) return;
  const apple = /iphone|ipad|ipod/i.test(navigator.userAgent) || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  section.hidden = isInstalledApp() || (!installPrompt && !apple);
  document.getElementById('btn-install').hidden = !installPrompt;
  document.getElementById('install-text').textContent = installPrompt
    ? 'Add SwipeHelp to your home screen. It opens full screen, like any other app.'
    : 'Add SwipeHelp to your home screen: tap the Share button, then “Add to Home Screen”.';
}

function initInstall() {
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    installPrompt = e;
    updateInstallOffer();
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    updateInstallOffer();
    showToast('SwipeHelp is installed. Open it from your home screen.', 'success');
  });
  document.getElementById('btn-install')?.addEventListener('click', async () => {
    if (!installPrompt) return;
    const prompt = installPrompt;
    installPrompt = null;
    await prompt.prompt();
    await prompt.userChoice.catch(() => null);
    updateInstallOffer();
  });
  updateInstallOffer();
  /* Only on a real web address: browsers don't run service workers for files opened from disk */
  if ('serviceWorker' in navigator && /^https?:$/.test(window.location.protocol)) {
    navigator.serviceWorker.register('sw.js').catch(err => console.warn('SwipeHelp: offline support is unavailable.', err));
  }
}

/* ============================================================
   BOOT
   ============================================================ */
document.addEventListener('DOMContentLoaded', () => {
  /* Start on the landing page; go straight to the app if already signed in */
  navigate('page-landing');

  /* Opened from a shared link: remember which request, and tidy the address */
  const sharedId = Number(new URLSearchParams(window.location.search).get('need')) || null;
  if (sharedId) {
    rememberSharedNeed(sharedId);
    history.replaceState(null, '', window.location.pathname + window.location.hash);
  }

  /* Until we know whether a saved sign-in exists, cover the page. Otherwise someone could open
     Log in while their saved account loads behind it, and land in that account on closing it. */
  /* ?note=12 comes from tapping a phone notification */
  const noteId = Number(new URLSearchParams(window.location.search).get('note')) || null;
  if (noteId) history.replaceState(null, '', window.location.pathname + window.location.hash);
  const bootLoader = document.getElementById('boot-loader');
  if (Backend.mode !== 'demo') bootLoader.hidden = false;
  Backend.init()
    .then(async user => {
      if (user) {
        /* enterApp shows the app straight away, then loads its data, so uncover it now */
        const entering = enterApp(user);
        bootLoader.hidden = true;
        await entering;
        if (noteId) openNotificationById(noteId);
        if (Backend.isPasswordRecovery) openNewPassword(false);
      } else if (sharedId) {
        showSharedPreview(sharedId);
      }
    })
    .catch(err => showToast(err.message, 'error'))
    .finally(() => { bootLoader.hidden = true; });
  Backend.onAccountChange(user => {
    if (!AppState.user) return;
    if (!user) leaveApp('You have been logged out.');
    else if (user.id !== AppState.user.id) switchAccount(user);
  });
  document.getElementById('btn-retry')?.addEventListener('click', loadAppData);
  renderLandingStats();

  /* Init auth forms and modal dialog triggers */
  initLogin();
  initRegister();
  initModals();
  initPasswordReset();
  initProfileEdit();
  initReportForm();
  initInstall();
  initNotifications();
  initSearch();
  initSecondStep();
  initAccountSettings();
  initShareImpact();

  /* Category chip filters (mobile chips + desktop sidebar filters) */
  initChipFilters();

  /* Card vs MoMo payment toggle */
  document.querySelectorAll('.pay-method').forEach(el => {
    el.addEventListener('click', () => {
      const method = el.dataset.method;
      const momoF = document.getElementById('momo-field');
      const cardF = document.getElementById('card-field');
      if (momoF) momoF.style.display = method === 'momo' ? 'block' : 'none';
      if (cardF) cardF.style.display = method === 'card' ? 'block' : 'none';
    });
  });

  /* Back buttons */
  document.querySelectorAll('[data-back]').forEach(btn => {
    btn.addEventListener('click', () => {
      navigate(btn.dataset.back, { onEnter: PAGE_ENTER[btn.dataset.back] });
    });
  });

  /* All nav links — mobile bottom nav + desktop top nav + sidebar buttons */
  document.querySelectorAll('[data-nav]').forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      navigate(link.dataset.nav, { onEnter: PAGE_ENTER[link.dataset.nav] });
    });
  });

  /* Pay page static init */
  initPayPage();
  initReviewTabs();

  /* ---- Desktop nav active state ---- */
  const originalNavigate = window._navigateOrig || navigate;
  function updateDesktopNav(pageId) {
    document.querySelectorAll('.desktop-nav .nav-links a').forEach(a => {
      const current = a.dataset.nav === pageId;
      a.classList.toggle('active', current);
      if (current) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  }
  /* Patch navigate to also update desktop nav */
  const _origNav = navigate;
  window.navigate = function(pageId, opts) {
    _origNav(pageId, opts);
    updateDesktopNav(pageId);
  };

  /* ---- Keyboard shortcuts (desktop) ---- */
  document.addEventListener('keydown', (e) => {
    if (AppState.currentPage !== 'page-discover') return;
    /* Leave browser shortcuts (e.g. Alt+←) and held-down keys alone */
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat) return;
    if (e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    /* Space activates a focused control; arrow keys still work from buttons and links */
    if (e.key === ' ' && e.target.closest('button, a, summary')) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      swipeEngine?.triggerSwipe('left');
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      swipeEngine?.triggerSwipe('right');
    } else if (e.code === 'Space' || e.key === ' ') {
      e.preventDefault();
      swipeEngine?.triggerSwipe('up');
    }
  });

  /* ---- Aside panel: donor & payout details (no duplicate card) ---- */
  window._updateAsidePanel = function(need) {
    if (!need) return;
    window._updateOtherDonations(need);
    const setT = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    setT('aside-payout-to', need.paidOutAt
      ? `Paid out on ${shortDate(need.paidOutAt)}`
      : need.payoutTo || 'Verified institution (paid directly)');
    const expired = isNeedExpired(need.deadline);
    const deadlineLabel = need.deadline
      ? (expired ? `Expired (${need.deadline})` : need.deadline)
      : 'Open until funded';
    setT('aside-deadline', deadlineLabel);

    const avg = need.donors > 0 ? Math.round(need.amount / need.donors) : 0;
    const donorSummary = need.donors > 0
      ? `${need.donors} ${need.donors === 1 ? 'donor' : 'donors'} · avg ${formatGHS(avg)}`
      : 'Be the first donor';
    setT('aside-donor-summary', donorSummary);

    const donorsBox = document.getElementById('aside-recent-donors');
    if (donorsBox) {
      const donors = need.recentDonors || [];
      if (donors.length === 0) {
        donorsBox.innerHTML = '<div class="aside-supporters-empty">No contributions yet for this request.</div>';
      } else {
        donorsBox.innerHTML = `
          <div class="aside-supporters-label">Donations to this request</div>
          ${donors.slice(0, 3).map(d => `
            <div class="aside-supporter-row">
              <span class="aside-supporter-who">${donorAvatar(d.name)}<span>${escapeHtml(d.name)} <small>· ${timeAgo(d.at)}</small></span></span>
              <strong>${formatGHS(d.amount)}</strong>
            </div>
          `).join('')}
        `;
      }
    }
  };

  /* ---- Aside panel: donations to every request except the one on the card ---- */
  window._updateOtherDonations = function(currentNeed) {
    const list = document.getElementById('aside-activity-list');
    const heading = document.getElementById('aside-activity-heading');
    if (!list || !heading) return;
    heading.textContent = currentNeed ? 'Donations to other requests' : 'Recent donations';
    const donations = AppState.needs
      .filter(n => n !== currentNeed)
      .flatMap(n => (n.recentDonors || []).map(d => ({ ...d, title: n.title })))
      .sort((a, b) => b.at - a.at)
      .slice(0, 3);
    list.innerHTML = donations.map(d => `
      <div class="activity-item">
        ${donorAvatar(d.name)}
        <div class="activity-info">
          <div class="act-title">${escapeHtml(d.title)}</div>
          <div class="act-sub">${escapeHtml(d.name)} · ${timeAgo(d.at)}</div>
        </div>
        <span class="activity-amt">${formatGHS(d.amount)}</span>
      </div>
    `).join('') || '<div class="aside-supporters-empty">No donations yet.</div>';
  };

  /* ---- Filter counts sync ---- */
  window._updateFilterCounts = function() {
    const open = AppState.needs.filter(n => isOpenInFeed(n) && matchesSearch(n));
    const countFor = cat => {
      if (cat === 'all') return open.length;
      if (cat === 'saved') return AppState.saved.filter(id => !AppState.contributed.has(id) && matchesSearch(findNeed(id) || {})).length;
      if (cat === 'contributed') return contributedIds().filter(id => matchesSearch(findNeed(id))).length;
      return open.filter(n => n.category === cat).length;
    };
    /* Real totals in the sidebar, from the requests loaded */
    const totals = platformStats(AppState.needs);
    const setT = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    setT('qs-open', totals.open);
    setT('qs-open-meta', `${totals.open} open`);
    setT('qs-raised', formatGHSShort(totals.raised));
    setT('qs-funded', totals.funded);
    document.querySelectorAll('[data-count-for]').forEach(el => {
      el.textContent = countFor(el.dataset.countFor);
    });
    document.querySelectorAll('.discover-mobile-filters .chip').forEach(chip => {
      const cat = chip.dataset.filter;
      const label = { all: 'All', saved: 'Saved', contributed: 'Contributed' }[cat] || `${categoryIcon(cat)} ${cat}`;
      chip.textContent = `${label} (${countFor(cat)})`;
    });
  };
  window._updateFilterCounts();

  /* ---- Sidebar impact counter update ---- */
  window._updateSidebarImpact = function() {
    const { total, helped } = donationStats();
    const sv = document.getElementById('sidebar-total');
    const sc = document.getElementById('sidebar-count');
    const ssum = document.getElementById('sidebar-summary-total');
    if (sv) sv.textContent = formatGHS(total);
    if (ssum) ssum.textContent = formatGHS(total);
    if (sc) sc.textContent = `${helped} ${helped === 1 ? 'life' : 'lives'} helped`;
  };
});
