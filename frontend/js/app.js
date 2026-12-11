/* =====================================================
   SwipeHelp – App State & Navigation
   ===================================================== */

/* ---- Mock Data (demo mode) ---- */
function minutesAgo(minutes) {
  return Date.now() - minutes * 60000;
}

const MOCK_NEEDS = [
  {
    id: 1,
    title: 'School fees for Term 2',
    name: 'Ama M.',
    location: 'Kumasi',
    category: 'Education',
    story: 'I am a final-year student. I need help covering this term\'s tuition fees so I can sit my upcoming exams.',
    storyMore: 'My family has paid what they can toward the term, but we could not raise the full amount. I cannot register for the exams while a balance remains. Any amount helps, and it goes directly to the school.',
    amount: 1450,
    goal: 2000,
    donors: 23,
    proof: 'Fee invoice attached',
    proofType: 'PDF · 240 KB',
    verified: true,
    checks: { identity: true, document: true, payee: true },
    verifiedBy: 'SwipeHelp Trust Team',
    verifiedHow: 'Requester identity, active enrollment, and official fee obligation were privately confirmed by our review team.',
    payoutTo: 'Verified educational institution (paid directly)',
    recentDonors: [
      { name: 'Kofi A.', amount: 50, at: minutesAgo(0) },
      { name: 'Adjoa M.', amount: 150, at: minutesAgo(18) },
      { name: 'Mensah B.', amount: 100, at: minutesAgo(60) }
    ],
    deadline: 'Dec 15, 2026',
  },
  {
    id: 2,
    title: 'Electricity bill – 3 months overdue',
    name: 'Kwame A.',
    location: 'Accra',
    category: 'Utilities',
    story: 'Lost my job three months ago. My electricity has been disconnected and I have two children at home. Any help is deeply appreciated.',
    storyMore: 'I am looking for work and taking small jobs, but they only cover food. My children do their homework by candlelight. Clearing the overdue bill would let us get reconnected while I get back on my feet.',
    amount: 320,
    goal: 480,
    donors: 7,
    proof: 'Utility bill attached',
    proofType: 'PDF · 185 KB',
    verified: true,
    checks: { identity: true, document: true, payee: true },
    verifiedBy: 'SwipeHelp Trust Team',
    verifiedHow: 'Requester identity and overdue meter balance were privately confirmed against official billing records.',
    payoutTo: 'Verified utility provider (paid directly)',
    recentDonors: [
      { name: 'Kwame T.', amount: 100, at: minutesAgo(5) },
      { name: 'Esi O.', amount: 80, at: minutesAgo(42) }
    ],
    deadline: 'Dec 18, 2026',
  },
  {
    id: 3,
    title: 'Emergency medical treatment',
    name: 'Efua D.',
    location: 'Tamale',
    category: 'Health',
    story: 'My mother needs an urgent surgical procedure. The clinic requires an upfront deposit before treatment can begin, and we cannot cover it alone.',
    storyMore: 'Our family has put together what we can, and relatives have helped too, but the deposit is still out of reach. Your contribution goes directly to the clinic so her treatment can be scheduled.',
    amount: 1200,
    goal: 3500,
    donors: 41,
    proof: 'Medical deposit invoice attached',
    proofType: 'PDF · 310 KB',
    verified: true,
    checks: { identity: true, document: true, payee: true },
    verifiedBy: 'SwipeHelp Trust Team',
    verifiedHow: 'Requester identity and treatment deposit requirement were privately confirmed with the care provider\'s billing office.',
    payoutTo: 'Verified medical facility (paid directly)',
    recentDonors: [
      { name: 'Abena S.', amount: 200, at: minutesAgo(2) },
      { name: 'Nana Y.', amount: 250, at: minutesAgo(27) },
      { name: 'Kojo F.', amount: 100, at: minutesAgo(120) }
    ],
    deadline: 'Dec 20, 2026',
  },
  {
    id: 4,
    title: 'Rent for December',
    name: 'Yaw K.',
    location: 'Tema',
    category: 'Rent',
    story: 'My landlord has given me notice. I am a single father and need GH₵ 900 to avoid eviction this month.',
    storyMore: 'My working hours were cut this year and I fell behind. I have asked the landlord for more time and can manage the rent again from next month. I only need help getting through December so my children can stay in their home.',
    amount: 450,
    goal: 900,
    donors: 15,
    proof: 'Tenancy agreement attached',
    proofType: 'JPG · 420 KB',
    verified: false,
    checks: { identity: true, document: false, payee: false },
    verifiedBy: 'Pending review',
    verifiedHow: 'Identity confirmed. The tenancy agreement and landlord are still being checked.',
    payoutTo: 'Verified landlord escrow (upon approval)',
    recentDonors: [
      { name: 'Selorm K.', amount: 50, at: minutesAgo(34) },
      { name: 'Ama B.', amount: 100, at: minutesAgo(180) }
    ],
    deadline: 'Dec 22, 2026',
  },
  {
    id: 5,
    title: 'Laptop for final year project',
    name: 'Abena S.',
    location: 'Cape Coast',
    category: 'Education',
    story: 'My laptop broke down two months before my final year thesis submission. I am a computer science student and cannot complete my coursework without one.',
    storyMore: 'The repair shop told me the laptop cannot be fixed. I have been sharing a friend\'s computer, but it is not enough to write and test my project. The laptop would be bought directly from the vendor.',
    amount: 800,
    goal: 1800,
    donors: 29,
    proof: 'Equipment quote attached',
    proofType: 'PDF · 195 KB',
    verified: true,
    checks: { identity: true, document: true, payee: true },
    verifiedBy: 'SwipeHelp Trust Team',
    verifiedHow: 'Requester identity, student status, and vendor cost estimate were privately confirmed by our review team.',
    payoutTo: 'Approved equipment vendor (paid directly)',
    recentDonors: [
      { name: 'Daniel K.', amount: 120, at: minutesAgo(15) },
      { name: 'Akosua P.', amount: 80, at: minutesAgo(60) }
    ],
    deadline: 'Dec 28, 2026',
  },
];

/* ---- App State ---- */
const AppState = {
  currentPage:   'page-login',
  user:          null,          // { name, email, role }
  needs:         Backend.mode === 'demo' ? structuredClone(MOCK_NEEDS) : [],
  loading:       false,
  loadError:     '',
  activeFilter:  'all',
  skipped:       new Set(),     // ids passed over in the feed
  saved:         [],            // ids, in the order they were saved
  viewPassed:    new Set(),     // ids passed over during this visit to the Saved or Contributed view
  contributed:   new Set(),     // ids the user has paid towards
  lastAction:    null,          // the last skip/save, so it can be undone
  activityLog:   [],
  myRequests:    [],            // the user's own requests from the database, rejected ones included
  payouts:       new Map(),     // proof of payment for your requests and the ones you gave to, by request id
  updates:       new Map(),     // thank-you notes on your requests and the ones you gave to: request id -> newest first
  reported:      new Set(),     // ids of requests you have reported
  notifications: [],            // newest first
  search:        { text: '', location: '', endingSoon: false, almostFunded: false },  // Discover search and filters
  review:        null,          // Trust Team: every request, rejected ones included (null until loaded)
  reviewFilter:  'pending',
  reviewDrafts:  new Map(),     // Trust Team: unsaved notes, by request id
  sharedNeedId:  null,          // a request opened from a shared link, shown first in the feed

  /* Back to a signed-out state */
  reset() {
    Object.assign(this, {
      user: null,
      needs: Backend.mode === 'demo' ? structuredClone(MOCK_NEEDS) : [],
      loading: false,
      loadError: '',
      activeFilter: 'all',
      skipped: new Set(),
      saved: [],
      viewPassed: new Set(),
      contributed: new Set(),
      lastAction: null,
      activityLog: [],
      myRequests: [],
      payouts: new Map(),
      updates: new Map(),
      reported: new Set(),
      notifications: [],
      search: { text: '', location: '', endingSoon: false, almostFunded: false },
      review: null,
      reviewFilter: 'pending',
      reviewDrafts: new Map(),
      sharedNeedId: null,
    });
  },

  addToActivity(entry) {
    this.activityLog.unshift({ ...entry, ts: new Date() });
  },
};

/* ---- Navigation ---- */
/* Trust Team accounts are reviewer accounts: the giving and posting pages send them to the review queue */
const DONOR_PAGES = new Set(['page-discover', 'page-post', 'page-activity', 'page-pay']);

function navigate(pageId, options = {}) {
  if (AppState.user?.isTrustTeam && DONOR_PAGES.has(pageId)) {
    pageId = 'page-review';
    options = { onEnter: renderReview };
  }
  if (pageId === 'page-landing') {
    document.body.classList.remove('state-app');
    document.body.classList.add('state-landing');
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    AppState.currentPage = 'page-landing';
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (options.onEnter) options.onEnter();
    return;
  }

  // Entering an application page
  document.body.classList.remove('state-landing');
  document.body.classList.add('state-app');
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  const page = document.getElementById(pageId);
  if (page) {
    page.classList.add('active');
    AppState.currentPage = pageId;
    window.scrollTo({ top: 0, behavior: 'smooth' });
    page.scrollTop = 0;
    if (options.onEnter) options.onEnter();
  }
}

/* ---- Toast ---- */
function showToast(msg, type = 'default') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  const icon = type === 'success' ? '✓' : type === 'error' ? '✕' : 'ℹ';
  toast.textContent = `${icon}  ${msg}`;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3000);
}

/* ---- Helpers ---- */
/* 'Just now', '18 min ago', '2 hrs ago', '3 days ago' */
function timeAgo(timestamp) {
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? 'hr' : 'hrs'} ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? 'day' : 'days'} ago`;
}

function formatGHS(n) {
  const opts = Number.isInteger(n) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  return 'GH₵ ' + n.toLocaleString('en-GH', opts);
}

function pct(raised, goal) {
  return Math.min(Math.round((raised / goal) * 100), 100);
}

const CATEGORY_ICONS = { Education: '🎓', Health: '🏥', Rent: '🏠', Utilities: '💡', Food: '🍲' };
function categoryIcon(cat) {
  return CATEGORY_ICONS[cat] || '📌';
}

/* Whole days from today to a deadline like 'Dec 15, 2026'; null when there is no date */
function daysLeft(deadline) {
  if (!deadline || /open/i.test(deadline)) return null;
  const end = new Date(deadline);
  if (isNaN(end.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  end.setHours(0, 0, 0, 0);
  return Math.round((end - today) / 86400000);
}

/* Real totals for the landing page and sidebar, from the requests people can see */
function platformStats(needs) {
  const funded = needs.filter(n => n.amount >= n.goal);
  return {
    posted:   needs.length,
    raised:   Math.round(needs.reduce((sum, n) => sum + n.amount, 0) * 100) / 100,
    funded:   funded.length,
    open:     needs.filter(n => n.amount < n.goal && (daysLeft(n.deadline) ?? 0) >= 0).length,
    verified: needs.length ? Math.round(needs.filter(n => n.verified).length / needs.length * 100) : 0,
  };
}

/* 'GH₵ 1.2K', 'GH₵ 3.4M' for big totals; exact below 10,000 */
function formatGHSShort(n) {
  if (n >= 1e6) return `GH₵ ${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1e4) return `GH₵ ${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
  return formatGHS(Math.round(n));
}

function categoryBadgeClass(cat) {
  const map = { Education: 'edu', Health: 'health', Rent: 'rent', Food: 'food' };
  return 'badge-' + (map[cat] || 'other');
}

/* A coloured circle with a donor's initials; the same name always gets the same colour */
const DONOR_COLOURS = ['#157a52', '#d97706', '#be185d', '#5b21b6', '#0369a1', '#b45309', '#0f766e'];
function donorAvatar(name) {
  const clean = String(name || '?').trim();
  const initials = clean.split(/\s+/).map(w => w[0]).join('').replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2).toUpperCase() || '?';
  let hash = 0;
  for (const ch of clean) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
  return `<span class="donor-avatar" style="--av:${DONOR_COLOURS[hash % DONOR_COLOURS.length]}" aria-hidden="true">${initials}</span>`;
}

function buildProgressBar(raised, goal) {
  const p = pct(raised, goal);
  const valueText = `${p}% funded; ${formatGHS(raised)} raised of ${formatGHS(goal)} goal`;
  return `<div class="progress-wrap"><div class="progress-bar" role="progressbar" aria-label="Fundraising progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p}" aria-valuetext="${valueText}" style="width:${p}%"></div></div>`;
}

