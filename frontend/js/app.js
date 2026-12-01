/* =====================================================
   SwipeHelp – App State & Navigation
   ===================================================== */

/* ---- Mock Data ---- */
const MOCK_NEEDS = [
  {
    id: 1,
    title: 'School fees for Term 2',
    name: 'Ama M.',
    location: 'Kumasi',
    category: 'Education',
    story: 'I am a final-year student. I need help covering this term\'s tuition fees so I can sit my upcoming exams.',
    amount: 1450,
    goal: 2000,
    donors: 23,
    proof: 'Fee invoice attached',
    proofType: 'PDF · 240 KB',
    verified: true,
    verifiedBy: 'SwipeHelp Trust Team',
    verifiedHow: 'Requester identity, active enrollment, and official fee obligation were privately confirmed by our review team.',
    payoutTo: 'Verified educational institution (paid directly)',
    recentDonors: [
      { name: 'Kofi A.', amount: 50, time: 'Just now' },
      { name: 'Adjoa M.', amount: 150, time: '18 min ago' },
      { name: 'Mensah B.', amount: 100, time: '1 hr ago' }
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
    amount: 320,
    goal: 480,
    donors: 7,
    proof: 'Utility bill attached',
    proofType: 'PDF · 185 KB',
    verified: true,
    verifiedBy: 'SwipeHelp Trust Team',
    verifiedHow: 'Requester identity and overdue meter balance were privately confirmed against official billing records.',
    payoutTo: 'Verified utility provider (paid directly)',
    recentDonors: [
      { name: 'Kwame T.', amount: 100, time: '5 min ago' },
      { name: 'Esi O.', amount: 80, time: '42 min ago' }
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
    amount: 1200,
    goal: 3500,
    donors: 41,
    proof: 'Medical deposit invoice attached',
    proofType: 'PDF · 310 KB',
    verified: true,
    verifiedBy: 'SwipeHelp Trust Team',
    verifiedHow: 'Requester identity and treatment deposit requirement were privately confirmed with the care provider\'s billing office.',
    payoutTo: 'Verified medical facility (paid directly)',
    recentDonors: [
      { name: 'Abena S.', amount: 200, time: '2 min ago' },
      { name: 'Nana Y.', amount: 250, time: '27 min ago' },
      { name: 'Kojo F.', amount: 100, time: '2 hrs ago' }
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
    amount: 450,
    goal: 900,
    donors: 15,
    proof: 'Tenancy agreement attached',
    proofType: 'JPG · 420 KB',
    verified: false,
    verifiedBy: 'Pending review',
    verifiedHow: 'Tenancy documentation has been submitted and is currently undergoing private identity and landlord confirmation.',
    payoutTo: 'Verified landlord escrow (upon approval)',
    recentDonors: [
      { name: 'Selorm K.', amount: 50, time: '34 min ago' },
      { name: 'Ama B.', amount: 100, time: '3 hrs ago' }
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
    amount: 800,
    goal: 1800,
    donors: 29,
    proof: 'Equipment quote attached',
    proofType: 'PDF · 195 KB',
    verified: true,
    verifiedBy: 'SwipeHelp Trust Team',
    verifiedHow: 'Requester identity, student status, and vendor cost estimate were privately confirmed by our review team.',
    payoutTo: 'Approved equipment vendor (paid directly)',
    recentDonors: [
      { name: 'Daniel K.', amount: 120, time: '15 min ago' },
      { name: 'Akosua P.', amount: 80, time: '1 hr ago' }
    ],
    deadline: 'Dec 28, 2026',
  },
];

/* ---- App State ---- */
const AppState = {
  currentPage:   'page-login',
  user:          null,          // { name, email, role }
  needsQueue:    [...MOCK_NEEDS],
  currentNeedIdx: 0,
  savedNeeds:    [],
  activityLog:   [],
  contributionAmounts: [20, 50, 100, 200],

  get currentNeed() {
    return this.needsQueue[this.currentNeedIdx] || null;
  },

  nextNeed() {
    this.currentNeedIdx++;
  },

  addToActivity(entry) {
    this.activityLog.unshift({ ...entry, ts: new Date() });
  },
};

/* ---- Navigation ---- */
function navigate(pageId, options = {}) {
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
function formatGHS(n) {
  return 'GH₵ ' + n.toLocaleString('en-GH');
}

function pct(raised, goal) {
  return Math.min(Math.round((raised / goal) * 100), 100);
}

function categoryBadgeClass(cat) {
  const map = { Education: 'edu', Health: 'health', Rent: 'rent', Food: 'food' };
  return 'badge-' + (map[cat] || 'other');
}

function buildProgressBar(raised, goal) {
  const p = pct(raised, goal);
  const valueText = `${p}% funded; ${formatGHS(raised)} raised of ${formatGHS(goal)} goal`;
  return `<div class="progress-wrap"><div class="progress-bar" role="progressbar" aria-label="Fundraising progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p}" aria-valuetext="${valueText}" style="width:${p}%"></div></div>`;
}

function buildStatsRow(raised, goal, donors) {
  const p   = pct(raised, goal);
  const rem = goal - raised;
  return `
    <div class="stats-row">
      <span><strong>${p}% complete</strong></span>
      <span class="stats-donors">${donors} donors</span>
      <span class="stats-remaining">${formatGHS(Math.max(rem, 0))} remaining</span>
    </div>`;
}

