/* A stand-in for supabase-js, injected into the page by ui.test.mjs to test Supabase mode
   without a real project. It keeps tables in memory, records every call in window.__calls,
   and fails on demand: window.__fail = { 'insert skipped_needs': { message, code } }. */
(() => {
  const now = Date.now();
  const user = { id: 'user-1', email: 'kofi@example.com', user_metadata: { full_name: 'Kofi Asante', role: 'donor' } };
  const needRow = (id, title, category, goal, raised, extra = {}) => ({
    id, owner_id: null, requester_name: 'Ama M.', title, category, story: `Story for ${title}`, story_more: null,
    location: 'Kumasi', goal: String(goal), amount_raised: String(raised), donor_count: 3, deadline: '2099-01-31',
    payout_to: 'Verified school (paid directly)', proof_path: null, proof_name: 'Fee invoice', proof_type: 'PDF · 240 KB',
    verification_status: 'verified', verified_by: 'SwipeHelp Trust Team', verification_note: 'Checked.',
    identity_checked: true, document_checked: true, payee_checked: true,
    created_at: new Date(now - id * 1000).toISOString(), ...extra,
  });

  const db = {
    /* window.__trustTeam = true signs in a Trust Team member, who also sees a pending and a rejected request */
    profiles: [{ id: user.id, full_name: 'Kofi Asante', role: 'donor', is_trust_team: !!window.__trustTeam },
      { id: 'poster-1', full_name: 'Yaw Kwarteng', role: 'seeker', is_trust_team: false },
      { id: 'reporter-1', full_name: 'Esi Owusu', role: 'donor', is_trust_team: false },
      { id: 'reporter-2', full_name: 'Kwame Boateng', role: 'donor', is_trust_team: false }],
    needs: [
      needRow(1, 'Remote school fees', 'Education', 2000, 1450),
      needRow(2, 'Remote electricity bill', 'Utilities', 480, 320),
      needRow(3, 'Remote rent', 'Rent', 900, 450),
      ...(window.__trustTeam ? [
        needRow(4, 'Remote pending rent', 'Rent', 900, 0, { owner_id: 'poster-1', requester_name: 'Yaw K.', donor_count: 0,
          proof_path: 'poster-1/lease.pdf', proof_name: 'lease.pdf', verification_status: 'pending', verified_by: null,
          verification_note: null, identity_checked: false, document_checked: false, payee_checked: false }),
        needRow(5, 'Remote rejected bill', 'Utilities', 300, 0, { owner_id: 'poster-1', requester_name: 'Yaw K.', donor_count: 0,
          proof_name: null, verification_status: 'rejected', verification_note: 'Duplicate request.',
          identity_checked: false, document_checked: false, payee_checked: false }),
        /* Fully funded and verified by someone else: ready for any reviewer to pay out */
        needRow(6, 'Remote funded laptop', 'Education', 500, 500, { owner_id: 'poster-1', requester_name: 'Yaw K.' }),
      ] : []),
    ],
    contributions: [{ need_id: 2, donor_id: 'someone', donor_name: 'Esi O.', amount: '80', created_at: new Date(now - 5 * 60000).toISOString() }],
    saved_needs: [{ need_id: 3, created_at: new Date(now).toISOString() }],
    skipped_needs: [],
    copy_requests: [],
    /* The trust-team user rejected request 5 earlier */
    need_details: window.__trustTeam ? [{ need_id: 4, owner_id: 'poster-1', id_type: 'ghana_card', id_number: 'GHA-725-0', id_photo_path: 'poster-1/id-card.jpg',
      payee_type: 'landlord', payee_name: 'Mr Owusu', payee_phone: '0241234567', payee_reference: 'Room 4' },
    { need_id: 6, owner_id: 'poster-1', id_type: 'passport', id_number: 'P7654321', id_photo_path: 'poster-1/id-pass.jpg',
      payee_type: 'vendor', payee_name: 'Compu Ghana Ltd', payee_phone: '0302123456', payee_reference: null }] : [],
    payouts: [],
    need_resubmissions: [],
    need_reviews: window.__trustTeam ? [{ need_id: 5, reviewer_id: user.id, status: 'rejected' }] : [],
    /* The Trust Team sees two open reports on request 2. Others see only their own reports. */
    need_reports: window.__trustTeam ? [
      { id: 1, need_id: 2, reporter_id: 'reporter-1', reason: 'scam', details: 'Same photo as another request', status: 'open', created_at: new Date(now - 3600000).toISOString() },
      { id: 2, need_id: 2, reporter_id: 'reporter-2', reason: 'duplicate', details: null, status: 'open', created_at: new Date(now - 60000).toISOString() },
    ] : [],
    need_updates: [],
    notifications: [],
  };
  const calls = [];
  window.__db = db;
  window.__calls = calls;
  window.__fail = {};
  window.__session = window.__startSignedIn === false ? null : { user };
  const listeners = [];
  /* Another window signing in or out: window.__emitAuth('SIGNED_IN', { user: {...} }) */
  window.__emitAuth = (event, session) => { window.__session = session; listeners.forEach(fn => fn(event, session)); };

  /* A notification written for this user: window.__emitNote({ id, kind, title, body, need_id }) */
  window.__emitNote = row => {
    const full = { user_id: window.__session?.user.id, created_at: new Date().toISOString(), read_at: null, body: null, need_id: null, ...row };
    db.notifications.unshift(full);
    channels.filter(c => c.active && c.table === 'notifications' && c.filter === `user_id=eq.${full.user_id}`)
      .forEach(c => c.callback({ eventType: 'INSERT', new: { ...full }, old: {} }));
  };

  /* Realtime: window.__emitChange('UPDATE', { ...row }) saves the row and tells subscribed pages,
     as if it changed on another device */
  const channels = [];
  window.__emitChange = (eventType, row) => {
    const i = db.needs.findIndex(n => n.id === row.id);
    if (eventType === 'DELETE') db.needs.splice(i, 1);
    else if (i >= 0) db.needs[i] = row;
    else db.needs.push(row);
    channels.filter(c => c.active && c.table === 'needs').forEach(c => c.callback({
      eventType, new: eventType === 'DELETE' ? {} : { ...row }, old: { id: row.id } }));
  };

  const result = (data, error = null) => Promise.resolve({ data: error ? null : data, error });
  const failure = key => {
    const f = window.__fail[key];
    if (!f) return null;
    delete window.__fail[key];
    return { message: f.message || 'boom', code: f.code || 'XX000' };
  };

  function query(table) {
    const state = { table, op: 'select', filters: [], payload: null, single: false, maybe: false, cols: '' };
    const run = () => {
      const key = `${state.op} ${table}`;
      calls.push({ key, payload: state.payload, filters: state.filters });
      const err = failure(key);
      if (err) return result(null, err);
      let rows = db[table] || [];
      const match = r => state.filters.every(([op, col, val]) =>
        op === 'eq' ? r[col] === val : op === 'neq' ? r[col] !== val : val.includes(r[col]));
      if (state.op === 'insert') {
        const row = { ...state.payload, created_at: new Date().toISOString() };
        if (table === 'needs') {
          Object.assign(row, needRow(100 + db.needs.length, row.title, row.category, row.goal, 0, row),
            { owner_id: window.__session.user.id, requester_name: 'Kofi A.', verification_status: 'pending', verification_note: null });
        }
        if (['saved_needs', 'skipped_needs', 'copy_requests'].includes(table)
          && rows.some(r => r.need_id === row.need_id)) {
          return result(null, { message: 'duplicate key value', code: '23505' });
        }
        rows.push(row);
        return result(state.single ? row : [row]);
      }
      if (state.op === 'update') {
        const changed = rows.filter(match);
        changed.forEach(r => Object.assign(r, state.payload));
        return result(state.single ? changed[0] || null : changed);
      }
      if (state.op === 'delete') {
        db[table] = rows.filter(r => !match(r));
        return result(null);
      }
      let out = rows.filter(match).map(r => ({ ...r }));
      if (table === 'contributions' && state.cols.includes('need:needs')) {
        out = out.filter(c => c.donor_id === window.__session?.user.id)
          .map(c => ({ ...c, need: db.needs.find(n => n.id === c.need_id) }));
      }
      if (table === 'needs' && state.cols.includes('owner:profiles')) {
        /* Like the real database: needs and profiles are linked three ways, so the embed must name one */
        if (!state.cols.includes('owner:profiles!needs_owner_id_fkey(')) {
          return result(null, { code: 'PGRST201', message: "Could not embed because more than one relationship was found for 'needs' and 'profiles'" });
        }
        out = out.map(n => ({ ...n, owner: db.profiles.find(p => p.id === n.owner_id) || null }));
      }
      if (table === 'needs' && state.cols.includes('details:need_details(')) {
        out = out.map(n => ({ ...n, details: db.need_details.find(d => d.need_id === n.id) || null }));
      }
      if (table === 'needs' && state.cols.includes('payout:payouts(')) {
        out = out.map(n => ({ ...n, payout: db.payouts.find(p => p.need_id === n.id) || null }));
      }
      if (table === 'needs' && state.cols.includes('resubmissions:need_resubmissions(')) {
        out = out.map(n => ({ ...n, resubmissions: db.need_resubmissions.filter(r => r.need_id === n.id) }));
      }
      if (table === 'needs' && state.cols.includes('reports:need_reports(')) {
        /* need_reports links to profiles twice, so the reporter embed must name its key */
        if (!state.cols.includes('reporter:profiles!need_reports_reporter_id_fkey(')) {
          return result(null, { code: 'PGRST201', message: "Could not embed because more than one relationship was found for 'need_reports' and 'profiles'" });
        }
        out = out.map(n => ({ ...n, reports: db.need_reports.filter(r => r.need_id === n.id)
          .map(r => ({ ...r, reporter: db.profiles.find(p => p.id === r.reporter_id) || null })) }));
      }
      if (table === 'needs' && state.cols.includes('review:need_reviews(')) {
        out = out.map(n => ({ ...n, review: db.need_reviews.find(r => r.need_id === n.id) || null }));
      }
      if (state.single || state.maybe) return result(out[0] || null);
      return result(out);
    };
    const builder = {
      select(cols = '*') { state.cols = cols; if (state.op === 'insert') state.single = false; return builder; },
      insert(payload) { state.op = 'insert'; state.payload = payload; return builder; },
      delete() { state.op = 'delete'; return builder; },
      update(payload) { state.op = 'update'; state.payload = payload; return builder; },
      eq(col, val) { state.filters.push(['eq', col, val]); return builder; },
      neq(col, val) { state.filters.push(['neq', col, val]); return builder; },
      in(col, vals) { state.filters.push(['in', col, vals]); return builder; },
      order() { return builder; },
      limit() { return builder; },
      single() { state.single = true; return builder; },
      maybeSingle() { state.maybe = true; return builder; },
      then(resolve, reject) { return run().then(resolve, reject); },
    };
    return builder;
  }

  const client = {
    from: query,
    channel(name) {
      const channel = {
        name, active: false, callback: null,
        on(type, filter, callback) { channel.callback = callback; channel.table = filter.table; channel.filter = filter.filter; return channel; },
        subscribe() { channel.active = true; calls.push({ key: 'channel subscribe', payload: name }); return channel; },
      };
      channels.push(channel);
      return channel;
    },
    async removeChannel(channel) { channel.active = false; calls.push({ key: 'channel remove', payload: channel.name }); return 'ok'; },
    async rpc(name, args) {
      calls.push({ key: `rpc ${name}`, payload: args });
      const err = failure(`rpc ${name}`);
      if (err) return { data: null, error: err };
      if (name === 'recent_donations') {
        return { data: db.contributions.map(c => ({ need_id: c.need_id, donor_name: c.donor_name, amount: c.amount, created_at: c.created_at })), error: null };
      }
      if (name === 'contribute') {
        const need = db.needs.find(n => n.id === args.p_need_id);
        const left = Number(need.goal) - Number(need.amount_raised);
        if (args.p_amount > left) return { data: null, error: { code: 'P0001', message: `This request only needs GH₵ ${left} more.` } };
        need.amount_raised = String(Number(need.amount_raised) + args.p_amount);
        need.donor_count += 1;
        db.contributions.push({ need_id: need.id, donor_id: window.__session.user.id, donor_name: args.p_anonymous ? 'Anonymous' : 'Kofi A.',
          amount: String(args.p_amount), created_at: new Date().toISOString() });
        return { data: {}, error: null };
      }
      /* A new request and its private ID and payee details, saved together */
      if (name === 'post_need') {
        const id = 100 + db.needs.length;
        db.needs.push(needRow(id, args.p_title, args.p_category, args.p_goal, 0, {
          owner_id: window.__session.user.id, requester_name: 'Kofi A.', story: args.p_story, donor_count: 0,
          proof_path: args.p_proof_path, proof_name: args.p_proof_name, proof_type: args.p_proof_type,
          verification_status: 'pending', verified_by: null, verification_note: null,
          identity_checked: false, document_checked: false, payee_checked: false, created_at: new Date().toISOString(),
          deadline: args.p_deadline ?? null,
        }));
        db.need_details.push({ need_id: id, owner_id: window.__session.user.id, id_type: args.p_id_type, id_number: args.p_id_number,
          id_photo_path: args.p_id_photo_path, payee_type: args.p_payee_type, payee_name: args.p_payee_name,
          payee_phone: args.p_payee_phone, payee_reference: args.p_payee_reference });
        return { data: id, error: null };
      }
      const fail = message => ({ data: null, error: { code: 'P0001', message } });
      if (name === 'record_payout') {
        if (!db.profiles[0].is_trust_team) return fail('Only the Trust Team can record payouts.');
        const need = db.needs.find(n => n.id === args.p_need_id);
        if (need.paid_out_at) return fail('This request has already been paid out.');
        const row = { need_id: need.id, reviewer_id: window.__session.user.id, amount: need.amount_raised, paid_to: args.p_paid_to,
          reference: args.p_reference, receipt_path: args.p_receipt_path, receipt_name: args.p_receipt_name, paid_at: new Date().toISOString() };
        db.payouts.push(row);
        need.paid_out_at = row.paid_at;
        return { data: row, error: null };
      }
      if (name === 'resubmit_need') {
        const need = db.needs.find(n => n.id === args.p_need_id);
        if (!need || need.owner_id !== window.__session.user.id) return fail("That request isn't yours.");
        if (need.verification_status !== 'rejected') return fail("Only a request that wasn't approved can be resubmitted.");
        db.need_resubmissions.push({ need_id: need.id, rejection_reason: need.verification_note, reply: args.p_reply, created_at: new Date().toISOString() });
        Object.assign(need, { story: args.p_story, goal: String(args.p_goal), verification_status: 'pending', verified_by: null, verification_note: null,
          identity_checked: false, document_checked: false, payee_checked: false,
          ...(args.p_proof_path ? { proof_path: args.p_proof_path, proof_name: args.p_proof_name, proof_type: args.p_proof_type } : {}) });
        const old = db.need_details.find(d => d.need_id === need.id);
        db.need_details = db.need_details.filter(d => d.need_id !== need.id);
        db.need_details.push({ need_id: need.id, owner_id: need.owner_id, id_type: args.p_id_type, id_number: args.p_id_number,
          id_photo_path: args.p_id_photo_path || old?.id_photo_path, payee_type: args.p_payee_type, payee_name: args.p_payee_name,
          payee_phone: args.p_payee_phone, payee_reference: args.p_payee_reference });
        return { data: null, error: null };
      }
      if (name === 'trust_overview') {
        return { data: window.__overview || { pending: 1, toPayOut: 1, openReports: 2, paused: 0, open: 3, endingSoon: 1,
          raised: '2300.50', raised30: '800', paidOut: '500', paidCount: 1, gifts: 14, donors: 9, reviewHours: 5.5, payoutHours: 30 }, error: null };
      }
      if (name === 'account_deletion_blocker') return { data: window.__deleteBlocker || null, error: null };
      if (name === 'delete_my_account') {
        window.__session = null;
        return { data: null, error: null };
      }
      if (name === 'save_push_subscription' || name === 'remove_push_subscription') return { data: null, error: null };
      if (name === 'mark_notifications_read') {
        db.notifications.forEach(n => { n.read_at ||= new Date().toISOString(); });
        return { data: null, error: null };
      }
      if (name === 'report_need') {
        const me = window.__session.user.id;
        const need = db.needs.find(n => n.id === args.p_need_id);
        if (!need || need.verification_status === 'rejected') return fail('This request is no longer available.');
        if (need.owner_id === me) return fail("You can't report your own request.");
        if (db.need_reports.some(r => r.need_id === need.id && r.reporter_id === me)) {
          return fail('You have already reported this request. The Trust Team will look into it.');
        }
        db.need_reports.push({ id: db.need_reports.length + 100, need_id: need.id, reporter_id: me, reason: args.p_reason,
          details: args.p_details, status: 'open', created_at: new Date().toISOString() });
        /* window.__otherReports: open reports from other people the page can't see */
        const open = db.need_reports.filter(r => r.need_id === need.id && r.status === 'open').length + (window.__otherReports || 0);
        if (open >= 3 && !need.held_at && !need.paid_out_at) {
          need.held_at = new Date().toISOString();
          return { data: true, error: null };
        }
        return { data: false, error: null };
      }
      if (name === 'resolve_reports') {
        if (!db.profiles[0].is_trust_team) return fail('Only the Trust Team can act on reports.');
        const need = db.needs.find(n => n.id === args.p_need_id);
        const open = db.need_reports.filter(r => r.need_id === need.id && r.status === 'open');
        if (!open.length) return fail('There are no open reports on this request.');
        open.forEach(r => { r.status = args.p_outcome; });
        need.held_at = null;
        if (args.p_outcome === 'upheld') {
          Object.assign(need, { verification_status: 'rejected', verification_note: args.p_note, verified_by: 'SwipeHelp Trust Team' });
        }
        return { data: null, error: null };
      }
      if (name === 'post_need_update') {
        const need = db.needs.find(n => n.id === args.p_need_id);
        if (!need || need.owner_id !== window.__session.user.id) return fail("That request isn't yours.");
        if (!need.paid_out_at) return fail('You can post a thank-you once your request has been paid out.');
        const row = { id: db.need_updates.length + 1, need_id: need.id, author_id: need.owner_id, message: args.p_message,
          photo_path: args.p_photo_path, photo_name: args.p_photo_name, created_at: new Date().toISOString() };
        db.need_updates.unshift(row);
        return { data: row, error: null };
      }
      /* The Trust Team rules from the migrations */
      if (name === 'set_need_checks' || name === 'set_need_verification') {
        if (!db.profiles[0].is_trust_team) return fail('Only the Trust Team can verify needs.');
        const need = db.needs.find(n => n.id === args.p_need_id);
        if (!need) return fail('That need does not exist.');
        const me = window.__session.user.id;
        const decided = db.need_reviews.find(r => r.need_id === need.id);
        if (decided && decided.reviewer_id !== me) return fail('Another reviewer decided this request, so only they can change it.');
        const undecide = () => { db.need_reviews = db.need_reviews.filter(r => r.need_id !== need.id); };
        const all = () => need.identity_checked && need.document_checked && need.payee_checked;
        if (name === 'set_need_checks') {
          if (args.p_document && !need.proof_name) return fail('This request has no document to check.');
          for (const k of ['identity', 'document', 'payee']) if (args[`p_${k}`] != null) need[`${k}_checked`] = args[`p_${k}`];
          if (need.verification_status === 'verified' && !all()) {
            Object.assign(need, { verification_status: 'pending', verified_by: null });
            undecide();
          }
          return { data: need.verification_status, error: null };
        }
        if (args.p_status === 'verified' && !all()) return fail('Tick all three checks before verifying.');
        Object.assign(need, { verification_status: args.p_status, verification_note: args.p_note,
          verified_by: args.p_status === 'pending' ? null : 'SwipeHelp Trust Team' });
        undecide();
        if (args.p_status !== 'pending') db.need_reviews.push({ need_id: need.id, reviewer_id: me, status: args.p_status });
        return { data: null, error: null };
      }
      return { data: null, error: { message: 'unknown rpc' } };
    },
    auth: {
      async getSession() {
        calls.push({ key: 'auth getSession' });
        /* A slow network: window.__sessionDelay holds back the saved session */
        if (window.__sessionDelay) await new Promise(r => setTimeout(r, window.__sessionDelay));
        return { data: { session: window.__session }, error: null };
      },
      async signInWithPassword({ email, password }) {
        calls.push({ key: 'auth signIn', payload: { email } });
        if (password !== 'correct-horse') return { data: {}, error: { message: 'Invalid login credentials' } };
        window.__session = { user };
        return { data: { session: window.__session }, error: null };
      },
      async signUp({ email, options }) {
        calls.push({ key: 'auth signUp', payload: { email, meta: options.data } });
        return { data: { session: null, user: { id: 'new' } }, error: null };
      },
      async signOut(options) {
        calls.push({ key: 'auth signOut', payload: options?.scope || null });
        window.__session = null;
        listeners.forEach(fn => fn('SIGNED_OUT', null));
        return { error: null };
      },
      async resetPasswordForEmail(email, options) { calls.push({ key: 'auth reset', payload: { email, options } }); return { data: {}, error: failure('auth reset') }; },
      async updateUser(attrs) { calls.push({ key: 'auth updateUser', payload: Object.keys(attrs) }); return { data: {}, error: failure('auth updateUser') }; },
      onAuthStateChange(fn) { listeners.push(fn); return { data: { subscription: { unsubscribe() {} } } }; },
      /* Two-step sign-in. Trust Team sessions start fully signed in unless a test sets
         window.__aal = 'aal1'; window.__factor is 'verified' (an app is set up) or 'none'. The code 123456 is right. */
      mfa: {
        async getAuthenticatorAssuranceLevel() {
          calls.push({ key: 'auth mfa level' });
          const current = window.__aal || (window.__trustTeam ? 'aal2' : 'aal1');
          const next = window.__factor === 'verified' || (!window.__factor && window.__trustTeam) ? 'aal2' : 'aal1';
          return { data: { currentLevel: current, nextLevel: current === 'aal2' ? 'aal2' : next }, error: null };
        },
        async listFactors() {
          calls.push({ key: 'auth mfa listFactors' });
          const all = window.__factor === 'verified' ? [{ id: 'factor-1', factor_type: 'totp', status: 'verified' }]
            : window.__factor === 'unverified' ? [{ id: 'factor-old', factor_type: 'totp', status: 'unverified' }] : [];
          return { data: { all, totp: all.filter(f => f.status === 'verified') }, error: null };
        },
        async unenroll({ factorId }) { calls.push({ key: 'auth mfa unenroll', payload: factorId }); return { data: {}, error: null }; },
        async enroll(args) {
          calls.push({ key: 'auth mfa enroll', payload: args.factorType });
          return { data: { id: 'factor-new', totp: { qr_code: 'data:image/svg+xml;utf-8,<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>', secret: 'JBSWY3DPEHPK3PXP' } }, error: null };
        },
        async challengeAndVerify({ factorId, code }) {
          calls.push({ key: 'auth mfa verify', payload: { factorId, code } });
          if (code !== '123456') return { data: null, error: { message: 'Invalid TOTP code entered' } };
          window.__aal = 'aal2';
          window.__factor = 'verified';
          return { data: {}, error: null };
        },
      },
    },
    storage: {
      from(bucket) {
        return {
          async upload(path, file, opts) { calls.push({ key: `upload ${bucket}`, payload: { path, type: opts.contentType } }); return { data: { path }, error: failure(`upload ${bucket}`) }; },
          async remove(paths) { calls.push({ key: `remove ${bucket}`, payload: paths }); return { data: null, error: null }; },
          async createSignedUrl(path) { calls.push({ key: `sign ${bucket}`, payload: path }); return { data: { signedUrl: '#signed-' + path }, error: null }; },
        };
      },
    },
  };

  /* Ignore the real library and config so the page uses this client */
  Object.defineProperty(window, 'supabase', { configurable: true, get: () => ({ createClient: () => client }), set() {} });
  Object.defineProperty(window, 'SWIPEHELP_CONFIG', { configurable: true, get: () => ({ supabaseUrl: 'https://test.supabase.co', supabaseAnonKey: 'anon' }), set() {} });
})();
