/* =====================================================
   SwipeHelp – Data layer
   With a Supabase project set in js/config.js, everything is stored there.
   Without one, the app runs in demo mode: sample data, nothing saved.
   Every function returns a promise and throws an Error whose message can be shown to people.
   ===================================================== */

const Backend = (() => {
  const config     = window.SWIPEHELP_CONFIG || {};
  const configured = Boolean(config.supabaseUrl && config.supabaseAnonKey);
  const client     = configured && window.supabase?.createClient
    ? window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey)
    : null;
  const mode = client ? 'supabase' : 'demo';
  if (configured && !client) {
    console.error('SwipeHelp: Supabase is configured but supabase-js did not load, so the app is in demo mode.');
  }

  const NEED_COLUMNS = 'id, owner_id, requester_name, title, category, story, story_more, location, goal, '
    + 'amount_raised, donor_count, deadline, payout_to, proof_path, proof_name, proof_type, '
    + 'verification_status, verified_by, verification_note, identity_checked, document_checked, payee_checked, created_at';

  /* ---------- errors ---------- */

  /* Our database functions raise plain exceptions (code P0001) with messages written for people.
     Anything else gets the caller's fallback, so raw database errors never reach the screen. */
  function failWith(error, fallback) {
    if (!error) return;
    const message = error.message || '';
    if (/Failed to fetch|NetworkError|Load failed|network/i.test(message)) {
      throw new Error('Could not reach SwipeHelp. Check your connection and try again.');
    }
    if (error.code === 'P0001' && message) throw new Error(message);
    console.error('SwipeHelp backend error:', error);
    throw new Error(fallback);
  }

  /* Supabase Auth messages are already written for people ("Invalid login credentials") */
  function failAuth(error) {
    if (!error) return;
    const message = error.message || '';
    if (/Failed to fetch|NetworkError|Load failed|network/i.test(message)) {
      throw new Error('Could not reach SwipeHelp. Check your connection and try again.');
    }
    throw new Error(message || 'Something went wrong. Please try again.');
  }

  /* Inserting a row that already exists is fine for "save" and "request a copy" */
  const isDuplicate = error => error?.code === '23505';

  /* ---------- shaping rows for the UI ---------- */

  function initialsOf(name) {
    return String(name || '').trim().split(/\s+/).map(w => w[0] || '').join('').toUpperCase().slice(0, 2) || 'U';
  }

  function toUser(authUser, profile) {
    const name = profile?.full_name || authUser.user_metadata?.full_name || authUser.email || 'You';
    return {
      id: authUser.id,
      email: authUser.email,
      name,
      role: profile?.role || authUser.user_metadata?.role || 'donor',
      initials: initialsOf(name),
      isTrustTeam: !!profile?.is_trust_team,
    };
  }

  /* '2026-12-15' -> 'Dec 15, 2026', the format the cards use */
  function formatDeadline(isoDate) {
    if (!isoDate) return 'Open until funded';
    const [y, m, d] = isoDate.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function toNeed(row, donations = []) {
    const verified = row.verification_status === 'verified';
    return {
      id:            row.id,
      status:        row.verification_status,
      createdAt:     row.created_at ? Date.parse(row.created_at) : undefined,
      ownerId:       row.owner_id,
      title:         row.title,
      name:          row.requester_name,
      location:      row.location,
      category:      row.category,
      story:         row.story,
      storyMore:     row.story_more || undefined,
      amount:        Number(row.amount_raised),
      goal:          Number(row.goal),
      donors:        row.donor_count,
      proof:         row.proof_name ? `${row.proof_name} attached` : 'No document attached',
      proofType:     row.proof_type,
      proofPath:     row.proof_path,
      proofFileName: row.proof_name,
      verified,
      verifiedBy:    verified ? (row.verified_by || 'SwipeHelp Trust Team') : 'Pending review',
      verifiedHow:   row.verification_note || undefined,
      checks:        { identity: !!row.identity_checked, document: !!row.document_checked, payee: !!row.payee_checked },
      payoutTo:      row.payout_to,
      deadline:      formatDeadline(row.deadline),
      recentDonors:  donations.map(d => ({ name: d.donor_name, amount: Number(d.amount), at: Date.parse(d.created_at) })),
    };
  }

  /* 'PDF · 240 KB' */
  function describeFile(file) {
    const ext = (file.name.split('.').pop() || 'file').toUpperCase();
    const size = file.size >= 1048576 ? `${(file.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(file.size / 1024))} KB`;
    return `${ext} · ${size}`;
  }

  /* ---------- demo mode ---------- */

  const demo = {
    async init() { return null; },
    async signUp({ name, email, role }) {
      return { user: { id: 'demo-user', name, email, role, initials: initialsOf(name) }, needsConfirmation: false };
    },
    async signIn({ email }) {
      return { id: 'demo-user', name: 'Kofi A.', email, role: 'donor', initials: 'KA' };
    },
    async signOut() {},
    onSignedOut() {},
    async loadNeeds() { return null; },
    async loadMyState() { return null; },
    async setSaved() {},
    async setSkipped() {},
    async clearSkipped() {},
    async contribute() { return null; },
    async requestCopy() {},
    async proofDownloadUrl() { return null; },
    /* Trust Team: demo mode reviews the sample requests in memory */
    async loadReviewQueue() { return null; },
    async setNeedChecks() { return null; },
    async setNeedStatus() {},
    async postNeed({ title, category, goal, story, file }, user) {
      const parts = (user?.name || 'You').trim().split(/\s+/);
      return {
        id:            Date.now(),
        ownerId:       user?.id,
        title,
        name:          parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0],
        location:      'Ghana',
        category,
        story,
        amount:        0,
        goal,
        donors:        0,
        proof:         file ? `${file.name} attached` : 'No document attached',
        proofType:     file ? describeFile(file) : undefined,
        proofFileName: file?.name || null,
        proofUrl:      file ? URL.createObjectURL(file) : null,
        verified:      false,
        verifiedBy:    'Pending review',
        checks:        { identity: false, document: false, payee: false },
        verifiedHow:   file
          ? 'Document uploaded; awaiting SwipeHelp Trust Team verification.'
          : 'No supporting document attached yet.',
        payoutTo:      'Verified institution / recipient escrow',
        recentDonors:  [],
        deadline:      'Open until funded',
      };
    },
  };

  /* ---------- Supabase ---------- */

  async function userFromSession(session) {
    if (!session) return null;
    const { data: profile, error } = await client
      .from('profiles').select('full_name, role, is_trust_team').eq('id', session.user.id).maybeSingle();
    failWith(error, 'Could not load your profile.');
    return toUser(session.user, profile);
  }

  const remote = {
    /* Restore a saved session, if any */
    async init() {
      const { data, error } = await client.auth.getSession();
      failAuth(error);
      return userFromSession(data.session);
    },

    async signUp({ name, email, password, role }) {
      const { data, error } = await client.auth.signUp({
        email, password, options: { data: { full_name: name, role } },
      });
      failAuth(error);
      /* With email confirmation on (Supabase's default) there is no session until they confirm */
      if (!data.session) return { user: null, needsConfirmation: true };
      return { user: await userFromSession(data.session), needsConfirmation: false };
    },

    async signIn({ email, password }) {
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      failAuth(error);
      return userFromSession(data.session);
    },

    async signOut() {
      const { error } = await client.auth.signOut();
      failAuth(error);
    },

    /* Called when the session ends elsewhere, such as another tab or an expired token */
    onSignedOut(callback) {
      client.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT') callback(); });
    },

    async loadNeeds() {
      const [needs, donations] = await Promise.all([
        client.from('needs').select(NEED_COLUMNS).neq('verification_status', 'rejected').order('created_at', { ascending: true }),
        client.rpc('recent_donations', { p_per_need: 3 }),
      ]);
      failWith(needs.error, 'Could not load requests. Please try again.');
      failWith(donations.error, 'Could not load recent donations. Please try again.');
      const byNeed = {};
      (donations.data || []).forEach(d => { (byNeed[d.need_id] ||= []).push(d); });
      return (needs.data || []).map(row => toNeed(row, byNeed[row.id]));
    },

    /* The signed-in user's own lists and history */
    async loadMyState() {
      const [saved, skipped, gifts, copies] = await Promise.all([
        client.from('saved_needs').select('need_id').order('created_at', { ascending: true }),
        client.from('skipped_needs').select('need_id'),
        client.from('contributions').select('need_id, amount, created_at, need:needs(title, requester_name)').order('created_at', { ascending: false }),
        client.from('copy_requests').select('need_id'),
      ]);
      for (const result of [saved, skipped, gifts, copies]) failWith(result.error, 'Could not load your activity. Please try again.');
      return {
        saved:         saved.data.map(r => r.need_id),
        skipped:       skipped.data.map(r => r.need_id),
        copyRequested: copies.data.map(r => r.need_id),
        activity:      gifts.data.map(c => ({
          type:   'donation',
          needId: c.need_id,
          title:  c.need?.title || 'Request',
          name:   c.need?.requester_name || '',
          amount: Number(c.amount),
          ts:     new Date(c.created_at),
        })),
      };
    },

    async setSaved(needId, saved) {
      const table = client.from('saved_needs');
      const { error } = saved ? await table.insert({ need_id: needId }) : await table.delete().eq('need_id', needId);
      if (!isDuplicate(error)) failWith(error, 'Could not update your saved requests.');
    },

    async setSkipped(needId, skipped) {
      const table = client.from('skipped_needs');
      const { error } = skipped ? await table.insert({ need_id: needId }) : await table.delete().eq('need_id', needId);
      if (!isDuplicate(error)) failWith(error, 'Could not save that change.');
    },

    async clearSkipped(needIds) {
      if (!needIds.length) return;
      const { error } = await client.from('skipped_needs').delete().in('need_id', needIds);
      failWith(error, 'Could not bring back skipped requests.');
    },

    /* Records the gift and returns the request's new totals */
    async contribute(needId, amount, method) {
      const { error } = await client.rpc('contribute', { p_need_id: needId, p_amount: amount, p_method: method });
      failWith(error, 'Your contribution could not be recorded. Please try again.');
      const { data, error: readError } = await client
        .from('needs').select('amount_raised, donor_count').eq('id', needId).single();
      if (readError) return null; // recorded; totals will refresh on next load
      return { amount: Number(data.amount_raised), donors: data.donor_count };
    },

    async postNeed({ title, category, goal, story, file }, user) {
      let proof = {};
      if (file) {
        const safeName = file.name.replace(/[^\w.\-]+/g, '_').slice(-80);
        const path = `${user.id}/${crypto.randomUUID()}-${safeName}`;
        const { error } = await client.storage.from('proofs').upload(path, file, { contentType: file.type, upsert: false });
        if (error) {
          console.error('SwipeHelp upload error:', error);
          throw new Error(/size|large/i.test(error.message || '')
            ? 'That file is too large. The limit is 10 MB.'
            : 'Could not upload your document. Use a photo or PDF and try again.');
        }
        proof = { proof_path: path, proof_name: file.name.slice(0, 200), proof_type: describeFile(file) };
      }
      const { data, error } = await client
        .from('needs')
        .insert({ title, category, story, goal, ...proof })
        .select(NEED_COLUMNS)
        .single();
      if (error && proof.proof_path) await client.storage.from('proofs').remove([proof.proof_path]);
      failWith(error, 'Could not post your need. Please try again.');
      return toNeed(data);
    },

    async requestCopy(needId) {
      const { error } = await client.from('copy_requests').insert({ need_id: needId });
      if (!isDuplicate(error)) failWith(error, 'Could not send your request. Please try again.');
    },

    /* ---------- Trust Team ---------- */

    /* Every request, rejected ones included, with the poster's full name (RLS allows this only
       for the Trust Team), oldest first so the queue is first come, first served */
    async loadReviewQueue() {
      const { data, error } = await client
        .from('needs').select(`${NEED_COLUMNS}, owner:profiles(full_name)`).order('created_at', { ascending: true });
      failWith(error, 'Could not load requests for review. Please try again.');
      return data.map(row => ({ ...toNeed(row), ownerName: row.owner?.full_name || null }));
    },

    /* Returns the request's status afterwards: unticking a check sends a verified request back to pending */
    async setNeedChecks(needId, { identity = null, document = null, payee = null }) {
      const { data, error } = await client.rpc('set_need_checks',
        { p_need_id: needId, p_identity: identity, p_document: document, p_payee: payee });
      failWith(error, 'Could not save that check. Please try again.');
      return data;
    },

    async setNeedStatus(needId, status, note) {
      const { error } = await client.rpc('set_need_verification', { p_need_id: needId, p_status: status, p_note: note || null });
      failWith(error, 'Could not update the request. Please try again.');
    },

    /* A short-lived download link (the uploader's own document, or any document for the Trust Team) */
    async proofDownloadUrl(path, fileName) {
      const { data, error } = await client.storage.from('proofs').createSignedUrl(path, 60, { download: fileName || true });
      failWith(error, 'Could not open the document. Please try again.');
      return data.signedUrl;
    },
  };

  return { mode, ...(mode === 'supabase' ? remote : demo) };
})();
