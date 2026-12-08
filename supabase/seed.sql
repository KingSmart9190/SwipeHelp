-- Optional sample data, matching the app's demo mode. For development projects only.
-- Totals represent donations made before these sample records begin, so they are larger than
-- the few listed contributions. Deadlines are relative to today so the samples stay open.

insert into public.needs
  (requester_name, title, category, story, story_more, location, goal, amount_raised, donor_count,
   deadline, payout_to, proof_name, proof_type, verification_status, verified_by, verification_note)
values
  ('Ama M.', 'School fees for Term 2', 'Education',
   'I am a final-year student. I need help covering this term''s tuition fees so I can sit my upcoming exams.',
   'My family has paid what they can toward the term, but we could not raise the full amount. I cannot register for the exams while a balance remains. Any amount helps, and it goes directly to the school.',
   'Kumasi', 2000, 1450, 23, current_date + 14, 'Verified educational institution (paid directly)',
   'Fee invoice', 'PDF · 240 KB', 'verified', 'SwipeHelp Trust Team',
   'Requester identity, active enrollment, and official fee obligation were privately confirmed by our review team.'),
  ('Kwame A.', 'Electricity bill – 3 months overdue', 'Utilities',
   'Lost my job three months ago. My electricity has been disconnected and I have two children at home. Any help is deeply appreciated.',
   'I am looking for work and taking small jobs, but they only cover food. My children do their homework by candlelight. Clearing the overdue bill would let us get reconnected while I get back on my feet.',
   'Accra', 480, 320, 7, current_date + 17, 'Verified utility provider (paid directly)',
   'Utility bill', 'PDF · 185 KB', 'verified', 'SwipeHelp Trust Team',
   'Requester identity and overdue meter balance were privately confirmed against official billing records.'),
  ('Efua D.', 'Emergency medical treatment', 'Health',
   'My mother needs an urgent surgical procedure. The clinic requires an upfront deposit before treatment can begin, and we cannot cover it alone.',
   'Our family has put together what we can, and relatives have helped too, but the deposit is still out of reach. Your contribution goes directly to the clinic so her treatment can be scheduled.',
   'Tamale', 3500, 1200, 41, current_date + 19, 'Verified medical facility (paid directly)',
   'Medical deposit invoice', 'PDF · 310 KB', 'verified', 'SwipeHelp Trust Team',
   'Requester identity and treatment deposit requirement were privately confirmed with the care provider''s billing office.'),
  ('Yaw K.', 'Rent for December', 'Rent',
   'My landlord has given me notice. I am a single father and need GH₵ 900 to avoid eviction this month.',
   'My working hours were cut this year and I fell behind. I have asked the landlord for more time and can manage the rent again from next month. I only need help getting through December so my children can stay in their home.',
   'Tema', 900, 450, 15, current_date + 21, 'Verified landlord escrow (upon approval)',
   'Tenancy agreement', 'JPG · 420 KB', 'pending', null,
   'Identity confirmed. The tenancy agreement and landlord are still being checked.'),
  ('Abena S.', 'Laptop for final year project', 'Education',
   'My laptop broke down two months before my final year thesis submission. I am a computer science student and cannot complete my coursework without one.',
   'The repair shop told me the laptop cannot be fixed. I have been sharing a friend''s computer, but it is not enough to write and test my project. The laptop would be bought directly from the vendor.',
   'Cape Coast', 1800, 800, 29, current_date + 27, 'Approved equipment vendor (paid directly)',
   'Equipment quote', 'PDF · 195 KB', 'verified', 'SwipeHelp Trust Team',
   'Requester identity, student status, and vendor cost estimate were privately confirmed by our review team.');

-- The Trust Team's checks on the samples: all three on the verified ones, identity only on the pending one
update public.needs
   set identity_checked = true,
       document_checked = verification_status = 'verified',
       payee_checked    = verification_status = 'verified'
 where owner_id is null;

insert into public.contributions (need_id, donor_name, amount, method, created_at)
select n.id, d.donor_name, d.amount, 'seed', now() - d.ago
from (values
  ('School fees for Term 2', 'Kofi A.', 50, interval '0 minutes'),
  ('School fees for Term 2', 'Adjoa M.', 150, interval '18 minutes'),
  ('School fees for Term 2', 'Mensah B.', 100, interval '1 hour'),
  ('Electricity bill – 3 months overdue', 'Kwame T.', 100, interval '5 minutes'),
  ('Electricity bill – 3 months overdue', 'Esi O.', 80, interval '42 minutes'),
  ('Emergency medical treatment', 'Abena S.', 200, interval '2 minutes'),
  ('Emergency medical treatment', 'Nana Y.', 250, interval '27 minutes'),
  ('Emergency medical treatment', 'Kojo F.', 100, interval '2 hours'),
  ('Rent for December', 'Selorm K.', 50, interval '34 minutes'),
  ('Rent for December', 'Ama B.', 100, interval '3 hours'),
  ('Laptop for final year project', 'Daniel K.', 120, interval '15 minutes'),
  ('Laptop for final year project', 'Akosua P.', 80, interval '1 hour')
) as d (title, donor_name, amount, ago)
join public.needs n on n.title = d.title;
