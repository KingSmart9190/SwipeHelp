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

Open `frontend/index.html` in a browser. With no Supabase project set up, the app runs in **demo mode**: sample requests, simulated sign-in, and nothing is saved.

## Connecting Supabase

The backend is a Supabase project: Postgres for data, Supabase Auth for accounts, and Storage for supporting documents. The security rules live in the database, so the browser only ever holds the public anon key.

1. Create a project at [supabase.com](https://supabase.com).
2. In the dashboard, open **SQL Editor** and run [supabase/migrations/20261203000000_initial_schema.sql](supabase/migrations/20261203000000_initial_schema.sql). For sample requests on a development project, also run [supabase/seed.sql](supabase/seed.sql).
   With the Supabase CLI instead: `npx supabase login`, `npx supabase init`, `npx supabase link --project-ref <your-ref>`, then `npx supabase db push`.
3. In **Project Settings → API**, copy the Project URL and the anon (or publishable) key into [frontend/js/config.js](frontend/js/config.js). Never use the service_role or secret key there.
4. Serve the `frontend` folder over HTTP, for example `npx serve frontend`, and in **Authentication → URL Configuration** set the Site URL to that address. Confirmation emails link back to it.

### What is stored

| Table | Holds | Who can see it |
| --- | --- | --- |
| `profiles` | Name, role, Trust Team flag | The user; the Trust Team |
| `needs` | Requests, totals, verification | Everyone, except rejected requests |
| `contributions` | Each gift | The donor. Others see only "Ama M. · GH₵ 50" |
| `saved_needs`, `skipped_needs` | Each user's lists | The user |
| `copy_requests` | Requests for a redacted document | The user; the Trust Team |
| Storage `proofs` | Supporting documents | The uploader; the Trust Team |

Totals change only through the `contribute()` function, which refuses expired, rejected or fully funded requests and amounts above what is still needed. **Payments are simulated**: a contribution is recorded, but no money moves. A payment provider such as Paystack would confirm the charge before `contribute()` runs.

### Trust Team

Mark a reviewer by setting `is_trust_team` to true on their row in `profiles`. There is no review screen in the app yet, so verify requests in the **Table Editor**: on the `needs` row, set `verification_status` to `verified` or `rejected`, `verified_by`, and `verification_note`, which is shown on the card. Copy requests appear in `copy_requests`.

## Tests

Run `npm install` once, then `npm test`.

- `npm run test:db` runs the migration in [PGlite](https://pglite.dev) (Postgres inside Node) and checks the security rules as visitors, users and the Trust Team.
- `npm run test:ui` opens the app in headless Chrome and checks swiping, keyboard access, filters, undo, payments and layout in demo mode, then Supabase mode against a stand-in client ([tests/fake-supabase.js](tests/fake-supabase.js)). It needs Chrome or Edge; set `CHROME_PATH` if yours is somewhere unusual.

Neither talks to a real Supabase project, so after connecting yours, try signing up, posting a need and contributing once by hand.
