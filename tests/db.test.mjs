/* SwipeHelp database tests: run the Supabase migration in PGlite (Postgres in Node) and check
   the security rules by acting as anonymous visitors and as signed-in users.
   Supabase's own pieces (auth.users, auth.uid(), the anon/authenticated roles, storage, and its
   default grants) are recreated below as small stand-ins. Run with `npm run test:db`. */
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationsDir = path.join(root, 'supabase/migrations');
const db = new PGlite();

await db.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;

  -- Supabase's default: everything in public is granted to the API roles
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text,
    raw_user_meta_data jsonb not null default '{}'
  );
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as
    $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  grant usage on schema auth to anon, authenticated;

  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean,
    file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets, name text not null, owner uuid default auth.uid());
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$
    select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  grant usage on schema storage to anon, authenticated;
  grant select, insert, update, delete on storage.objects to anon, authenticated;

  -- Supabase's Realtime publication
  create publication supabase_realtime;
`);

for (const file of fs.readdirSync(migrationsDir).filter(f => f.endsWith('.sql')).sort()) {
  await db.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
}
await db.exec(fs.readFileSync(path.join(root, 'supabase/seed.sql'), 'utf8'));

/* ---------- helpers ---------- */
let passed = 0, failed = 0;
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  ok ? passed++ : failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `\n     expected ${JSON.stringify(expected)}\n     got      ${JSON.stringify(actual)}`}`);
}

async function createUser(email, fullName, role = 'donor') {
  const { rows } = await db.query(
    `insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`,
    [email, JSON.stringify({ full_name: fullName, role })]);
  return rows[0].id;
}

/* Run SQL as an API caller: 'anon', or a user id (signed in as 'authenticated').
   Sessions have passed two-step sign-in ('aal2') unless `level` says otherwise. */
let level = 'aal2';
async function as(who, sql, params = []) {
  await db.exec('reset role');
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [who === 'anon' ? '' : who]);
  await db.query(`select set_config('request.jwt.claims', $1, false)`,
    [who === 'anon' ? '{"role":"anon"}' : JSON.stringify({ sub: who, role: 'authenticated', aal: level })]);
  await db.exec(`set role ${who === 'anon' ? 'anon' : 'authenticated'}`);
  try {
    return (await db.query(sql, params)).rows;
  } finally {
    await db.exec('reset role');
  }
}
/* The error message, or 'ok' if the statement succeeded */
async function attempt(who, sql, params = []) {
  try { await as(who, sql, params); return 'ok'; } catch (e) { return e.message; }
}
const denied = msg => /permission denied|row-level security/.test(msg);
const admin = async (sql, params = []) => (await db.query(sql, params)).rows;
const need = async id => (await admin(`select amount_raised::float as raised, donor_count as donors from needs where id = $1`, [id]))[0];

const ama   = await createUser('ama@example.com', 'Ama  Mensah ', 'seeker');
const kofi  = await createUser('kofi@example.com', 'Kofi Asante');
const trust = await createUser('trust@example.com', 'Trust Reviewer');
await admin(`update profiles set is_trust_team = true where id = $1`, [trust]);
const [school, electricity] = (await admin(`select id from needs order by id limit 2`)).map(r => r.id);

/* ---------- profiles ---------- */
check('sign-up creates a profile from name and role',
  await admin(`select full_name, role, is_trust_team from profiles where id = $1`, [ama]),
  [{ full_name: 'Ama  Mensah', role: 'seeker', is_trust_team: false }]);
check('display name is first name + initial', (await admin(`select display_name('Ama  Mensah ') as n`))[0].n, 'Ama M.');
check('signing up with no name uses the email', (await admin(`select full_name from profiles where id = $1`,
  [await createUser('esi@example.com', '')]))[0].full_name, 'esi');
check('visitors cannot read profiles', denied(await attempt('anon', `select * from profiles`)), true);
check('users see only their own profile', (await as(kofi, `select id from profiles`)).map(r => r.id), [kofi]);
check('users cannot make themselves Trust Team',
  denied(await attempt(kofi, `update profiles set is_trust_team = true where id = $1`, [kofi])), true);

/* ---------- needs ---------- */
check('visitors read the feed', (await as('anon', `select count(*)::int as n from needs`))[0].n, 5);
check('visitors cannot post', denied(await attempt('anon', `insert into needs (title, category, story, goal) values ('x', 'Rent', 'y', 10)`)), true);

/* Post a request the way the app does: with the poster's ID and who gets paid */
async function postAs(who, { title = 'x', category = 'Rent', story = 'y', goal = 10, proofPath = null, proofName = null, proofType = null,
  idPhoto = `${who}/id-card.jpg`, phone = '024 123 4567' } = {}) {
  return (await as(who, `select post_need($1, $2, $3, $4, 'ghana_card', 'GHA-123456789-0', $5, 'school', 'Accra Academy', $6, 'Invoice 17', $7, $8, $9) as id`,
    [title, category, story, goal, idPhoto, phone, proofPath, proofName, proofType]))[0].id;
}
const postedId = await postAs(ama, { title: 'Bus fare', category: 'Other', story: 'Need to get to an interview.', goal: 120,
  proofPath: `${ama}/abc-ticket.pdf`, proofName: 'ticket.pdf', proofType: 'PDF · 12 KB' });
const posted = (await as(ama, `select id, owner_id, requester_name, amount_raised::float as raised, verification_status from needs where id = $1`, [postedId]))[0];
check('a new need belongs to its poster, starts at zero and unverified',
  [posted.owner_id, posted.requester_name, posted.raised, posted.verification_status], [ama, 'Ama M.', 0, 'pending']);
check('posters cannot set protected fields',
  denied(await attempt(ama, `insert into needs (title, category, story, goal, amount_raised) values ('x', 'Rent', 'y', 10, 5)`)), true);
check('a need cannot point at someone else\'s document',
  await attempt(ama, `insert into needs (title, category, story, goal, proof_path) values ('x', 'Rent', 'y', 10, $1)`, [`${kofi}/x.pdf`]),
  'The supporting document must be one you uploaded.');
check('owners can edit their story', await attempt(ama, `update needs set story = 'Updated story' where id = $1`, [posted.id]), 'ok');
check('owners cannot edit totals', denied(await attempt(ama, `update needs set amount_raised = 100 where id = $1`, [posted.id])), true);
check('owners cannot verify their own need', denied(await attempt(ama, `update needs set verification_status = 'verified' where id = $1`, [posted.id])), true);
await as(kofi, `update needs set story = 'hacked' where id = $1`, [posted.id]);
check('others cannot edit a need', (await admin(`select story from needs where id = $1`, [posted.id]))[0].story, 'Updated story');

check('only the Trust Team verifies', await attempt(kofi, `select set_need_verification($1, 'verified')`, [posted.id]), 'Only the Trust Team can verify needs.');
await as(trust, `select set_need_verification($1, 'rejected', 'Document unreadable')`, [posted.id]);
check('rejected needs leave the public feed', (await as('anon', `select count(*)::int as n from needs where id = $1`, [posted.id]))[0].n, 0);
check('but the owner still sees theirs', (await as(ama, `select verification_status from needs where id = $1`, [posted.id]))[0].verification_status, 'rejected');
check('nobody can give to a rejected need', await attempt(kofi, `select contribute($1, 10, 'momo')`, [posted.id]), 'This request is no longer available.');

/* ---------- verification checks ---------- */
const checksOf = async id => (await admin(`select identity_checked as i, document_checked as d, payee_checked as p from needs where id = $1`, [id]))[0];
check('the verified samples have all three checks', await checksOf(school), { i: true, d: true, p: true });
const bus = await postAs(kofi, { title: 'Bus fare', category: 'Other', story: 'Interview trip.', goal: 80 });
check('a new need starts with no checks', await checksOf(bus), { i: false, d: false, p: false });
check('posters cannot tick checks when posting',
  denied(await attempt(kofi, `insert into needs (title, category, story, goal, identity_checked) values ('x', 'Rent', 'y', 10, true)`)), true);
check('owners cannot tick their own checks', denied(await attempt(kofi, `update needs set payee_checked = true where id = $1`, [bus])), true);
check('only the Trust Team sets checks', await attempt(kofi, `select set_need_checks($1, true, null, null)`, [bus]), 'Only the Trust Team can verify needs.');
check('visitors cannot call it', denied(await attempt('anon', `select set_need_checks($1, true, null, null)`, [bus])), true);
await as(trust, `select set_need_checks($1, p_identity => true)`, [bus]);
check('the Trust Team ticks one check, leaving the others', await checksOf(bus), { i: true, d: false, p: false });
check('no document, nothing to check', await attempt(trust, `select set_need_checks($1, null, true, null)`, [bus]), 'This request has no document to check.');
await as(trust, `select set_need_checks($1, false, null, true)`, [bus]);
check('and can untick one', await checksOf(bus), { i: false, d: false, p: true });
check('unknown request', await attempt(trust, `select set_need_checks(999999, true)`), 'That need does not exist.');
check('everyone can read the checks', (await as('anon', `select payee_checked from needs where id = $1`, [bus]))[0].payee_checked, true);
await as(kofi, `delete from needs where id = $1`, [bus]);

/* ---------- Trust Team review rules ---------- */
const statusOf = async id => (await admin(`select verification_status as s, verified_by as by from needs where id = $1`, [id]))[0];
const pendingNeed = (await admin(`select id from needs where verification_status = 'pending' and owner_id is null limit 1`))[0].id;
check('a request cannot be verified until all three checks are ticked',
  await attempt(trust, `select set_need_verification($1, 'verified')`, [pendingNeed]), 'Tick all three checks before verifying.');
check('setting a check returns the status',
  (await as(trust, `select set_need_checks($1, p_document => true) as s`, [pendingNeed]))[0].s, 'pending');
await as(trust, `select set_need_checks($1, p_payee => true)`, [pendingNeed]);
check('with all three ticked it can be verified',
  await attempt(trust, `select set_need_verification($1, 'verified', 'All confirmed.')`, [pendingNeed]), 'ok');
check('and shows as verified by the Trust Team', await statusOf(pendingNeed), { s: 'verified', by: 'SwipeHelp Trust Team' });
check('unticking a check on a verified request sends it back to pending',
  (await as(trust, `select set_need_checks($1, p_payee => false) as s`, [pendingNeed]))[0].s, 'pending');
check('with no reviewer named', await statusOf(pendingNeed), { s: 'pending', by: null });
check('re-ticking does not verify it again by itself',
  (await as(trust, `select set_need_checks($1, p_payee => true) as s`, [pendingNeed]))[0].s, 'pending');
check('rejecting needs no checks', await attempt(trust, `select set_need_verification($1, 'rejected', 'Landlord could not be reached.')`, [pendingNeed]), 'ok');
check('the Trust Team still sees rejected requests', (await as(trust, `select count(*)::int as n from needs where id = $1`, [pendingNeed]))[0].n, 1);
check('the Trust Team reads posters full names',
  (await as(trust, `select p.full_name from needs n join profiles p on p.id = n.owner_id where n.id = $1`, [posted.id]))[0]?.full_name, 'Ama  Mensah');
check('other users cannot', (await as(kofi, `select p.full_name from needs n join profiles p on p.id = n.owner_id where n.id = $1`, [posted.id])).length, 0);
await as(trust, `select set_need_verification($1, 'pending', 'Back in the queue.')`, [pendingNeed]);

/* ---------- reviewer accounts ---------- */
check('Trust Team accounts cannot post requests',
  await attempt(trust, `insert into needs (title, category, story, goal) values ('x', 'Rent', 'y', 10)`), "Trust Team accounts can't post requests.");
check('or contribute', await attempt(trust, `select contribute($1, 10, 'momo')`, [pendingNeed]), "Trust Team accounts can't contribute.");
const reviewer2 = await createUser('reviewer2@example.com', 'Esi Owusu');
const ownNeed = await postAs(reviewer2, { title: 'Own fees', category: 'Education', story: 'Posted before joining.', goal: 50, proofName: 'fees.pdf' });
await admin(`update profiles set is_trust_team = true where id = $1`, [reviewer2]);
check('nobody ticks checks on their own request', await attempt(reviewer2, `select set_need_checks($1, true)`, [ownNeed]), "You can't review your own request.");
check('or verifies it', await attempt(reviewer2, `select set_need_verification($1, 'rejected', 'x')`, [ownNeed]), "You can't review your own request.");
check('another reviewer can', await attempt(trust, `select set_need_checks($1, true)`, [ownNeed]), 'ok');

/* ---------- review accountability ---------- */
await as(trust, `select set_need_verification($1, 'verified', 'All three confirmed.')`, [pendingNeed]);
check('a decision records its reviewer',
  await admin(`select reviewer_id, status from need_reviews where need_id = $1`, [pendingNeed]), [{ reviewer_id: trust, status: 'verified' }]);
check('another reviewer cannot change its checks',
  await attempt(reviewer2, `select set_need_checks($1, p_payee => false)`, [pendingNeed]), 'Another reviewer decided this request, so only they can change it.');
check('or its status',
  await attempt(reviewer2, `select set_need_verification($1, 'rejected', 'x')`, [pendingNeed]), 'Another reviewer decided this request, so only they can change it.');
check('every reviewer can see who decided it',
  (await as(reviewer2, `select count(*)::int as n from need_reviews where need_id = $1`, [pendingNeed]))[0].n, 1);
check('donors cannot', (await as(kofi, `select count(*)::int as n from need_reviews`))[0].n, 0);
check('visitors cannot read the log', denied(await attempt('anon', `select * from review_log`)), true);
check('nobody edits the log from the app', denied(await attempt(trust, `delete from review_log`)), true);
check('ticks and decisions are all logged',
  (await as(trust, `select action from review_log where need_id = $1 order by id`, [pendingNeed])).map(r => r.action).slice(0, 4),
  ['document check ticked', 'payee check ticked', 'marked verified', 'payee check unticked']);
await as(trust, `select set_need_checks($1, p_payee => false)`, [pendingNeed]);
check('unticking sends it back to the shared queue',
  [(await statusOf(pendingNeed)).s, (await admin(`select count(*)::int as n from need_reviews where need_id = $1`, [pendingNeed]))[0].n], ['pending', 0]);
check('where another reviewer can pick it up', await attempt(reviewer2, `select set_need_checks($1, p_payee => true)`, [pendingNeed]), 'ok');

/* ---------- ID and payee details ---------- */
check('a request cannot be posted without ID and payee details',
  await attempt(ama, `insert into needs (title, category, story, goal) values ('x', 'Rent', 'y', 10)`), 'Add your ID and who should be paid before posting.');
check('the ID photo is required', await attempt(ama, `select post_need('x', 'Rent', 'y', 10, 'ghana_card', 'GHA-1', null, 'school', 'Accra Academy', '0241234567')`), 'Add a photo of your ID.');
check('and must be your own upload', await attempt(ama, `select post_need('x', 'Rent', 'y', 10, 'ghana_card', 'GHA-1', $1, 'school', 'Accra Academy', '0241234567')`, [`${kofi}/id.jpg`]), 'Add a photo of your ID.');
check('the ID number is required', await attempt(ama, `select post_need('x', 'Rent', 'y', 10, 'ghana_card', ' ', $1, 'school', 'Accra Academy', '0241234567')`, [`${ama}/id.jpg`]), 'Enter your ID number as it appears on the card.');
check('the payee needs a phone number', await attempt(ama, `select post_need('x', 'Rent', 'y', 10, 'ghana_card', 'GHA-123', $1, 'school', 'Accra Academy', 'call me')`, [`${ama}/id.jpg`]),
  'Enter a phone number for whoever should be paid, like 024 123 4567.');
check('nothing is saved when details are wrong', (await admin(`select count(*)::int as n from needs where title = 'x'`))[0].n, 0);
check('details are saved with the request, phone tidied',
  await admin(`select id_type, id_number, payee_type, payee_name, payee_phone, payee_reference from need_details where need_id = $1`, [posted.id]),
  [{ id_type: 'ghana_card', id_number: 'GHA-123456789-0', payee_type: 'school', payee_name: 'Accra Academy', payee_phone: '0241234567', payee_reference: 'Invoice 17' }]);
check('the poster can read their own details', (await as(ama, `select count(*)::int as n from need_details where need_id = $1`, [posted.id]))[0].n, 1);
check('other users cannot', (await as(kofi, `select count(*)::int as n from need_details where need_id = $1`, [posted.id]))[0].n, 0);
check('visitors cannot', denied(await attempt('anon', `select * from need_details`)), true);
check('the Trust Team can', (await as(trust, `select payee_name from need_details where need_id = $1`, [posted.id]))[0]?.payee_name, 'Accra Academy');
check('nobody edits details after posting', denied(await attempt(ama, `update need_details set payee_name = 'Elsewhere' where need_id = $1`, [posted.id])), true);
check('nobody adds details to someone else’s request', denied(await attempt(kofi,
  `insert into need_details (need_id, owner_id, id_type, id_number, id_photo_path, payee_type, payee_name, payee_phone) values ($1, $2, 'passport', 'P1234', 'x/y.jpg', 'other', 'Me', '0241234567')`, [posted.id, kofi])), true);

/* ---------- contributions ---------- */
const before = await need(electricity);
check('visitors cannot contribute', denied(await attempt('anon', `select contribute($1, 10, 'momo')`, [electricity])), true);
check('visitors cannot write contributions directly', denied(await attempt('anon', `insert into contributions (need_id, donor_name, amount, method) values ($1, 'x', 1, 'momo')`, [electricity])), true);
check('users cannot write contributions directly', denied(await attempt(kofi, `insert into contributions (need_id, donor_name, amount, method) values ($1, 'x', 1, 'momo')`, [electricity])), true);

check('a valid gift is recorded', await attempt(kofi, `select contribute($1, 25.5, 'momo')`, [electricity]), 'ok');
check('totals rise and the donor is counted', await need(electricity), { raised: before.raised + 25.5, donors: before.donors + 1 });
await as(kofi, `select contribute($1, 10, 'card')`, [electricity]);
check('a second gift from the same person is not a new donor', await need(electricity), { raised: before.raised + 35.5, donors: before.donors + 1 });
check('the donor shows as first name + initial',
  (await as('anon', `select donor_name, amount::float as amount from recent_donations(3) where need_id = $1 limit 1`, [electricity]))[0],
  { donor_name: 'Kofi A.', amount: 10 });

const left = 480 - (before.raised + 35.5);
check('more than the remaining amount is refused', await attempt(kofi, `select contribute($1, 1000, 'momo')`, [electricity]),
  `This request only needs GH₵ ${Number.isInteger(left) ? left : left.toFixed(2)} more.`);
check('three decimal places are refused', await attempt(kofi, `select contribute($1, 1.005, 'momo')`, [electricity]), 'Enter an amount in cedis, like 25 or 25.50.');
check('zero is refused', await attempt(kofi, `select contribute($1, 0, 'momo')`, [electricity]), 'Enter an amount in cedis, like 25 or 25.50.');
check('unknown methods are refused', await attempt(kofi, `select contribute($1, 5, 'seed')`, [electricity]), 'Choose mobile money or card.');
await as(kofi, `select contribute($1, $2, 'momo')`, [electricity, left]);
check('the last cedi completes the goal', await need(electricity), { raised: 480, donors: before.donors + 1 });
check('a funded need refuses more', await attempt(ama, `select contribute($1, 1, 'momo')`, [electricity]), 'This request is already fully funded.');
await admin(`update needs set deadline = current_date - 1 where id = $1`, [school]);
check('an expired need refuses gifts', await attempt(kofi, `select contribute($1, 5, 'momo')`, [school]), 'This request has expired, so it can no longer take contributions.');
await admin(`update needs set deadline = current_date + 14 where id = $1`, [school]);

check('donors see only their own contributions',
  [(await as(kofi, `select count(*)::int as n from contributions`))[0].n, (await as(ama, `select count(*)::int as n from contributions`))[0].n], [3, 0]);
check('visitors cannot list contributions', denied(await attempt('anon', `select * from contributions`)), true);
check('at most 3 recent donations per need',
  Math.max(...(await as('anon', `select need_id, count(*)::int as n from recent_donations(3) group by need_id`)).map(r => r.n)), 3);

/* ---------- saved, skipped, copy requests ---------- */
await as(kofi, `insert into saved_needs (need_id) values ($1)`, [school]);
await as(kofi, `insert into skipped_needs (need_id) values ($1)`, [electricity]);
check('lists belong to the user who made them', [
  (await as(kofi, `select count(*)::int as n from saved_needs`))[0].n,
  (await as(ama, `select count(*)::int as n from saved_needs`))[0].n,
  (await as(ama, `select count(*)::int as n from skipped_needs`))[0].n,
], [1, 0, 0]);
check('users cannot save on someone else\'s behalf',
  denied(await attempt(ama, `insert into saved_needs (user_id, need_id) values ($1, $2)`, [kofi, electricity])), true);
await as(ama, `delete from saved_needs where need_id = $1`, [school]);
check('users cannot remove someone else\'s saved need', (await admin(`select count(*)::int as n from saved_needs`))[0].n, 1);

check('a user asks for a redacted copy', await attempt(kofi, `insert into copy_requests (need_id) values ($1)`, [school]), 'ok');
check('asking twice is refused', /duplicate key/.test(await attempt(kofi, `insert into copy_requests (need_id) values ($1)`, [school])), true);
check('requests are private', (await as(ama, `select count(*)::int as n from copy_requests`))[0].n, 0);
check('requests cannot be pre-approved', denied(await attempt(ama, `insert into copy_requests (need_id, status) values ($1, 'sent')`, [school])), true);
check('the Trust Team sees and answers them', await attempt(trust, `update copy_requests set status = 'sent' where need_id = $1`, [school]), 'ok');
await as(kofi, `update copy_requests set status = 'declined'`);
check('requesters cannot change the status themselves', (await admin(`select status from copy_requests`))[0].status, 'sent');

/* ---------- storage ---------- */
check('uploads go in your own folder', await attempt(ama, `insert into storage.objects (bucket_id, name) values ('proofs', $1)`, [`${ama}/a.pdf`]), 'ok');
check('not someone else\'s', denied(await attempt(ama, `insert into storage.objects (bucket_id, name) values ('proofs', $1)`, [`${kofi}/a.pdf`])), true);
check('visitors cannot upload', denied(await attempt('anon', `insert into storage.objects (bucket_id, name) values ('proofs', 'x/a.pdf')`)), true);
check('documents are hidden from other users and visitors', [
  (await as(kofi, `select count(*)::int as n from storage.objects`))[0].n,
  await attempt('anon', `select * from storage.objects`).then(m => m === 'ok' ? (0) : m),
], [0, 0]);
check('uploader and Trust Team can read them', [
  (await as(ama, `select count(*)::int as n from storage.objects`))[0].n,
  (await as(trust, `select count(*)::int as n from storage.objects`))[0].n,
], [1, 1]);
check('the bucket is private and limited to documents', await admin(`select public, file_size_limit::int as max from storage.buckets where id = 'proofs'`), [{ public: false, max: 10485760 }]);

/* ---------- numbers match the records ---------- */
const mismatched = async () => (await admin(`
  select n.title from needs n
  left join (select need_id, sum(amount) as total, count(distinct coalesce(donor_id::text, donor_name))::int as donors
               from contributions group by need_id) t on t.need_id = n.id
  where n.amount_raised <> coalesce(t.total, 0) or n.donor_count <> coalesce(t.donors, 0)`)).map(r => r.title);
check('every request\'s totals add up from its contributions', await mismatched(), []);
check('the samples count their real donors', (await admin(`select donor_count from needs where id = $1`, [school]))[0].donor_count, 3);
const giftNeed = await postAs(ama, { title: 'Count test', goal: 100 });
await as(kofi, `select contribute($1, 10, 'momo')`, [giftNeed]);
await as(kofi, `select contribute($1, 15, 'card')`, [giftNeed]);
check('two gifts from one donor: one donor, both amounts', await need(giftNeed), { raised: 25, donors: 1 });
await admin(`insert into contributions (need_id, donor_name, amount, method) values ($1, 'Esi O.', 5, 'seed')`, [giftNeed]);
check('even a gift added from the dashboard is counted', await need(giftNeed), { raised: 30, donors: 2 });
await admin(`update contributions set amount = 20 where need_id = $1 and donor_name = 'Esi O.'`, [giftNeed]);
check('and a corrected one is recounted', (await need(giftNeed)).raised, 45);
check('still all consistent', await mismatched(), []);

check('a request cannot be verified without all three checks, even from the dashboard',
  /verified_has_all_checks/.test(await admin(`update needs set verification_status = 'verified' where id = $1`, [giftNeed]).then(() => 'ok', e => e.message)), true);

/* ---------- optional deadline ---------- */
const withDeadline = (await as(ama, `select post_need('Deadline test', 'Rent', 'y', 10, 'ghana_card', 'GHA-1234', $1, 'landlord', 'Mr Owusu', '0241234567',
  null, null, null, null, current_date + 30) as id`, [`${ama}/id.jpg`]))[0].id;
check('a deadline can be given', (await admin(`select (deadline - current_date) as days from needs where id = $1`, [withDeadline]))[0].days, 30);
check('or left out', (await admin(`select deadline from needs where id = $1`, [giftNeed]))[0].deadline, null);
check('but not in the past', await attempt(ama, `select post_need('x', 'Rent', 'y', 10, 'ghana_card', 'GHA-1234', $1, 'landlord', 'Mr Owusu', '0241234567',
  null, null, null, null, current_date - 1)`, [`${ama}/id.jpg`]), 'Choose a deadline between today and two years from now, or leave it empty.');

/* ---------- payouts ---------- */
const payout = (who, id, receipt, ref = 'MP241209.1234.A56789') =>
  attempt(who, `select record_payout($1, 'Electricity Company of Ghana', $2, $3, 'receipt.pdf')`, [id, ref, receipt]);
const receipt = `${electricity}/r1-receipt.pdf`;
check('only the Trust Team records payouts', await payout(kofi, electricity, receipt), 'Only the Trust Team can record payouts.');
check('not before the request is funded or past its deadline', await payout(trust, school, `${school}/r.pdf`),
  'Pay out once the request is fully funded or its deadline has passed.');
check('a receipt must be uploaded first', await payout(trust, electricity, receipt), 'Attach the payment receipt.');
check('donors cannot upload receipts', denied(await attempt(kofi, `insert into storage.objects (bucket_id, name) values ('receipts', $1)`, [receipt])), true);
check('the Trust Team can', await attempt(trust, `insert into storage.objects (bucket_id, name) values ('receipts', $1)`, [receipt]), 'ok');
check('a reference is required', await payout(trust, electricity, receipt, ' '), 'Enter the transaction reference from the payment.');
check('a funded request is paid out', await payout(trust, electricity, receipt), 'ok');
check('for everything it raised, by the reviewer who paid it',
  await admin(`select amount::float as amount, reviewer_id, paid_to from payouts where need_id = $1`, [electricity]),
  [{ amount: 480, reviewer_id: trust, paid_to: 'Electricity Company of Ghana' }]);
check('everyone can see that it was paid out',
  (await as('anon', `select paid_out_at is not null as paid from needs where id = $1`, [electricity]))[0].paid, true);
check('only once', await payout(trust, electricity, receipt), 'This request has already been paid out.');
check('a paid-out request takes no more gifts', await attempt(ama, `select contribute($1, 1, 'momo')`, [electricity]),
  'This request has been paid out, so it can no longer take contributions.');
check('and its review is final', await attempt(trust, `select set_need_checks($1, p_payee => false)`, [electricity]),
  'This request has been paid out, so its review is final.');
check('its donors see the payout, other users and visitors do not', [
  (await as(kofi, `select count(*)::int as n from payouts where need_id = $1`, [electricity]))[0].n,
  (await as(ama, `select count(*)::int as n from payouts`))[0].n,
  denied(await attempt('anon', `select * from payouts`)),
], [1, 0, true]);
check('its donors can open the receipt, others cannot', [
  (await as(kofi, `select count(*)::int as n from storage.objects where bucket_id = 'receipts'`))[0].n,
  (await as(ama, `select count(*)::int as n from storage.objects where bucket_id = 'receipts'`))[0].n,
], [1, 0]);
await as(trust, `delete from storage.objects where name = $1`, [receipt]);
check('a receipt on record cannot be deleted', (await admin(`select count(*)::int as n from storage.objects where name = $1`, [receipt]))[0].n, 1);
check('nobody writes payouts directly', denied(await attempt(trust, `update payouts set amount = 1 where need_id = $1`, [electricity])), true);
check('the payout is logged', (await admin(`select action from review_log where need_id = $1 order by id desc limit 1`, [electricity]))[0].action,
  'paid out GH₵ 480.00 to Electricity Company of Ghana');

/* ---------- resubmitting a rejected request ---------- */
const resubmit = (who, id, { story = 'Fixed story', goal = 150, photo = null, proof = null, reply = 'New ticket attached.' } = {}) =>
  attempt(who, `select resubmit_need($1, $2, $3, 'ghana_card', 'GHA-123456789-0', 'vendor', 'STC Bus Terminal', '024 555 0000', null, $4, $5, 'ticket2.pdf', 'PDF · 20 KB', $6)`,
    [id, story, goal, photo, proof, reply]);
check('only the poster resubmits', await resubmit(kofi, posted.id), "That request isn't yours.");
check('only a rejected request', await resubmit(ama, withDeadline), "Only a request that wasn't approved can be resubmitted.");
check('a new document must be your own upload', await resubmit(ama, posted.id, { proof: `${kofi}/x.pdf` }), 'The supporting document must be one you uploaded.');
check('the details are checked again', await resubmit(ama, posted.id, { story: ' ' }), 'Tell supporters your story.');
check('a rejected request is resubmitted', await resubmit(ama, posted.id, { proof: `${ama}/doc-ticket2.pdf` }), 'ok');
check('it goes back to the queue with its fixes and every check to make again',
  await admin(`select verification_status as s, verification_note as note, story, goal::float as goal, proof_name,
                      identity_checked or document_checked or payee_checked as any_check from needs where id = $1`, [posted.id]),
  [{ s: 'pending', note: null, story: 'Fixed story', goal: 150, proof_name: 'ticket2.pdf', any_check: false }]);
check('the old decision no longer holds', (await admin(`select count(*)::int as n from need_reviews where need_id = $1`, [posted.id]))[0].n, 0);
check('donors can see it again', (await as('anon', `select count(*)::int as n from needs where id = $1`, [posted.id]))[0].n, 1);
check('its new payee details are saved, keeping the ID photo',
  await admin(`select payee_name, payee_phone, id_photo_path from need_details where need_id = $1`, [posted.id]),
  [{ payee_name: 'STC Bus Terminal', payee_phone: '0245550000', id_photo_path: `${ama}/id-card.jpg` }]);
check('the reason and reply are kept for the Trust Team',
  await as(trust, `select rejection_reason, rejected_by, reply from need_resubmissions where need_id = $1`, [posted.id]),
  [{ rejection_reason: 'Document unreadable', rejected_by: trust, reply: 'New ticket attached.' }]);
check('the poster can read them, other users cannot', [
  (await as(ama, `select count(*)::int as n from need_resubmissions`))[0].n,
  (await as(kofi, `select count(*)::int as n from need_resubmissions`))[0].n,
], [1, 0]);
for (let i = 0; i < 2; i++) {
  await as(trust, `select set_need_verification($1, 'rejected', 'Still unclear')`, [posted.id]);
  await resubmit(ama, posted.id);
}
await as(trust, `select set_need_verification($1, 'rejected', 'Still unclear')`, [posted.id]);
check('at most three resubmissions', await resubmit(ama, posted.id),
  'This request has been resubmitted three times. Post a new request instead.');

/* ---------- requests lock once review starts ---------- */
const lockTest = await postAs(ama, { title: 'Lock test', story: 'Original story.', goal: 40, proofName: 'quote.pdf' });
const editStory = id => attempt(ama, `update needs set story = 'Changed story' where id = $1`, [id]);
check('a poster can edit a request before review starts', await editStory(lockTest), 'ok');
check('but not to a deadline in the past', await attempt(ama, `update needs set deadline = current_date - 1 where id = $1`, [lockTest]),
  'Choose a deadline between today and two years from now, or leave it empty.');
await as(trust, `select set_need_checks($1, p_identity => true)`, [lockTest]);
check('once a check is ticked it is locked', await editStory(lockTest), "The Trust Team has started checking this request, so it can't be changed now.");
await as(trust, `select set_need_checks($1, p_document => true, p_payee => true)`, [lockTest]);
await as(trust, `select set_need_verification($1, 'verified', 'All confirmed.')`, [lockTest]);
check('a verified request cannot be changed',
  [await editStory(lockTest), await attempt(ama, `update needs set title = 'Something else' where id = $1`, [lockTest])],
  Array(2).fill("A verified request can't be changed, so donors know they are giving to what was checked."));
check('the story is still the one that was checked', (await admin(`select story from needs where id = $1`, [lockTest]))[0].story, 'Changed story');
const lockRejected = await postAs(ama, { title: 'Lock test 2' });
await as(trust, `select set_need_verification($1, 'rejected', 'Wrong amount')`, [lockRejected]);
check('a rejected request is changed by resubmitting', await editStory(lockRejected), "Use Fix and resubmit to change a request that wasn't approved.");
check('resubmitting still works', await resubmit(ama, lockRejected), 'ok');
check("the Trust Team's own changes are not blocked", await attempt(trust, `select set_need_checks($1, p_payee => false)`, [lockTest]), 'ok');

/* ---------- live updates ---------- */
check('requests and notifications are published for live updates',
  (await admin(`select tablename from pg_publication_tables where pubname = 'supabase_realtime' order by tablename`)).map(r => r.tablename), ['needs', 'notifications']);

/* ---------- anonymous gifts ---------- */
const anonNeed = await postAs(ama, { title: 'Anon test', goal: 100 });
check('a gift can be anonymous', await attempt(kofi, `select contribute($1, 10, 'momo', true)`, [anonNeed]), 'ok');
check('it shows as Anonymous to everyone',
  (await as('anon', `select donor_name from recent_donations(3) where need_id = $1`, [anonNeed])).map(r => r.donor_name), ['Anonymous']);
check('but the record keeps who gave', (await admin(`select donor_name, anonymous from contributions where need_id = $1`, [anonNeed]))[0],
  { donor_name: 'Kofi A.', anonymous: true });
await as(kofi, `select contribute($1, 5, 'card')`, [anonNeed]);
check('a later named gift shows the name, and the donor is still counted once',
  [(await as('anon', `select donor_name from recent_donations(3) where need_id = $1`, [anonNeed])).map(r => r.donor_name), (await need(anonNeed)).donors],
  [['Kofi A.', 'Anonymous'], 1]);
check('donors cannot mark old gifts anonymous themselves',
  denied(await attempt(kofi, `update contributions set anonymous = false where need_id = $1`, [anonNeed])), true);

/* ---------- reporting a request ---------- */
const esi2 = await createUser('esi2@example.com', 'Esi Owusu');
const yaw  = await createUser('yaw@example.com', 'Yaw Boateng');
const reportTarget = await postAs(ama, { title: 'Report test', goal: 100 });
const report = (who, id, reason = 'scam', details = null) => attempt(who, `select report_need($1, $2, $3)`, [id, reason, details]);
check('visitors cannot report', denied(await report('anon', reportTarget)), true);
check('posters cannot report their own request', await report(ama, reportTarget), "You can't report your own request.");
check('the Trust Team acts from the queue instead', await report(trust, reportTarget),
  'Trust Team members act on requests from the review queue instead of reporting them.');
check('a reason is needed', await report(kofi, reportTarget, 'boring'), 'Choose why you are reporting this request.');
check('"other" needs details', await report(kofi, reportTarget, 'other', '  '), 'Say what is wrong with this request.');
check('a report is sent', (await as(kofi, `select report_need($1, 'scam', 'Same story as another request') as held`, [reportTarget]))[0].held, false);
check('once per person', await report(kofi, reportTarget, 'duplicate'), 'You have already reported this request. The Trust Team will look into it.');
check('nobody writes reports directly', denied(await attempt(kofi, `insert into need_reports (need_id, reporter_id, reason) values ($1, $2, 'scam')`, [reportTarget, kofi])), true);
check('two reports do not pause it', [await report(esi2, reportTarget, 'duplicate'), await attempt(kofi, `select contribute($1, 5, 'momo')`, [reportTarget])], ['ok', 'ok']);
check('the third report pauses it', (await as(yaw, `select report_need($1, 'other', 'Photo is from a news site') as held`, [reportTarget]))[0].held, true);
check('everyone can see it is paused', (await as('anon', `select held_at is not null as held from needs where id = $1`, [reportTarget]))[0].held, true);
check('a paused request takes no gifts', await attempt(esi2, `select contribute($1, 5, 'momo')`, [reportTarget]),
  'This request is paused while the Trust Team looks into reports about it.');
check('reporters see their own report; the poster and visitors see none; the Trust Team sees all', [
  (await as(kofi, `select count(*)::int as n from need_reports`))[0].n,
  (await as(ama, `select count(*)::int as n from need_reports`))[0].n,
  denied(await attempt('anon', `select * from need_reports`)),
  (await as(trust, `select count(*)::int as n from need_reports where need_id = $1`, [reportTarget]))[0].n,
], [1, 0, true, 3]);
check('the Trust Team sees who reported', (await as(trust, `select p.full_name from need_reports r join profiles p on p.id = r.reporter_id
  where r.need_id = $1 order by r.id`, [reportTarget])).map(r => r.full_name), ['Kofi Asante', 'Esi Owusu', 'Yaw Boateng']);

const resolve = (who, id, outcome, note = null) => attempt(who, `select resolve_reports($1, $2, $3)`, [id, outcome, note]);
check('only the Trust Team acts on reports', await resolve(kofi, reportTarget, 'dismissed'), 'Only the Trust Team can act on reports.');
check('removing needs a note for the poster', await resolve(trust, reportTarget, 'upheld', ' '),
  'Add a note saying why the request is being removed. Its poster will see it.');
check('dismissing the reports', await resolve(trust, reportTarget, 'dismissed'), 'ok');
check('un-pauses the request and closes the reports', [
  (await admin(`select held_at from needs where id = $1`, [reportTarget]))[0].held_at,
  (await admin(`select array_agg(distinct status) as s from need_reports where need_id = $1`, [reportTarget]))[0].s,
  await attempt(esi2, `select contribute($1, 5, 'momo')`, [reportTarget]),
], [null, ['dismissed'], 'ok']);
check('and is logged', (await admin(`select action from review_log where need_id = $1 order by id desc limit 1`, [reportTarget]))[0].action, 'dismissed 3 reports');
check('with nothing open, there is nothing to act on', await resolve(trust, reportTarget, 'dismissed'), 'There are no open reports on this request.');

const scamTarget = await postAs(ama, { title: 'Scam test', goal: 100 });
await report(kofi, scamTarget, 'offensive');
check('removing a reported request', await resolve(trust, scamTarget, 'upheld', 'The invoice was edited.'), 'ok');
check('rejects it with the note for its poster, decided by that reviewer', [
  (await admin(`select verification_status as s, verification_note as note from needs where id = $1`, [scamTarget]))[0],
  (await admin(`select reviewer_id, status from need_reviews where need_id = $1`, [scamTarget]))[0],
  (await as('anon', `select count(*)::int as n from needs where id = $1`, [scamTarget]))[0].n,
], [{ s: 'rejected', note: 'The invoice was edited.' }, { reviewer_id: trust, status: 'rejected' }, 0]);
check('and is logged', (await admin(`select action from review_log where need_id = $1 order by id desc limit 1`, [scamTarget]))[0].action, 'removed after 1 report');
check('a removed request cannot be reported again', await report(esi2, scamTarget), 'This request is no longer available.');
await report(ama, electricity, 'scam');
check('a paid-out request cannot be removed', await resolve(trust, electricity, 'upheld', 'Fake'),
  "This request has been paid out, so it can't be removed. Contact the people who gave to it directly.");

/* ---------- thank-you notes ---------- */
const thanksNeed = await postAs(ama, { title: 'Thanks test', goal: 20, proofName: 'fees.pdf' });
const thanks = (who, message = 'Thank you all! The fees are paid.', photo = null) =>
  attempt(who, `select post_need_update($1, $2, $3, 'class.jpg')`, [thanksNeed, message, photo]);
check('not before the payout', await thanks(ama), 'You can post a thank-you once your request has been paid out.');
await as(trust, `select set_need_checks($1, true, true, true)`, [thanksNeed]);
await as(trust, `select set_need_verification($1, 'verified', 'Checked.')`, [thanksNeed]);
await as(kofi, `select contribute($1, 20, 'momo')`, [thanksNeed]);
await as(trust, `insert into storage.objects (bucket_id, name) values ('receipts', $1)`, [`${thanksNeed}/r.pdf`]);
await as(trust, `select record_payout($1, 'Accra Academy', 'MP1234', $2, 'r.pdf')`, [thanksNeed, `${thanksNeed}/r.pdf`]);
check('only the poster posts updates', await thanks(kofi), "That request isn't yours.");
check('a message is needed', await thanks(ama, '   '), 'Write a short message for the people who gave.');
check('a photo must be uploaded first', await thanks(ama, 'Hi', `${thanksNeed}/class.jpg`), "The photo didn't upload. Try attaching it again.");
const photo = `${thanksNeed}/thanks-class.jpg`;
check('others cannot upload photos for it', denied(await attempt(kofi, `insert into storage.objects (bucket_id, name) values ('updates', $1)`, [photo])), true);
check('its poster can', await attempt(ama, `insert into storage.objects (bucket_id, name) values ('updates', $1)`, [photo]), 'ok');
check('a thank-you is posted', await thanks(ama, 'Thank you all! The fees are paid.', photo), 'ok');
check('nobody writes updates directly', denied(await attempt(ama, `insert into need_updates (need_id, message) values ($1, 'x')`, [thanksNeed])), true);
check('the poster, its donors and the Trust Team read it; others do not', [
  (await as(ama, `select count(*)::int as n from need_updates`))[0].n,
  (await as(kofi, `select message from need_updates`)).map(r => r.message),
  (await as(trust, `select count(*)::int as n from need_updates where need_id = $1`, [thanksNeed]))[0].n,
  (await as(esi2, `select count(*)::int as n from need_updates`))[0].n,
  denied(await attempt('anon', `select * from need_updates`)),
], [1, ['Thank you all! The fees are paid.'], 1, 0, true]);
check('its donors see the photo, others do not', [
  (await as(kofi, `select count(*)::int as n from storage.objects where bucket_id = 'updates'`))[0].n,
  (await as(esi2, `select count(*)::int as n from storage.objects where bucket_id = 'updates'`))[0].n,
], [1, 0]);
await as(ama, `delete from storage.objects where name = $1`, [photo]);
check('a photo in use cannot be deleted', (await admin(`select count(*)::int as n from storage.objects where name = $1`, [photo]))[0].n, 1);
for (let i = 0; i < 4; i++) await thanks(ama, `Update ${i + 2}`);
check('at most five updates', await thanks(ama, 'One more'), 'You have already posted five updates on this request.');

/* ---------- notifications ---------- */
const noteNeed = await postAs(ama, { title: 'Notify test', goal: 30, proofName: 'quote.pdf' });
/* The notifications someone has received since a point, oldest first */
const notesFrom = async (who, sinceId = 0) => (await as(who, `select id, kind, title, body, need_id from notifications where id > $1 order by id`, [sinceId]));
const lastNoteId = async () => (await admin(`select coalesce(max(id), 0)::int as id from notifications`))[0].id;
const said = notes => notes.map(n => `${n.kind}: ${n.title} | ${n.body}`);

let mark = await lastNoteId();
await as(trust, `select set_need_checks($1, true, true, true)`, [noteNeed]);
await as(trust, `select set_need_verification($1, 'verified', 'Checked.')`, [noteNeed]);
check('the poster hears their request was verified', said(await notesFrom(ama, mark)),
  ['verified: Your request was verified | Notify test now shows the Verified badge to donors.']);

mark = await lastNoteId();
await as(kofi, `select contribute($1, 10, 'momo')`, [noteNeed]);
await as(esi2, `select contribute($1, 5.5, 'card', true)`, [noteNeed]);
check('and about each gift, without the name when it was given anonymously', said(await notesFrom(ama, mark)),
  ['gift: You received a gift | Kofi A. gave GH₵ 10 to Notify test.', 'gift: You received a gift | Someone gave GH₵ 5.50 to Notify test.']);
check('donors are not told about their own gifts', (await notesFrom(kofi, mark)).length, 0);

mark = await lastNoteId();
await report(kofi, noteNeed, 'scam');
check('the Trust Team hears about each report', said(await notesFrom(trust, mark)), ['reported: A request was reported | Notify test: looks like a scam.']);
await report(esi2, noteNeed, 'duplicate');
await report(yaw, noteNeed, 'other', 'Odd photo');
check('the poster hears when reports pause it', said((await notesFrom(ama, mark)).filter(n => n.kind === 'paused')),
  ['paused: Your request is paused | Notify test was reported by several people. Gifts are paused while the Trust Team checks it.']);

/* Funded from the dashboard, since a paused request takes no gifts */
await admin(`insert into contributions (need_id, donor_name, amount, method) values ($1, 'Esi O.', 14.5, 'seed')`, [noteNeed]);
await as(trust, `insert into storage.objects (bucket_id, name) values ('receipts', $1)`, [`${noteNeed}/r.pdf`]);
check('a paused request cannot be paid out, even when funded', await attempt(trust, `select record_payout($1, 'Accra Academy', 'MP77', $2, 'r.pdf')`, [noteNeed, `${noteNeed}/r.pdf`]),
  'This request is paused because of reports. Deal with them under Reported first.');

mark = await lastNoteId();
await resolve(trust, noteNeed, 'dismissed');
check('the poster hears when it reopens', said(await notesFrom(ama, mark)),
  ['reopened: Your request is open again | Notify test was checked and can take gifts again.']);

mark = await lastNoteId();
check('then it can be paid out', await attempt(trust, `select record_payout($1, 'Accra Academy', 'MP77', $2, 'r.pdf')`, [noteNeed, `${noteNeed}/r.pdf`]), 'ok');
check('the poster hears it was paid out', said(await notesFrom(ama, mark)),
  ['paid_out: Your request was paid out | Notify test: the receipt is in My Requests. You can now thank the people who gave.']);
check('and each donor once, even after several gifts', [said(await notesFrom(kofi, mark)), (await notesFrom(esi2, mark)).length],
  [['gave_paid_out: A request you gave to was paid out | Notify test: see who was paid, and the receipt, in My Impact.'], 1]);

mark = await lastNoteId();
await as(ama, `select post_need_update($1, $2)`, [noteNeed, 'Thank you! The fees are paid.']);
check('donors hear about the thank-you', [said(await notesFrom(kofi, mark)), (await notesFrom(esi2, mark)).length, (await notesFrom(ama, mark)).length],
  [['thanks: A thank-you from Ama M. | Notify test: "Thank you! The fees are paid."'], 1, 0]);

mark = await lastNoteId();
const noteRejected = await postAs(ama, { title: 'Notify reject' });
await as(trust, `select set_need_verification($1, 'rejected', 'The amount does not match the invoice.')`, [noteRejected]);
check('the poster hears why a request was not approved', said(await notesFrom(ama, mark)),
  ["rejected: Your request wasn't approved | Notify reject: The amount does not match the invoice."]);

check('people read only their own notifications', [
  (await as(kofi, `select count(*)::int as n from notifications where user_id <> $1`, [kofi]))[0].n,
  denied(await attempt('anon', `select * from notifications`)),
], [0, true]);
check('nobody writes them directly', [
  denied(await attempt(kofi, `insert into notifications (user_id, kind, title) values ($1, 'gift', 'Free money')`, [kofi])),
  denied(await attempt(kofi, `update notifications set read_at = now() where user_id = $1`, [kofi])),
], [true, true]);
const unread = async who => (await as(who, `select count(*)::int as n from notifications where read_at is null`))[0].n;
const amaUnread = await unread(ama);
await as(kofi, `select mark_notifications_read()`);
check('marking them read clears only your own', [await unread(kofi), await unread(ama)], [0, amaUnread]);

/* ---------- two-step sign-in for the Trust Team ---------- */
const stepTarget = await postAs(ama, { title: 'Two-step target', proofPath: `${ama}/x-fees.pdf`, proofName: 'fees.pdf' });
level = 'aal1';
check('without the second step, the Trust Team cannot review', [
  await attempt(trust, `select set_need_checks($1, true, null, null)`, [stepTarget]),
  await attempt(trust, `select set_need_verification($1, 'verified')`, [stepTarget]),
], ['Only the Trust Team can verify needs.', 'Only the Trust Team can verify needs.']);
check('or read ID details and other people\'s profiles', [
  (await as(trust, `select count(*)::int as n from need_details`))[0].n,
  (await as(trust, `select count(*)::int as n from profiles`))[0].n,
], [0, 1]);
check('or see the overview', await attempt(trust, `select trust_overview()`), 'Only the Trust Team can see this.');
check('and still cannot give, post or report', [
  await attempt(trust, `select contribute($1, 1, 'momo')`, [school]),
  await attempt(trust, `select post_need('x', 'Rent', 'y', 10, 'ghana_card', 'GHA-123456789-0', $1, 'school', 'Accra Academy', '024 123 4567', 'Invoice 17', null, null, null)`, [`${trust}/id.jpg`]),
  await attempt(trust, `select report_need($1, 'scam', null)`, [school]),
], ["Trust Team accounts can't contribute.", "Trust Team accounts can't post requests.",
  'Trust Team members act on requests from the review queue instead of reporting them.']);
check('ordinary accounts work as before without it', await attempt(kofi, `select contribute($1, 1, 'momo')`, [school]), 'ok');
level = 'aal2';
check('after the second step, reviewing works', await attempt(trust, `select set_need_checks($1, true, null, null)`, [stepTarget]), 'ok');

/* ---------- the Trust Team overview ---------- */
const overview = (await as(trust, `select trust_overview() as o`))[0].o;
check('it has every number', Object.keys(overview).sort(), ['donors', 'endingSoon', 'gifts', 'open', 'openReports', 'paidCount', 'paidOut',
  'paused', 'payoutHours', 'pending', 'posted30', 'raised', 'raised30', 'reviewHours', 'toPayOut']);
const truth = (await admin(`select (select count(*) from needs where verification_status = 'pending')::int as pending,
  (select sum(amount) from contributions)::float as raised, (select count(*) from contributions)::int as gifts,
  (select count(*) from need_reports where status = 'open')::int as reports, (select coalesce(sum(amount), 0) from payouts)::float as paid`))[0];
check('and they add up', [overview.pending, Number(overview.raised), overview.gifts, overview.openReports, Number(overview.paidOut)],
  [truth.pending, truth.raised, truth.gifts, truth.reports, truth.paid]);
check('only the Trust Team sees it', [await attempt(kofi, `select trust_overview()`), denied(await attempt('anon', `select trust_overview()`))],
  ['Only the Trust Team can see this.', true]);

/* ---------- phone notifications ---------- */
const device = ['https://push.example.com/send/abc123', 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', 'tBHItJI5svbpez7KI4CCXg'];
await as(kofi, `select save_push_subscription($1, $2, $3)`, device);
const deviceOwner = async () => (await admin(`select user_id from push_subscriptions where endpoint = $1`, [device[0]]))[0]?.user_id ?? null;
check('turning them on saves the device', await deviceOwner(), kofi);
check('nobody reads devices directly', [denied(await attempt(kofi, `select * from push_subscriptions`)),
  denied(await attempt(kofi, `insert into push_subscriptions (endpoint, user_id, p256dh, auth) values ('https://x.example/1', $1, $2, $3)`, [kofi, device[1], device[2]])),
  denied(await attempt('anon', `select save_push_subscription($1, $2, $3)`, device))], [true, true, true]);
await as(ama, `select save_push_subscription($1, $2, $3)`, device);
check('a shared phone follows whoever turned them on last', await deviceOwner(), ama);
await as(kofi, `select remove_push_subscription($1)`, [device[0]]);
check("you can't turn off someone else's device", await deviceOwner(), ama);
await as(ama, `select remove_push_subscription($1)`, [device[0]]);
check('turning them off forgets the device', await deviceOwner(), null);
check('only https push addresses are accepted', /check constraint/.test(await attempt(kofi, `select save_push_subscription('http://insecure.example/1', $1, $2)`, device.slice(1))), true);
for (let i = 0; i < 12; i++) await as(kofi, `select save_push_subscription($1, $2, $3)`, [`https://push.example.com/send/k${i}`, device[1], device[2]]);
check('ten devices each at most, newest kept', (await admin(`select count(*)::int as n, bool_or(endpoint like '%/k11') as newest from push_subscriptions where user_id = $1`, [kofi]))[0],
  { n: 10, newest: true });

/* ---------- deleting your account ---------- */
const leaver = await createUser('leaver@example.com', 'Abena Leaver');
const leaverNeed = await postAs(leaver, { title: 'Nobody gave to this' });
const schoolBefore = await need(school);
await as(leaver, `select contribute($1, 2, 'momo')`, [school]);
const withGift = await need(school);
await as(leaver, `select save_push_subscription('https://push.example.com/send/leaver', $1, $2)`, device.slice(1));
check('nothing stops an ordinary account', (await as(leaver, `select account_deletion_blocker() as r`))[0].r, null);
check('visitors cannot delete anything', denied(await attempt('anon', `select delete_my_account()`)), true);
await as(leaver, `select delete_my_account()`);
check('the sign-in, profile and device are gone', (await admin(`select
  (select count(*) from auth.users where id = $1)::int as users, (select count(*) from profiles where id = $1)::int as profiles,
  (select count(*) from push_subscriptions where user_id = $1)::int as devices`, [leaver]))[0], { users: 0, profiles: 0, devices: 0 });
check('a request nobody gave to is removed', (await admin(`select count(*)::int as n from needs where id = $1`, [leaverNeed]))[0].n, 0);
check('their gift stays in the totals, anonymous and nameless',
  [await need(school), (await admin(`select donor_id, donor_name, anonymous from contributions where need_id = $1 and donor_name = 'Former member'`, [school]))[0]],
  [withGift, { donor_id: null, donor_name: 'Former member', anonymous: true }]);
check('(the gift counted)', withGift.raised, schoolBefore.raised + 2);

const waiting = await createUser('waiting@example.com', 'Kojo Waiting', 'seeker');
const waitingNeed = await postAs(waiting, { title: 'Gifts not yet paid out' });
await admin(`update needs set amount_raised = 5 where id = $1`, [waitingNeed]);
check('not while a request with gifts awaits payout', await attempt(waiting, `select delete_my_account()`),
  "One of your requests has received gifts and hasn't been paid out yet. You can delete your account once it has been paid out.");
check('and not for the Trust Team', (await as(trust, `select account_deletion_blocker() as r`))[0].r,
  "Trust Team accounts can't be deleted here. Ask the project owner to take you off the Trust Team first.");
check('the account is still there after a refusal', (await admin(`select count(*)::int as n from profiles where id = $1`, [waiting]))[0].n, 1);

/* ---------- running the newest migrations a second time ---------- */
for (const file of ['20261215000000_anonymous_gifts.sql', '20261216000000_reports_and_thanks.sql', '20261217000000_notifications_and_safety.sql',
  '20261218000000_two_step_push_and_accounts.sql']) {
  check(`${file} can be run again`, await db.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8')).then(() => 'ok', e => e.message), 'ok');
}
check('without losing anything', [(await admin(`select count(*)::int as n from need_reports`))[0].n, (await admin(`select count(*)::int as n from need_updates`))[0].n], [8, 6]);

console.log(`\n${passed} passed, ${failed} failed`);
await db.close();
process.exit(failed ? 1 : 0);
