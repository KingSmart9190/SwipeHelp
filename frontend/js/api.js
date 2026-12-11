/* =====================================================
   SwipeHelp – Data layer
   With a Supabase project set in js/config.js, everything is stored there.
   Without one, the app runs in demo mode: sample data, nothing saved.
   Every function returns a promise and throws an Error whose message can be shown to people.
   ===================================================== */

const Backend = (() => {
  /* Opened from a password reset email? Read before supabase-js takes the token out of the URL. */
  const recoveryLink = /type=recovery/.test(window.location.hash);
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
    + 'verification_status, verified_by, verification_note, identity_checked, document_checked, payee_checked, created_at, paid_out_at, held_at';
  const DETAIL_COLUMNS = 'id_type, id_number, id_photo_path, payee_type, payee_name, payee_phone, payee_reference';
  const PAYOUT_COLUMNS = 'need_id, reviewer_id, amount, paid_to, reference, receipt_path, receipt_name, paid_at';
  const UPDATE_COLUMNS = 'id, need_id, message, photo_path, photo_name, created_at';
  /* need_reports has two links to profiles (reporter and resolver), so the embed names one */
  const REPORT_COLUMNS = 'id, reason, details, status, created_at, reporter:profiles!need_reports_reporter_id_fkey(full_name)';
  const PHOTO_LIMIT = 5 * 1048576;
  const NOTE_COLUMNS = 'id, kind, need_id, title, body, created_at, read_at';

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
      /* Trust Team sessions need an authenticator code too: 'enroll' (first time), 'verify', or null */
      secondStep: null,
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
      paidOutAt:     row.paid_out_at ? Date.parse(row.paid_out_at) : null,
      heldAt:        row.held_at ? Date.parse(row.held_at) : null,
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

  /* The private ID and payee details, shaped for the review page */
  function detailsFromForm(d, idPhotoUrl) {
    return {
      idType: d.idType, idNumber: d.idNumber, idPhotoUrl, idPhotoName: d.idPhoto?.name || null,
      payeeType: d.payeeType, payeeName: d.payeeName, payeePhone: d.payeePhone, payeeReference: d.payeeReference || null,
    };
  }

  function detailsFromRow(row) {
    if (!row) return null;
    return {
      idType: row.id_type, idNumber: row.id_number, idPhotoPath: row.id_photo_path,
      payeeType: row.payee_type, payeeName: row.payee_name, payeePhone: row.payee_phone, payeeReference: row.payee_reference,
    };
  }

  /* Proof that a request's money reached whoever should be paid */
  function payoutFromRow(row) {
    if (!row) return null;
    return {
      needId: row.need_id, reviewerId: row.reviewer_id, amount: Number(row.amount), paidTo: row.paid_to,
      reference: row.reference, receiptPath: row.receipt_path, receiptName: row.receipt_name, paidAt: Date.parse(row.paid_at),
    };
  }

  /* A poster's thank-you note after a payout */
  function updateFromRow(row) {
    return { id: row.id, needId: row.need_id, message: row.message, photoPath: row.photo_path || null,
      photoName: row.photo_name || null, at: Date.parse(row.created_at) };
  }

  function noteFromRow(row) {
    return { id: row.id, kind: row.kind, needId: row.need_id, title: row.title, body: row.body || '',
      at: Date.parse(row.created_at), read: !!row.read_at };
  }

  function reportFromRow(row) {
    return { id: row.id, reason: row.reason, details: row.details || '', status: row.status,
      reporterName: one(row.reporter)?.full_name || 'A user', at: Date.parse(row.created_at) };
  }

  /* Thank-you photos: images only, and smaller than other uploads */
  function photoProblem(file) {
    if (!file) return '';
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return 'Choose a JPG, PNG or WebP photo.';
    if (file.size > PHOTO_LIMIT) return 'That photo is too large. The limit is 5 MB.';
    return '';
  }

  /* An embedded row comes back as an object or a one-item list */
  const one = v => (Array.isArray(v) ? v[0] : v) || null;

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
    onAccountChange() {},
    async loadNeeds() { return null; },
    async loadMyState() { return null; },
    async setSaved() {},
    async setSkipped() {},
    async clearSkipped() {},
    async contribute() { return null; },
    async needTotals() { return null; },
    async requestPasswordReset() {
      throw new Error('Password reset needs a Supabase project. The app is running in demo mode.');
    },
    async updatePassword() {},
    onPasswordRecovery() {},
    async updateProfile({ name, role }, user) {
      return { ...user, name, role, initials: initialsOf(name) };
    },
    async loadPublicNeed() { return null; },
    watchNeeds() { return () => {}; },
    async requestCopy() {},
    async proofDownloadUrl() { return null; },
    /* Trust Team: demo mode reviews the sample requests in memory */
    async loadReviewQueue() { return null; },
    async setNeedChecks() { return null; },
    async setNeedStatus() {},
    async recordPayout(need, { paidTo, reference, file }, user) {
      return { needId: need.id, reviewerId: user?.id, amount: need.amount, paidTo, reference,
        receiptName: file.name, receiptUrl: URL.createObjectURL(file), paidAt: Date.now() };
    },
    async receiptDownloadUrl() { return null; },
    /* The page keeps reports and their outcome on the request itself */
    async reportNeed() { return null; },
    async resolveReports() {},
    async postNeedUpdate(need, { message, file }) {
      const problem = photoProblem(file);
      if (problem) throw new Error(problem);
      return { id: Date.now(), needId: need.id, message, photoPath: null, photoName: file?.name || null,
        photoUrl: file ? URL.createObjectURL(file) : null, at: Date.now() };
    },
    async updatePhotoUrl() { return null; },
    async loadNotifications() { return []; },
    async markNotificationsRead() {},
    watchNotifications() { return () => {}; },
    async startSecondStep() { return null; },
    async finishSecondStep() { return null; },
    pushKey: '',
    async savePushDevice() {},
    async removePushDevice() {},
    async loadTrustOverview() { return null; },
    async accountDeletionBlocker() { return null; },
    async deleteAccount() {},
    /* The page applies the changes to the request itself */
    async resubmitNeed() { return null; },
    async postNeed({ title, category, goal, story, deadline, file, details }, user) {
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
        details:       detailsFromForm(details, details.idPhoto ? URL.createObjectURL(details.idPhoto) : null),
        recentDonors:  [],
        deadline:      formatDeadline(deadline),
      };
    },
  };

  /* ---------- Supabase ---------- */

  /* Uploads a file to a private bucket and adds its path to `uploaded`, so a failed step can remove it */
  async function uploadFile(bucket, folder, file, kind, failMessage, uploaded) {
    const safeName = file.name.replace(/[^\w.\-]+/g, '_').slice(-80);
    const path = `${folder}/${kind}-${crypto.randomUUID()}-${safeName}`;
    const { error } = await client.storage.from(bucket).upload(path, file, { contentType: file.type, upsert: false });
    if (error) {
      console.error('SwipeHelp upload error:', error);
      throw new Error(/size|large/i.test(error.message || '') ? 'That file is too large. The limit is 10 MB.' : failMessage);
    }
    uploaded.push(path);
    return path;
  }
  const ID_PHOTO_FAILED = 'Could not upload the photo of your ID. Use a photo or PDF and try again.';
  const DOCUMENT_FAILED = 'Could not upload your document. Use a photo or PDF and try again.';

  async function userFromSession(session) {
    if (!session) return null;
    const { data: profile, error } = await client
      .from('profiles').select('full_name, role, is_trust_team').eq('id', session.user.id).maybeSingle();
    failWith(error, 'Could not load your profile.');
    const user = toUser(session.user, profile);
    if (user.isTrustTeam) {
      const { data: level, error: levelError } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
      failAuth(levelError);
      if (level.currentLevel !== 'aal2') user.secondStep = level.nextLevel === 'aal2' ? 'verify' : 'enroll';
    }
    return user;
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

    /* The browser keeps one session per site, shared by every window. When another window logs
       out, or signs in as someone else, this calls back with null or the new user so this window
       can follow instead of showing one account while acting as another. */
    onAccountChange(callback) {
      client.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_OUT') {
          callback(null);
        } else if (event === 'SIGNED_IN' && session) {
          /* supabase-js asks that its own calls not be awaited inside this handler */
          setTimeout(() => userFromSession(session).then(callback, () => {}), 0);
        }
      });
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
      const { data: { session } } = await client.auth.getSession();
      const [saved, skipped, gifts, copies, mine, payouts, resubmits, reports, updates] = await Promise.all([
        client.from('saved_needs').select('need_id').order('created_at', { ascending: true }),
        client.from('skipped_needs').select('need_id'),
        client.from('contributions').select('need_id, amount, created_at, need:needs(title, requester_name)').order('created_at', { ascending: false }),
        client.from('copy_requests').select('need_id'),
        /* Your own requests, rejected ones included, so you can follow them */
        client.from('needs').select(`${NEED_COLUMNS}, details:need_details(${DETAIL_COLUMNS})`)
          .eq('owner_id', session?.user.id ?? '').order('created_at', { ascending: false }),
        /* Payouts on your own requests and the ones you gave to */
        client.from('payouts').select(PAYOUT_COLUMNS),
        client.from('need_resubmissions').select('need_id'),
        /* The requests you reported (people see only their own reports) */
        client.from('need_reports').select('need_id'),
        /* Thank-you notes on your own requests and the ones you gave to */
        client.from('need_updates').select(UPDATE_COLUMNS).order('created_at', { ascending: false }),
      ]);
      for (const result of [saved, skipped, gifts, copies, mine, payouts, resubmits, reports, updates]) failWith(result.error, 'Could not load your activity. Please try again.');
      return {
        saved:         saved.data.map(r => r.need_id),
        skipped:       skipped.data.map(r => r.need_id),
        copyRequested: copies.data.map(r => r.need_id),
        myRequests:    mine.data.map(row => ({
          ...toNeed(row),
          details:   detailsFromRow(one(row.details)),
          resubmits: resubmits.data.filter(r => r.need_id === row.id).length,
        })),
        payouts:       payouts.data.map(payoutFromRow),
        reported:      reports.data.map(r => r.need_id),
        updates:       updates.data.map(updateFromRow),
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
    async contribute(needId, amount, method, anonymous = false) {
      const { error } = await client.rpc('contribute', { p_need_id: needId, p_amount: amount, p_method: method, p_anonymous: anonymous });
      failWith(error, 'Your contribution could not be recorded. Please try again.');
      const { data, error: readError } = await client
        .from('needs').select('amount_raised, donor_count').eq('id', needId).single();
      if (readError) return null; // recorded; totals will refresh on next load
      return { amount: Number(data.amount_raised), donors: data.donor_count };
    },

    /* Emails a link to choose a new password. It brings them back to this page, signed in. */
    async requestPasswordReset(email) {
      const page = window.location;
      const redirectTo = /^https?:$/.test(page.protocol) ? page.origin + page.pathname : undefined;
      const { error } = await client.auth.resetPasswordForEmail(email, redirectTo ? { redirectTo } : {});
      failAuth(error);
    },

    async updatePassword(password) {
      const { error } = await client.auth.updateUser({ password });
      failAuth(error);
    },

    /* Calls back when a reset link signs someone in (if it happens after the page has loaded) */
    onPasswordRecovery(callback) {
      client.auth.onAuthStateChange(event => {
        if (event === 'PASSWORD_RECOVERY') setTimeout(callback, 0);
      });
    },

    async updateProfile({ name, role }) {
      const { data: { session } } = await client.auth.getSession();
      if (!session) throw new Error('Log in again to change your profile.');
      const { data, error } = await client.from('profiles').update({ full_name: name, role })
        .eq('id', session.user.id).select('full_name, role, is_trust_team').single();
      failWith(error, 'Could not save your profile. Please try again.');
      return toUser(session.user, data);
    },

    /* One request, for a shared link: anyone can read requests that weren't rejected */
    async loadPublicNeed(needId) {
      const { data, error } = await client.from('needs').select(NEED_COLUMNS)
        .eq('id', needId).neq('verification_status', 'rejected').maybeSingle();
      if (error || !data) return null;
      return toNeed(data);
    },

    /* Calls back with { type: 'INSERT' | 'UPDATE' | 'DELETE', id, need } whenever a request the
       user may read changes, in any window or on any device. Returns a function that stops it. */
    watchNeeds(onChange) {
      const channel = client
        .channel('needs-live')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'needs' }, payload => {
          const row = payload.new && Object.keys(payload.new).length ? payload.new : null;
          onChange({ type: payload.eventType, id: row?.id ?? payload.old?.id, need: row ? toNeed(row) : null });
        })
        .subscribe();
      return () => { client.removeChannel(channel); };
    },

    /* The newest 50, newest first */
    async loadNotifications() {
      const { data, error } = await client.from('notifications').select(NOTE_COLUMNS)
        .order('created_at', { ascending: false }).limit(50);
      failWith(error, 'Could not load your notifications.');
      return data.map(noteFromRow);
    },

    async markNotificationsRead() {
      const { error } = await client.rpc('mark_notifications_read');
      failWith(error, 'Could not update your notifications.');
    },

    /* Calls back with each new notification for this user as it is written. Returns a function that stops it. */
    watchNotifications(userId, onNew) {
      const channel = client
        .channel('notifications-live')
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
          payload => { if (payload.new?.id) onNew(noteFromRow(payload.new)); })
        .subscribe();
      return () => { client.removeChannel(channel); };
    },

    /* A request's totals as they are now: others may have given since the page loaded */
    async needTotals(needId) {
      const { data, error } = await client
        .from('needs').select('amount_raised, donor_count, paid_out_at, held_at').eq('id', needId).maybeSingle();
      if (error || !data) return null;
      return { amount: Number(data.amount_raised), donors: data.donor_count, paidOutAt: data.paid_out_at ? Date.parse(data.paid_out_at) : null,
        heldAt: data.held_at ? Date.parse(data.held_at) : null };
    },

    /* Uploads go to the private proofs bucket in the user's own folder. The request and its ID and
       payee details are saved together by post_need(); if that fails, the uploads are removed. */
    async postNeed({ title, category, goal, story, deadline, file, details }, user) {
      const uploaded = [];
      let needId;
      try {
        const idPhotoPath = await uploadFile('proofs', user.id, details.idPhoto, 'id', ID_PHOTO_FAILED, uploaded);
        const proofPath = file ? await uploadFile('proofs', user.id, file, 'doc', DOCUMENT_FAILED, uploaded) : null;
        const { data, error } = await client.rpc('post_need', {
          p_title: title, p_category: category, p_story: story, p_goal: goal,
          p_id_type: details.idType, p_id_number: details.idNumber, p_id_photo_path: idPhotoPath,
          p_payee_type: details.payeeType, p_payee_name: details.payeeName, p_payee_phone: details.payeePhone,
          p_payee_reference: details.payeeReference || null,
          p_proof_path: proofPath, p_proof_name: file ? file.name.slice(0, 200) : null, p_proof_type: file ? describeFile(file) : null,
          p_deadline: deadline || null,
        });
        failWith(error, 'Could not post your need. Please try again.');
        needId = data;
      } catch (err) {
        if (uploaded.length) await client.storage.from('proofs').remove(uploaded);
        throw err;
      }

      const { data, error } = await client.from('needs').select(NEED_COLUMNS).eq('id', needId).single();
      failWith(error, 'Your need was posted, but could not be shown yet. Refresh to see it.');
      return toNeed(data);
    },

    /* Sends a rejected request back to the Trust Team with its fixes. A new ID photo or document
       is optional: without one, the one on record is kept. Returns the request as it is now. */
    async resubmitNeed(need, { story, goal, file, details, reply }, user) {
      const uploaded = [];
      try {
        const idPhotoPath = details.idPhoto ? await uploadFile('proofs', user.id, details.idPhoto, 'id', ID_PHOTO_FAILED, uploaded) : null;
        const proofPath = file ? await uploadFile('proofs', user.id, file, 'doc', DOCUMENT_FAILED, uploaded) : null;
        const { error } = await client.rpc('resubmit_need', {
          p_need_id: need.id, p_story: story, p_goal: goal,
          p_id_type: details.idType, p_id_number: details.idNumber,
          p_payee_type: details.payeeType, p_payee_name: details.payeeName, p_payee_phone: details.payeePhone,
          p_payee_reference: details.payeeReference || null, p_id_photo_path: idPhotoPath,
          p_proof_path: proofPath, p_proof_name: file ? file.name.slice(0, 200) : null, p_proof_type: file ? describeFile(file) : null,
          p_reply: reply || null,
        });
        failWith(error, 'Could not resubmit your request. Please try again.');
      } catch (err) {
        if (uploaded.length) await client.storage.from('proofs').remove(uploaded);
        throw err;
      }
      const { data, error } = await client.from('needs').select(`${NEED_COLUMNS}, details:need_details(${DETAIL_COLUMNS})`).eq('id', need.id).single();
      failWith(error, 'Your request was resubmitted, but could not be shown yet. Refresh to see it.');
      return { ...toNeed(data), details: detailsFromRow(one(data.details)), resubmits: (need.resubmits || 0) + 1 };
    },

    async requestCopy(needId) {
      const { error } = await client.from('copy_requests').insert({ need_id: needId });
      if (!isDuplicate(error)) failWith(error, 'Could not send your request. Please try again.');
    },

    /* Returns true when this report paused the request (three people have reported it) */
    async reportNeed(needId, reason, details) {
      const { data, error } = await client.rpc('report_need', { p_need_id: needId, p_reason: reason, p_details: details || null });
      failWith(error, 'Could not send your report. Please try again.');
      return !!data;
    },

    /* A thank-you after the payout, with an optional photo in updates/<request id>/. If posting
       fails, the photo is removed. */
    async postNeedUpdate(need, { message, file }) {
      const problem = photoProblem(file);
      if (problem) throw new Error(problem);
      const uploaded = [];
      try {
        const path = file ? await uploadFile('updates', need.id, file, 'thanks', 'Could not upload the photo. Try a JPG or PNG.', uploaded) : null;
        const { data, error } = await client.rpc('post_need_update', {
          p_need_id: need.id, p_message: message, p_photo_path: path, p_photo_name: file ? file.name.slice(0, 200) : null,
        });
        failWith(error, 'Could not post your update. Please try again.');
        return updateFromRow(data);
      } catch (err) {
        if (uploaded.length) await client.storage.from('updates').remove(uploaded);
        throw err;
      }
    },

    /* A link to show a thank-you photo on the page, for an hour */
    async updatePhotoUrl(path) {
      const { data, error } = await client.storage.from('updates').createSignedUrl(path, 3600);
      failWith(error, 'Could not load the photo.');
      return data.signedUrl;
    },

    /* ---------- Trust Team ---------- */

    /* Every request, rejected ones included, with the poster's full name (RLS allows this only
       for the Trust Team), oldest first so the queue is first come, first served */
    async loadReviewQueue() {
      const { data, error } = await client
        .from('needs')
        .select(`${NEED_COLUMNS}, owner:profiles!needs_owner_id_fkey(full_name), review:need_reviews(reviewer_id, decided_at), `
          + `details:need_details(${DETAIL_COLUMNS}), payout:payouts(${PAYOUT_COLUMNS}), `
          + `resubmissions:need_resubmissions(rejection_reason, reply, created_at), reports:need_reports(${REPORT_COLUMNS})`)
        .order('created_at', { ascending: true });
      failWith(error, 'Could not load requests for review. Please try again.');
      return data.map(row => {
        const resubmissions = (row.resubmissions || [])
          .map(r => ({ reason: r.rejection_reason, reply: r.reply, at: Date.parse(r.created_at) }))
          .sort((a, b) => b.at - a.at);
        return {
          ...toNeed(row), ownerName: row.owner?.full_name || null, reviewerId: one(row.review)?.reviewer_id || null,
          details: detailsFromRow(one(row.details)), payout: payoutFromRow(one(row.payout)), resubmissions,
          reports: (row.reports || []).map(reportFromRow).sort((a, b) => a.at - b.at),
        };
      });
    },

    /* Returns the request's status afterwards: unticking a check sends a verified request back to pending */
    async setNeedChecks(needId, { identity = null, document = null, payee = null }) {
      const { data, error } = await client.rpc('set_need_checks',
        { p_need_id: needId, p_identity: identity, p_document: document, p_payee: payee });
      failWith(error, 'Could not save that check. Please try again.');
      return data;
    },

    /* outcome: 'dismissed' (the request is fine) or 'upheld' (remove it, telling its poster why) */
    async resolveReports(needId, outcome, note) {
      const { error } = await client.rpc('resolve_reports', { p_need_id: needId, p_outcome: outcome, p_note: note || null });
      failWith(error, 'Could not save that. Please try again.');
    },

    async setNeedStatus(needId, status, note) {
      const { error } = await client.rpc('set_need_verification', { p_need_id: needId, p_status: status, p_note: note || null });
      failWith(error, 'Could not update the request. Please try again.');
    },

    /* Uploads the receipt to receipts/<request id>/ and records the payout. If recording fails,
       the receipt is removed. */
    async recordPayout(need, { paidTo, reference, file }) {
      const uploaded = [];
      try {
        const path = await uploadFile('receipts', need.id, file, 'receipt', 'Could not upload the receipt. Use a photo or PDF and try again.', uploaded);
        const { data, error } = await client.rpc('record_payout', {
          p_need_id: need.id, p_paid_to: paidTo, p_reference: reference, p_receipt_path: path, p_receipt_name: file.name.slice(0, 200),
        });
        failWith(error, 'Could not record the payout. Please try again.');
        return payoutFromRow(data);
      } catch (err) {
        if (uploaded.length) await client.storage.from('receipts').remove(uploaded);
        throw err;
      }
    },

    /* For the poster, the request's donors and the Trust Team */
    async receiptDownloadUrl(path, fileName) {
      const { data, error } = await client.storage.from('receipts').createSignedUrl(path, 60, { download: fileName || true });
      failWith(error, 'Could not open the receipt. Please try again.');
      return data.signedUrl;
    },

    /* A short-lived download link (the uploader's own document, or any document for the Trust Team) */
    async proofDownloadUrl(path, fileName) {
      const { data, error } = await client.storage.from('proofs').createSignedUrl(path, 60, { download: fileName || true });
      failWith(error, 'Could not open the document. Please try again.');
      return data.signedUrl;
    },

    /* ---------- two-step sign-in (Trust Team) ---------- */

    /* 'enroll' gives back a QR code and key to add to an authenticator app; 'verify' uses the one added before */
    async startSecondStep(kind) {
      const { data: factors, error } = await client.auth.mfa.listFactors();
      failAuth(error);
      if (kind === 'verify') {
        const factor = (factors.totp || []).find(f => f.status === 'verified');
        if (!factor) throw new Error('No authenticator app is set up for this account.');
        return { factorId: factor.id };
      }
      /* A setup that was started but never finished would block a new one */
      for (const f of (factors.all || []).filter(f => f.status === 'unverified')) {
        await client.auth.mfa.unenroll({ factorId: f.id });
      }
      const { data, error: enrollError } = await client.auth.mfa.enroll({ factorType: 'totp', friendlyName: `SwipeHelp ${new Date().toISOString().slice(0, 10)}` });
      failAuth(enrollError);
      return { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
    },

    async finishSecondStep(factorId, code) {
      const { error } = await client.auth.mfa.challengeAndVerify({ factorId, code });
      if (error) throw new Error(/invalid|expired/i.test(error.message)
        ? "That code didn't work. Codes change every 30 seconds, so enter the one showing now."
        : error.message);
      const { data } = await client.auth.getSession();
      return userFromSession(data.session);
    },

    /* ---------- phone notifications ---------- */
    pushKey: config.pushPublicKey || '',

    async savePushDevice(subscription) {
      const { endpoint, keys } = subscription.toJSON();
      const { error } = await client.rpc('save_push_subscription', { p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth });
      failWith(error, 'Could not turn on notifications. Please try again.');
    },

    async removePushDevice(endpoint) {
      const { error } = await client.rpc('remove_push_subscription', { p_endpoint: endpoint });
      failWith(error, 'Could not turn off notifications. Please try again.');
    },

    /* ---------- Trust Team overview ---------- */
    async loadTrustOverview() {
      const { data, error } = await client.rpc('trust_overview');
      failWith(error, 'Could not load the overview.');
      return data;
    },

    /* ---------- deleting your account ---------- */
    async accountDeletionBlocker() {
      const { data, error } = await client.rpc('account_deletion_blocker');
      failWith(error, 'Could not check your account. Please try again.');
      return data || null;
    },

    async deleteAccount() {
      const { error } = await client.rpc('delete_my_account');
      failWith(error, 'Could not delete your account. Please try again.');
      /* The account is gone, so only this browser's copy of the session is left to clear */
      await client.auth.signOut({ scope: 'local' }).catch(() => {});
    },
  };

  return { mode, isPasswordRecovery: mode === 'supabase' && recoveryLink, ...(mode === 'supabase' ? remote : demo) };
})();
