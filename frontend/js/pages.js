/* =====================================================
   SwipeHelp – Page Controllers
   Each section manages its own page render/logic
   ===================================================== */

/* ============================================================
   MODALS & LANDING PAGE HELPERS
   ============================================================ */
function openModal(modalId) {
  closeModals();
  const m = document.getElementById(modalId);
  if (m) {
    document.body.classList.add('modal-open');
    m.classList.add('open');
    const firstInput = m.querySelector('input:not([type="radio"])');
    if (firstInput) setTimeout(() => firstInput.focus(), 150);
  }
}

function closeModals() {
  document.querySelectorAll('.modal-overlay').forEach(m => m.classList.remove('open'));
  document.body.classList.remove('modal-open');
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
  document.getElementById('close-login')?.addEventListener('click', closeModals);
  document.getElementById('close-register')?.addEventListener('click', closeModals);

  // Overlay backdrop click to close
  document.querySelectorAll('.modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeModals();
    });
  });

  // ESC to close
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModals();
  });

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

  // Mobile hamburger
  document.getElementById('lh-hamburger')?.addEventListener('click', () => {
    openModal('modal-login');
  });

  // App Logo returns to Discover or Landing
  document.querySelector('.desktop-nav .nav-logo')?.addEventListener('click', () => {
    navigate('page-discover', { onEnter: renderDiscover });
  });

  // Avatar click allows logging out
  document.querySelectorAll('.avatar, .nav-avatar').forEach(av => {
    av.setAttribute('title', 'Click to log out');
    av.addEventListener('click', () => {
      if (confirm('Do you want to log out of SwipeHelp?')) {
        AppState.user = null;
        showToast('Logged out');
        navigate('page-landing');
      }
    });
  });
}

/* ============================================================
   AUTH – Login
   ============================================================ */
function initLogin() {
  const form = document.getElementById('login-form');
  if (!form) return;

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const email    = form.email.value.trim();
    const password = form.password.value;
    if (!email || !password) { showToast('Please fill in all fields.', 'error'); return; }

    closeModals();
    /* Simulate login */
    AppState.user = { name: 'Kofi A.', email, role: 'donor', initials: 'KA' };
    showToast('Welcome back! 👋', 'success');
    setTimeout(() => {
      navigate('page-discover', { onEnter: renderDiscover });
    }, 400);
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

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name  = form.fullname.value.trim();
    const email = form.email.value.trim();
    const pw    = form.password.value;
    if (!name || !email || !pw) { showToast('Please fill in all fields.', 'error'); return; }
    if (pw.length < 8) { showToast('Password must be at least 8 characters.', 'error'); return; }

    closeModals();
    const role = form.role.value;
    const ini  = name.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2);
    AppState.user = { name, email, role, initials: ini };
    showToast('Account created! Welcome to SwipeHelp ✉️', 'success');
    setTimeout(() => {
      if (role === 'seeker') {
        navigate('page-post', { onEnter: initPostNeed });
      } else {
        navigate('page-discover', { onEnter: renderDiscover });
      }
    }, 500);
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

function renderDiscover() {
  updateAvatar();
  const container = document.getElementById('swipe-container');
  const noCards   = document.getElementById('no-cards-state');
  if (!container) return;

  /* Clear previous */
  container.innerHTML = '';
  noCards.classList.remove('show');
  document.querySelector('.swipe-actions')?.classList.remove('is-hidden');
  document.querySelector('.desktop-swipe-hint')?.classList.remove('is-hidden');
  document.querySelector('.swipe-hint')?.classList.remove('is-hidden');

  const isSavedView = AppState.activeFilter === 'saved';
  const remaining = isSavedView
    ? AppState.savedNeeds.slice(AppState.savedIdx || 0)
    : AppState.needsQueue.slice(AppState.currentNeedIdx);

  if (remaining.length === 0) {
    showNoCrards(isSavedView);
    return;
  }

  /* Update aside panel with top card */
  if (window._updateAsidePanel) window._updateAsidePanel(remaining[0]);

  container.appendChild(buildNeedCard(remaining[0]));

  /* Init swipe engine once */
  if (!swipeEngine) {
    swipeEngine = new SwipeEngine({
      cardSelector: '.need-card',
      threshold: 70,
      onSwipeRight: (card) => handleSwipeRight(card),
      onSwipeLeft:  (card) => handleSwipeLeft(card),
      onSwipeUp:    (card) => handleSaveForLater(card),
    });
  }

  /* Button actions — identical behavior to swipe and keyboard */
  document.getElementById('btn-pass').onclick = () => {
    swipeEngine.triggerSwipe('left');
  };
  document.getElementById('btn-save').onclick = () => {
    swipeEngine.triggerSwipe('up');
  };
  document.getElementById('btn-contribute').onclick = () => {
    swipeEngine.triggerSwipe('right');
  };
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
    'SwipeHelp — Supporting Document & Verification Summary',
    '====================================================',
    `Request: ${need.title}`,
    `Requester: ${need.name} (${need.location})`,
    `Category: ${need.category}`,
    `Goal: ${formatGHS(need.goal)} | Raised so far: ${formatGHS(need.amount)}`,
    `Direct payout to: ${need.payoutTo || 'Verified institution'}`,
    `Document on file: ${need.proof} (${need.proofType || 'File'})`,
    `Verification status: ${need.verified ? 'Verified' : 'Pending review'}`,
    `Reviewed by: ${need.verifiedBy || 'SwipeHelp Trust Team'}`,
    `Review scope: ${need.verifiedHow || 'Private identity and documentation check'}`,
    '',
    'Privacy note: This public verification summary confirms checks completed without',
    'exposing personal IDs or raw invoices. To request a redacted invoice, submit a',
    'request inside the card — requests are reviewed by the SwipeHelp Trust Team.',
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
  showToast('Downloaded verification summary (.txt)', 'success');
}

function buildNeedCard(need) {
  const bc        = categoryBadgeClass(need.category);
  const proofName = (need.proof || 'Supporting document').replace(/\s+attached$/i, '');
  const hasDoc    = proofName && !/^no document/i.test(proofName);
  const expired   = isNeedExpired(need.deadline);

  const verifBadge = need.verified
    ? '<span class="verif-pill">✔ Identity and need verified</span>'
    : '<span class="verif-pill verif-pill-pending">⏳ Verification pending</span>';

  const expiredBadge = expired
    ? '<span class="verif-pill verif-pill-expired">⏰ Expired</span>'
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
        Download file
      </a>`;
    proofExplainHtml = '<div class="proof-action-note">Downloads the document uploaded with this request.</div>';
  } else if (hasDoc) {
    proofActionsHtml = `
      <button type="button" class="proof-action-btn" data-action="download-summary" data-no-swipe>
        Download summary
      </button>
      <button type="button" class="proof-action-btn proof-action-secondary ${need.accessRequested ? 'requested' : ''}" data-action="request-access" data-no-swipe ${need.accessRequested ? 'disabled' : ''}>
        ${need.accessRequested ? 'Requested from Trust Team ✓' : 'Request invoice'}
      </button>`;
    proofExplainHtml = '<div class="proof-action-note"><strong>Download summary</strong> gives a .txt record of verification checks. <strong>Request invoice</strong> sends a redacted-copy request to the SwipeHelp Trust Team.</div>';
  }

  const deadlineText = need.deadline
    ? (expired ? ` · Expired (${escapeHtml(need.deadline)})` : ` · Needed by ${escapeHtml(need.deadline)}`)
    : '';

  const div = document.createElement('div');
  div.className = 'need-card';
  div.dataset.id = need.id;

  div.innerHTML = `
    <div class="stamp stamp-yes">HELP ♥</div>
    <div class="stamp stamp-no">SKIP</div>
    <div class="stamp stamp-save">SAVED</div>
    <div class="card-header">
      <div class="tag-row">
        <span class="badge ${bc}">${escapeHtml(need.category)}</span>
        ${verifBadge}
        ${expiredBadge}
      </div>
      <div class="verif-explainer ${need.verified ? '' : 'is-pending'}">
        <strong>${verifBy}:</strong> ${verifHow}
      </div>
      <h3>${escapeHtml(need.title)}</h3>
      <p class="meta">${escapeHtml(need.name)} · ${escapeHtml(need.location)}${deadlineText}</p>
      <p class="story">${escapeHtml(need.story)}</p>
    </div>
    <div class="proof-row">
      <div class="proof-top">
        <div class="proof-info">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2-2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
          <div class="proof-text">
            <strong>${escapeHtml(proofName)}</strong>
            <span>${hasDoc ? (need.proofUrl ? 'File ready to download' : `${escapeHtml(need.proofType || 'PDF')} · Preview hidden (personal details redacted for privacy)`) : 'No document uploaded yet'}</span>
          </div>
        </div>
        ${proofActionsHtml ? `<div class="proof-actions">${proofActionsHtml}</div>` : ''}
      </div>
      ${proofExplainHtml}
    </div>
    <div class="amount-row">
      <span class="amount-big">${formatGHS(need.amount)}</span>
      <span class="amount-goal">of ${formatGHS(need.goal)} goal</span>
    </div>
    ${buildProgressBar(need.amount, need.goal)}
    ${buildStatsRow(need.amount, need.goal, need.donors)}
  `;

  div.querySelector('[data-action="download-summary"]')?.addEventListener('click', (e) => {
    e.stopPropagation();
    downloadProofSummary(need);
  });

  const reqBtn = div.querySelector('[data-action="request-access"]');
  reqBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    need.accessRequested = true;
    reqBtn.textContent = 'Requested from Trust Team ✓';
    reqBtn.classList.add('requested');
    reqBtn.disabled = true;
    showToast('Request sent to SwipeHelp Trust Team. They will email a redacted invoice if approved.', 'success');
  });

  return div;
}

function advanceQueueAfterAction() {
  if (AppState.activeFilter === 'saved') {
    AppState.savedIdx = (AppState.savedIdx || 0) + 1;
  } else {
    AppState.nextNeed();
  }
}

function handleSwipeRight(card) {
  const id   = parseInt(card.dataset.id);
  const need = AppState.needsQueue.find(n => n.id === id) || AppState.savedNeeds.find(n => n.id === id);
  advanceQueueAfterAction();
  showToast(`Opening contribution for ${need?.title}`, 'success');
  refreshDiscoverAfterSwipe();
  if (window._updateSidebarImpact) window._updateSidebarImpact();
  openPayPage(need);
}

function handleSwipeLeft(card) {
  const id   = parseInt(card.dataset.id);
  const need = AppState.needsQueue.find(n => n.id === id) || AppState.savedNeeds.find(n => n.id === id);
  advanceQueueAfterAction();
  showToast(`Skipped – ${need?.title}`);
  refreshDiscoverAfterSwipe();
}

function handleSaveForLater(card) {
  const id   = parseInt(card.dataset.id);
  const need = AppState.needsQueue.find(n => n.id === id) || AppState.savedNeeds.find(n => n.id === id);
  if (need && !AppState.savedNeeds.some(n => n.id === need.id)) {
    AppState.savedNeeds.push(need);
  }
  advanceQueueAfterAction();
  if (window._updateFilterCounts) window._updateFilterCounts();
  showToast(`Saved for later – ${need?.title}`, 'success');
  refreshDiscoverAfterSwipe();
}

function refreshDiscoverAfterSwipe() {
  renderDiscover();
}

function showNoCrards(isSavedView = false) {
  const noCards   = document.getElementById('no-cards-state');
  const container = document.getElementById('swipe-container');
  if (container) container.innerHTML = '';
  if (noCards) {
    const h3 = noCards.querySelector('h3');
    const p  = noCards.querySelector('p');
    if (isSavedView) {
      if (h3) h3.textContent = 'No saved requests right now';
      if (p)  p.textContent = 'Press Space or tap Save for later on any request to bookmark it here.';
    } else {
      if (h3) h3.textContent = "You've seen everything!";
      if (p)  p.textContent = 'Come back later, or post your own need.';
    }
    noCards.classList.add('show');
  }
  document.querySelector('.swipe-actions')?.classList.add('is-hidden');
  document.querySelector('.desktop-swipe-hint')?.classList.add('is-hidden');
  document.querySelector('.swipe-hint')?.classList.add('is-hidden');
  const setT = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setT('aside-payout-to', '—');
  setT('aside-deadline', '—');
  setT('aside-donor-summary', isSavedView ? 'No saved request selected' : 'All current needs reviewed');
  const donorsBox = document.getElementById('aside-recent-donors');
  if (donorsBox) donorsBox.innerHTML = '';
}

/* ============================================================
   PAY – Chip In
   ============================================================ */
let selectedAmount  = 50;
let selectedMethod  = 'momo';
let currentPayNeed  = null;

function openPayPage(need) {
  if (!need) {
    need = AppState.needsQueue[AppState.currentNeedIdx - 1]
        || AppState.needsQueue[AppState.currentNeedIdx]
        || AppState.needsQueue[0];
  }
  currentPayNeed = need;
  navigate('page-pay', { onEnter: () => renderPayPage(need) });
}

function renderPayPage(need) {
  if (!need) return;
  const pctVal = pct(need.amount, need.goal);
  const rem    = need.goal - need.amount;

  /* Mini card */
  document.getElementById('pay-mini-title').textContent  = need.title;
  document.getElementById('pay-mini-meta').textContent   = `${need.name} · ${need.location}`;
  document.getElementById('pay-mini-pct').textContent    = `${pctVal}% complete`;
  document.getElementById('pay-mini-donors').textContent = `${need.donors} donors`;
  document.getElementById('pay-mini-rem').textContent    = `${formatGHS(rem)} to go`;
  const bar = document.getElementById('pay-progress-bar');
  if (bar) {
    bar.style.width = pctVal + '%';
    bar.setAttribute('aria-valuenow', pctVal);
    bar.setAttribute('aria-valuetext', `${pctVal}% funded; ${formatGHS(need.amount)} raised of ${formatGHS(need.goal)} goal`);
  }

  /* Reset to default selection */
  selectedAmount = 50;
  updateAmountSelection();
  updateImpactBanner();

  /* Submit */
  document.getElementById('pay-submit-btn').onclick = submitContribution;
}

function updateAmountSelection() {
  document.querySelectorAll('.amount-chip').forEach(chip => {
    const val = parseInt(chip.dataset.amount);
    chip.classList.toggle('selected', val === selectedAmount);
  });
  const btn = document.getElementById('pay-submit-btn');
  if (btn) btn.textContent = `Contribute ${formatGHS(selectedAmount)}`;
}

function updateImpactBanner() {
  if (!currentPayNeed) return;
  const newPct = Math.min(Math.round(((currentPayNeed.amount + selectedAmount) / currentPayNeed.goal) * 100), 100);
  const banner = document.getElementById('impact-banner');
  if (banner) banner.textContent = `With your ${formatGHS(selectedAmount)}, this need reaches ${newPct}%.`;
}

function initPayPage() {
  /* Amount chips */
  document.querySelectorAll('.amount-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      selectedAmount = parseInt(chip.dataset.amount);
      document.getElementById('custom-amount').value = '';
      updateAmountSelection();
      updateImpactBanner();
    });
  });

  /* Custom amount */
  document.getElementById('custom-amount')?.addEventListener('input', (e) => {
    const val = parseInt(e.target.value);
    if (!isNaN(val) && val > 0) {
      selectedAmount = val;
      document.querySelectorAll('.amount-chip').forEach(c => c.classList.remove('selected'));
      updateImpactBanner();
      const btn = document.getElementById('pay-submit-btn');
      if (btn) btn.textContent = `Contribute ${formatGHS(selectedAmount)}`;
    }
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

function submitContribution() {
  const need = currentPayNeed;
  if (!need) return;

  if (selectedMethod === 'momo') {
    const momoNum = document.getElementById('momo-number')?.value.trim();
    if (!momoNum) { showToast('Please enter your mobile money number.', 'error'); return; }
  }

  /* Simulate success */
  AppState.addToActivity({
    type: 'donation',
    title: need.title,
    name:  need.name,
    amount: selectedAmount,
  });

  /* Update mock state */
  need.amount  = Math.min(need.amount + selectedAmount, need.goal);
  need.donors += 1;
  need.recentDonors = [
    { name: AppState.user?.name || 'You', amount: selectedAmount, time: 'Just now' },
    ...(need.recentDonors || []),
  ];

  const asideList = document.getElementById('aside-activity-list');
  if (asideList) {
    const actItem = document.createElement('div');
    actItem.className = 'activity-item';
    actItem.innerHTML = `
      <div class="activity-icon">💚</div>
      <div class="activity-info">
        <div class="act-title">${escapeHtml(need.title)}</div>
        <div class="act-sub">${escapeHtml(AppState.user?.name || 'You')} · Just now</div>
      </div>
      <span class="activity-amt">${formatGHS(selectedAmount)}</span>
    `;
    asideList.prepend(actItem);
  }

  if (window._updateSidebarImpact) window._updateSidebarImpact();

  showToast(`💚 GH₵ ${selectedAmount} contributed! Thank you.`, 'success');
  setTimeout(() => {
    navigate('page-activity', { onEnter: renderActivity });
  }, 500);
}

/* ============================================================
   POST A NEED
   ============================================================ */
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

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const title    = form.need_title.value.trim();
    const category = form.category.value;
    const amount   = parseInt(form.amount.value);
    const story    = form.story.value.trim();

    if (!title || !amount || !story) { showToast('Please fill in all required fields.', 'error'); return; }
    if (amount < 1) { showToast('Amount must be at least GH₵ 1.', 'error'); return; }

    const uploadedFile = fileInput?.files[0] || null;
    const newNeed = {
      id:            Date.now(),
      title,
      name:          AppState.user?.name?.split(' ')[0] + ' ' + (AppState.user?.name?.split(' ')[1]?.[0] || '') + '.',
      location:      'Ghana',
      category,
      story,
      amount:        0,
      goal:          amount,
      donors:        0,
      proof:         uploadedFile ? uploadedFile.name + ' attached' : 'No document attached',
      proofFileName: uploadedFile?.name || null,
      proofUrl:      uploadedFile ? URL.createObjectURL(uploadedFile) : null,
      verified:      false,
      verifiedBy:    'Pending review',
      verifiedHow:   uploadedFile
        ? 'Document uploaded; awaiting SwipeHelp Trust Team verification.'
        : 'No supporting document attached yet.',
      payoutTo:      'Verified institution / recipient escrow',
      recentDonors:  [],
      deadline:      'Open until funded',
    };

    AppState.needsQueue.unshift(newNeed);
    AppState.currentNeedIdx = 0;
    if (window._updateFilterCounts) window._updateFilterCounts();
    form.reset();
    filePreview.classList.remove('show');

    showToast('✅ Your need has been posted!', 'success');
    setTimeout(() => navigate('page-discover', { onEnter: renderDiscover }), 600);
  });
}

/* ============================================================
   ACTIVITY
   ============================================================ */
function renderActivity() {
  updateAvatar();
  const list = document.getElementById('activity-list');
  const stats = document.getElementById('activity-stats');
  if (!list) return;

  const totalDonated = AppState.activityLog
    .filter(e => e.type === 'donation')
    .reduce((s, e) => s + e.amount, 0);
  const totalCount = AppState.activityLog.filter(e => e.type === 'donation').length;

  /* Stats */
  if (stats) {
    stats.innerHTML = `
      <div class="stat-card">
        <div class="stat-label">Total given</div>
        <div class="stat-value">${formatGHS(totalDonated)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Lives helped</div>
        <div class="stat-value">${totalCount}</div>
      </div>
    `;
  }

  if (AppState.activityLog.length === 0) {
    list.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🤲</div>
        <h3>No activity yet</h3>
        <p>Start swiping to discover real needs and make a difference.</p>
      </div>`;
    return;
  }

  list.innerHTML = AppState.activityLog.map(entry => `
    <div class="activity-item">
      <div class="activity-icon">💚</div>
      <div class="activity-info">
        <div class="act-title">${entry.title}</div>
        <div class="act-sub">${entry.name} · ${entry.ts ? entry.ts.toLocaleDateString() : 'Today'}</div>
      </div>
      <span class="activity-amt">${formatGHS(entry.amount)}</span>
    </div>
  `).join('');
}

/* ============================================================
   AVATAR
   ============================================================ */
function updateAvatar() {
  document.querySelectorAll('.avatar').forEach(el => {
    el.textContent = AppState.user?.initials || 'U';
  });
}

/* ============================================================
   CATEGORY FILTER CHIPS
   ============================================================ */
function initChipFilters() {
  document.querySelectorAll('[data-filter]').forEach(chip => {
    chip.addEventListener('click', () => {
      const filter = chip.dataset.filter;
      AppState.activeFilter = filter;
      document.querySelectorAll('[data-filter]').forEach(c => {
        const selected = c.dataset.filter === filter;
        c.classList.toggle('active', selected);
        c.setAttribute('aria-pressed', selected);
      });

      if (filter === 'saved') {
        AppState.savedIdx = 0;
      } else if (filter === 'all') {
        AppState.currentNeedIdx = 0;
      } else {
        /* Reorder: matching category first */
        const matching    = AppState.needsQueue.filter(n => n.category === filter);
        const nonMatching = AppState.needsQueue.filter(n => n.category !== filter);
        AppState.needsQueue    = [...matching, ...nonMatching];
        AppState.currentNeedIdx = 0;
      }
      renderDiscover();
    });
  });
}

/* ============================================================
   BOOT
   ============================================================ */
document.addEventListener('DOMContentLoaded', () => {
  /* Start on Landing Page */
  navigate('page-landing');

  /* Init auth forms and modal dialog triggers */
  initLogin();
  initRegister();
  initModals();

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
      const target = btn.dataset.back;
      navigate(target, { onEnter: target === 'page-discover' ? renderDiscover : undefined });
    });
  });

  /* All nav links — mobile bottom nav + desktop top nav + sidebar buttons */
  document.querySelectorAll('[data-nav]').forEach(link => {
    link.addEventListener('click', () => {
      const target = link.dataset.nav;
      if (target === 'page-discover') navigate(target, { onEnter: renderDiscover });
      else if (target === 'page-post')     navigate(target, { onEnter: initPostNeed });
      else if (target === 'page-activity') navigate(target, { onEnter: renderActivity });
    });
  });

  /* Pay page static init */
  initPayPage();

  /* ---- Desktop nav active state ---- */
  const originalNavigate = window._navigateOrig || navigate;
  function updateDesktopNav(pageId) {
    document.querySelectorAll('.desktop-nav .nav-links a').forEach(a => {
      a.classList.remove('active');
      if (a.dataset.nav === pageId) a.classList.add('active');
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
    if (e.target.closest('button, a, input, textarea, select, [contenteditable="true"]')) return;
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
    const setT = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    setT('aside-payout-to', need.payoutTo || 'Verified institution (paid directly)');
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
          <div class="aside-supporters-label">Recent supporters for this request</div>
          ${donors.slice(0, 3).map(d => `
            <div class="aside-supporter-row">
              <span>${escapeHtml(d.name)} <small>· ${escapeHtml(d.time)}</small></span>
              <strong>${formatGHS(d.amount)}</strong>
            </div>
          `).join('')}
        `;
      }
    }
  };

  /* ---- Filter counts sync ---- */
  window._updateFilterCounts = function() {
    const total = AppState.needsQueue.length;
    const saved = AppState.savedNeeds.length;
    document.querySelectorAll('[data-count-for]').forEach(el => {
      const cat = el.dataset.countFor;
      if (cat === 'all') el.textContent = total;
      else if (cat === 'saved') el.textContent = saved;
      else el.textContent = AppState.needsQueue.filter(n => n.category === cat).length;
    });
    document.querySelectorAll('.discover-mobile-filters .chip').forEach(chip => {
      const cat = chip.dataset.filter;
      let count = 0;
      let label = cat;
      if (cat === 'all') { count = total; label = 'All'; }
      else if (cat === 'saved') { count = saved; label = 'Saved'; }
      else count = AppState.needsQueue.filter(n => n.category === cat).length;
      chip.textContent = `${label} (${count})`;
    });
  };
  window._updateFilterCounts();

  /* ---- Sidebar impact counter update ---- */
  window._updateSidebarImpact = function() {
    const total = AppState.activityLog.filter(e => e.type === 'donation').reduce((s, e) => s + e.amount, 0);
    const count = AppState.activityLog.filter(e => e.type === 'donation').length;
    const sv = document.getElementById('sidebar-total');
    const sc = document.getElementById('sidebar-count');
    const ssum = document.getElementById('sidebar-summary-total');
    if (sv) sv.textContent = formatGHS(total);
    if (ssum) ssum.textContent = formatGHS(total);
    if (sc) sc.textContent = `${count} ${count === 1 ? 'life' : 'lives'} helped`;
  };
});
