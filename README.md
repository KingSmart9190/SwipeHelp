# SwipeHelp

For SwipeHelp, I'd position it as a social impact platform that combines crowdfunding with the simplicity and engagement of swipe-based discovery.

💙 SwipeHelp

Discover real needs. Change a life with a swipe.

SwipeHelp is a community-driven platform that connects people in need with individuals willing to help. Users can post genuine needs, whether it's school fees, medical assistance, groceries, emergency support, or community projects, while supporters can browse through requests using a simple swipe-based experience and contribute directly to causes that resonate with them.

Every swipe has the power to make a difference.

🌍 What Is SwipeHelp?

SwipeHelp reimagines giving by making it more personal, transparent, and accessible.

Instead of searching through endless fundraising campaigns, supporters can quickly discover real stories one at a time, learn about people's needs, and decide whether they want to help.

Think of it as a modern blend of social discovery and charitable giving, designed to connect generosity with genuine need.

✨ Features
📱 Swipe-to-Discover

Explore needs through an intuitive swipe interface.

Swipe right to support a need
Swipe left to continue browsing
Discover causes that match your interests
Fast and engaging user experience
📝 Need Posting

Share your story and request support.

Create detailed need requests
Add descriptions, images, and updates
Specify funding goals
Track progress toward fulfillment
💳 Secure Contributions

Help directly and confidently.

Quick and secure payments
Flexible contribution amounts
Transparent transaction tracking
Real-time funding updates
❤️ Saved Causes

Support what matters most to you.

Bookmark needs for later
Follow ongoing requests
Receive updates on causes you've supported
Revisit campaigns anytime
📊 Progress Tracking

Stay informed about impact.

Funding progress indicators
Contributor milestones
Need fulfillment status
Community engagement metrics
🔔 Smart Notifications

Never miss important updates.

New donations received
Funding goal achievements
Campaign updates
Community announcements
👥 Who SwipeHelp Is For
Individuals in Need

People seeking assistance for:

Education expenses
Healthcare needs
Emergency situations
Basic necessities
Community initiatives
Supporters & Donors

People looking to:

Make a positive impact
Discover meaningful causes
Support their communities
Give transparently and directly
🚀 How It Works
For People Seeking Help
Create an account.
Share your need and story.
Upload supporting information.
Publish your request.
Receive support from the community.
Post updates as your goal progresses.
For Supporters
Sign up or log in.
Browse needs using the swipe feed.
View stories that interest you.
Contribute any amount you'd like.
Track the impact of your support.
Follow causes and receive updates.
🔒 Trust & Transparency

SwipeHelp is built around accountability and trust.

Identity verification options
Transparent funding progress
Community reporting tools
Secure payment processing
Status and fulfillment updates
Donation tracking and history
📈 Our Vision

We believe helping people should be as easy as discovering content online.

SwipeHelp removes barriers between those who need support and those willing to give, creating a platform where compassion can spread through simple actions and meaningful connections.

By making generosity more accessible, visible, and engaging, SwipeHelp aims to empower communities to support one another in real time.

🛠️ Future Roadmap

Planned features include:

AI-powered cause recommendations
Community fundraising groups
Recurring donations
Verification badges
Social sharing tools
Impact analytics
Volunteer matching
Mobile applications for Android and iOS
Corporate sponsorship programs
🌟 Mission

To make helping people as simple as a swipe.

SwipeHelp connects generosity with real-world needs, empowering individuals and communities to create meaningful impact one story, one contribution, and one swipe at a time.

💙 Discover a need. Make a difference. Change a life.

SwipeHelp.

## Running the app

Open `frontend/index.html` in a browser. The committed `frontend/js/config.js` points at the live Supabase project. To run in **demo mode** instead (sample requests, simulated sign-in, nothing saved), replace it with a copy of [frontend/js/config.example.js](frontend/js/config.example.js), whose values are empty.

## Connecting Supabase

The backend is a Supabase project: Postgres for data, Supabase Auth for accounts, Storage for documents and receipts, and Realtime for live updates. The security rules live in the database, so the browser only ever holds the public publishable (anon) key.

1. Create a project at [supabase.com](https://supabase.com).
2. In the dashboard, open **SQL Editor** and run every file in [supabase/migrations](supabase/migrations), oldest first. For sample requests on a development project, also run [supabase/seed.sql](supabase/seed.sql).
   With the Supabase CLI instead: `npx supabase login`, `npx supabase init`, `npx supabase link --project-ref <your-ref>`, then `npx supabase db push`.
3. In **Project Settings → API**, copy the Project URL and the publishable (anon) key into `frontend/js/config.js`. Never use the service_role or secret key there.
4. In **Authentication → URL Configuration**, set the Site URL to where the app is served and add it to **Redirect URLs**. Sign-up confirmations and password reset links come back to it.
5. For real use, connect your own email provider under **Authentication → Emails → SMTP Settings**. Supabase's built-in sender allows only a few emails an hour.

## Deploying

The app is plain files with no build step, so any static host can serve the `frontend` folder as it is. On Netlify: **Add new project → Import an existing project → GitHub**, pick this repository, set the branch to `main`, leave the build command empty and set the publish directory to `frontend`. Netlify republishes whenever `main` changes.

The live site is https://swipehelp.netlify.app. Add the site address to Supabase's Site URL and Redirect URLs (step 4 above).

The site can be installed as an app ([manifest.webmanifest](frontend/manifest.webmanifest)) and opens without a connection ([sw.js](frontend/sw.js) keeps a copy of the app's files, never data). If you move it to another address, change `og:url` and `og:image` in `index.html`: link previews need the full address. If you rename or add a script or stylesheet, update the list at the top of `sw.js` and raise its cache name (`swipehelp-v1` to `v2`).

### What is stored

| Table | Holds | Who can see it |
| --- | --- | --- |
| `profiles` | Name, role, Trust Team flag | The user; the Trust Team |
| `needs` | Requests, totals, checks, verification, paid-out date | Everyone, except rejected requests (the poster and Trust Team see those) |
| `need_details` | The poster's ID and who should be paid | The poster; the Trust Team |
| `contributions` | Each gift | The donor. Others see only "Ama M. · GH₵ 50", or "Anonymous" |
| `need_reviews`, `review_log` | Who decided each request, and every check and decision | The Trust Team |
| `payouts` | Who was paid, the reference and the receipt | The poster, the request's donors and the Trust Team |
| `need_updates` | The poster's thank-you notes after a payout | The poster, the request's donors and the Trust Team |
| `need_reports` | Reports that a request is a scam, a duplicate or offensive | The person who reported it; the Trust Team |
| `need_resubmissions` | Why a request was rejected and the poster's reply | The poster; the Trust Team |
| `notifications` | Messages for the bell: reviews, gifts, payouts, thank-yous and (for the Trust Team) reports. Written only by database triggers | The user it is for |
| `saved_needs`, `skipped_needs` | Each user's lists | The user |
| `copy_requests` | Requests for a redacted document | The user; the Trust Team |
| Storage `proofs` | Supporting documents and ID photos | The uploader; the Trust Team |
| Storage `receipts` | Payout receipts | The poster, the request's donors and the Trust Team |
| Storage `updates` | Photos with thank-you notes | The poster, the request's donors and the Trust Team |

Totals are recounted from the contributions by a trigger. Gifts go through the `contribute()` function, which refuses expired, rejected, paid-out, paused or fully funded requests and amounts above what is still needed. **Payments are simulated**: a contribution is recorded, but no money moves. A payment provider such as Paystack would confirm the charge before `contribute()` runs.

### Trust Team

Mark a reviewer by setting `is_trust_team` to true on their row in `profiles`. They then sign in to the review queue instead of the donor app: they tick the ID, document and payee checks, verify or reject requests, and record payouts with a receipt once a request is funded. Each decision and payout belongs to the reviewer who made it, and every step is kept in `review_log`.

Anyone signed in can report a request once. When three people have open reports on it, it is paused: it takes no gifts and leaves the **To pay out** list until it is dealt with. Reports appear under **Reported** in the review queue, with who sent them. Dismissing them reopens the request; removing it rejects it with a note its poster sees. A paused request can't be paid out until its reports are dealt with, and if a removed request is sent back for review, the reviewer sees the reports that removed it.

### Notifications

The bell in the top bar counts unread notifications and opens a list of them; opening it marks them read. Triggers in the database write them when a request is verified, rejected, paused, reopened, given to or paid out, when a request you gave to is paid out or sends a thank-you, and, for the Trust Team, when a request is reported. New ones arrive live through Realtime. Nothing is emailed yet.

## Tests

Run `npm install` once, then `npm test`.

- `npm run test:db` runs the migration in [PGlite](https://pglite.dev) (Postgres inside Node) and checks the security rules as visitors, users and the Trust Team.
- `npm run test:ui` opens the app in headless Chrome and checks swiping, keyboard access, filters, undo, payments, posting, reviewing, payouts and layout in demo mode, then Supabase mode against a stand-in client ([tests/fake-supabase.js](tests/fake-supabase.js)). It needs Chrome or Edge; set `CHROME_PATH` if yours is somewhere unusual.

Neither talks to a real Supabase project, so after connecting yours, try signing up, posting a need and contributing once by hand.
