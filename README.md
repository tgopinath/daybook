# MyDiary — Personal AI Dashboard

One workspace for tasks, goals, reminders, calendar, habits, notes and personal information, with an AI assistant that understands all of it.

- **Frontend:** Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS v4 · Radix primitives · Lucide · Framer Motion · dnd-kit · Recharts · TipTap
- **Backend:** Next.js route handlers (REST) · PostgreSQL · Prisma 6 · Zod validation
- **Auth:** email + password (bcrypt), HTTP-only session cookie, hashed session tokens stored in Postgres
- **AI:** Anthropic Claude (default) or OpenAI, server-side only, with tool calling and a confirm-before-write flow
- **Notifications:** Web Notifications + service worker + Web Push (VAPID), fired by a server-side dispatcher

## Quick start

Requirements: Node.js 20+ (tested on 24).

```bash
npm install
cp .env.example .env          # then fill in the secrets (see below)
npm run db:local              # starts a local Postgres (Prisma dev server); leave it running
npm run db:migrate            # applies migrations in prisma/migrations
npm run db:seed               # optional: creates a local account with sample data
npm run dev                   # http://localhost:3300
```

`npm run db:local` runs Prisma's embedded local Postgres, so you don't need to install anything. It prints a `postgres://` URL. Use it for both `DATABASE_URL` (keep `&connection_limit=1&pgbouncer=true` on the end) and `DIRECT_URL`. Any regular PostgreSQL 14+ works too. Just point both URLs at it and drop the `pgbouncer` parameter unless you use a pooler.

The seed creates a local-only demo account. Its credentials are in [`prisma/seed.ts`](prisma/seed.ts). You can also sign up from the UI (new accounts start empty unless you tick "Add sample data"), sign in with Google once it's configured, or choose **Explore the demo** on the sign-in screen.

## Google sign-in

MyDiary uses Google's OAuth 2.0 authorization-code flow on the server, with PKCE, `state` and `nonce` (`src/lib/google.ts`, `src/app/api/auth/google/`). The browser never handles tokens or the client secret: the callback exchanges the code, verifies the ID token's signature (Google's published keys), issuer, audience, expiry, nonce and verified email, then signs the person in with the same session cookie as email sign-in.

Accounts:
- **First Google sign-in** creates an account (no password; one can be added later in Settings → Profile).
- **Returning Google users** are matched by their Google account ID, even if their Gmail address changed.
- **Existing email/password accounts** with the same verified email get Google linked to them, and their password keeps working.

Setup:
1. In [Google Cloud Console](https://console.cloud.google.com/apis/credentials), create (or pick) a project and configure the **OAuth consent screen**: app name *MyDiary*, support email, scopes `openid`, `email` and `profile`. While it's in *Testing*, add your Google accounts as test users.
2. Create credentials → **OAuth client ID** → *Web application*.
3. Add the **authorised redirect URIs**, one per environment:
   - `http://localhost:3300/api/auth/google/callback`
   - `https://<your-domain>/api/auth/google/callback`
4. Put the client ID and secret in `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, set `APP_URL` in production, and restart the server.

## WhatsApp reminders

Reminders can also arrive as WhatsApp messages, sent through Meta's WhatsApp Cloud API (`src/lib/whatsapp.ts`). Each person adds their number in **Settings → Notifications → WhatsApp reminders**. MyDiary sends a 6-digit code on WhatsApp to confirm the number is theirs (10-minute expiry, 5 attempts), and only then sends reminders. They can turn it off, send a test, change or remove the number at any time. Only reminders are sent (not other alerts), at most 40 per person per day; demo accounts can't use it.

WhatsApp only allows businesses to start conversations with **pre-approved templates**, and Meta charges per message for utility and authentication templates (see Meta's pricing for your country).

Setup:
1. Create a Meta app at [developers.facebook.com](https://developers.facebook.com/apps) → *Create app* → use case **Connect with customers through WhatsApp**, and link or create a **Meta Business portfolio**.
2. In the app, open **WhatsApp → API Setup**. For testing, Meta gives you a test sender number and lets you message up to 5 verified recipient numbers. For real use, add your own phone number (one not already used on the WhatsApp app) and complete **business verification** in Business Settings.
3. Create two message templates in **WhatsApp Manager → Message templates**, language *English* (`en`):
   - `mydiary_reminder`: category **Utility**, body `Reminder: {{1}} ({{2}}). Open MyDiary to snooze or mark it done.`, with sample values like *Pay electricity bill* and *Due 6:00 PM*.
   - `mydiary_verify`: category **Authentication**, code delivery **Copy code**. The body text is fixed by Meta (*"{{1}} is your verification code."*).
   Wait until both show **Active / Approved**.
4. Create a permanent token: **Business Settings → Users → System users** → add a system user (Admin) → **Assign assets** (your app and WhatsApp account) → **Generate token** with `whatsapp_business_messaging` and `whatsapp_business_management`. (The temporary token on the API Setup page expires after 24 hours.)
5. Set `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID` (shown on the API Setup page) in your environment, then redeploy.

## Explore the demo

The sign-in screen has a secondary **Explore the demo** link. The demo never starts by itself. Choosing it creates a throwaway sample account (Alex Rivera, from `seedDemoData`) under a reserved email domain, with no password. It's kept apart from every real account, so nothing done in the demo touches real data. A banner with **Exit demo** shows on every screen; exiting (or signing out) deletes the sample account, and any left behind are removed after 6 hours.

### Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` / `DIRECT_URL` | yes | PostgreSQL connection (pooled / direct for migrations) |
| `AUTH_SECRET` | yes | HMAC secret for session-token hashing |
| `VAULT_ENCRYPTION_KEY` | yes | 32-byte base64 key for AES-256-GCM encryption of Personal Information fields. **If you lose it, vault data can't be recovered.** |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | for push | Web Push keys. Generate them with `npm run vapid` |
| `AI_PROVIDER` | no | `anthropic` (default) or `openai` |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | for AI | Without a key, AI surfaces say so and stay disabled. Responses are never faked. |
| `AI_MODEL` | no | Model override (defaults: `claude-sonnet-5` / `gpt-4.1`) |
| `STORAGE_DIR` | no | Private folder for task attachments (default `./storage`) |
| `CRON_SECRET` | no | Bearer token for calling `/api/cron/dispatch` from an external scheduler |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | for Google sign-in | OAuth 2.0 web client. Without them the "Continue with Google" button shows as unavailable. Also used for Google Calendar two-way sync (enable the Calendar API) |
| `MICROSOFT_CLIENT_ID` / `MICROSOFT_CLIENT_SECRET` / `MICROSOFT_TENANT` | for Outlook sync | Microsoft Entra app for Outlook two-way calendar sync. Tenant defaults to `common` |
| `WHATSAPP_TOKEN` / `WHATSAPP_PHONE_NUMBER_ID` | for WhatsApp reminders | Meta WhatsApp Cloud API credentials. Without them WhatsApp shows as unavailable in Settings |
| `WHATSAPP_REMINDER_TEMPLATE` / `WHATSAPP_VERIFY_TEMPLATE` / `WHATSAPP_TEMPLATE_LANG` | no | Approved template names (defaults `mydiary_reminder`, `mydiary_verify`, `en`) |
| `APP_URL` | recommended in production | Public base URL (no trailing slash); the Google redirect URI is `APP_URL/api/auth/google/callback` |

Generate secrets:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"   # AUTH_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"      # VAULT_ENCRYPTION_KEY
npm run vapid                                                                     # VAPID keys
```

## Demo mode (no database)

Without `DATABASE_URL` MyDiary runs as a demo-only preview (this is how the public portfolio deployment runs):

- The data lives in an in-memory Postgres ([PGlite](https://pglite.dev), schema from `prisma/migrations`) inside the server process.
- Every browser gets its own fictional sample account (Alex Rivera, from `seedDemoData`), so visitors never see each other's changes. Accounts are removed after 6 hours, and everything resets when the server restarts. Serverless hosts run several instances, each with its own database, so a `pad_demo` cookie names the account and any instance rebuilds it with fresh sample data when it first sees the browser (changes made on one instance may not show on another).
- The sign-in screen explains that accounts aren't available and offers **Explore the demo**; nothing starts automatically. To skip the sign-in screen (for example from the portfolio), link straight to `/api/demo/start`.
- AI stays off unless `ANTHROPIC_API_KEY` (or `OPENAI_API_KEY`) is set; the per-user and per-server rate limits still apply.
- No Web Push, no scheduled dispatcher, no cron, no file attachments.
- `AUTH_SECRET` and `VAULT_ENCRYPTION_KEY` fall back to random per-process values.

Run it locally with `DATABASE_URL= npm run dev`. Set `DATABASE_URL` (and the other variables above) for the full app.

## Phone apps

Inside the Android app (Capacitor shell) the page uses Material Design 3 and inside the iPhone app (MyDiary-iOS; older builds send Daybook-iOS) Apple's HIG, via the Kolam M3 and iOS kits loaded in `src/app/layout.tsx` (`src/components/layout/native-looks.tsx`). Browsers keep the web look; preview with `?app=android` or `?app=ios`.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Dev server on port 3300 |
| `npm run build` / `npm start` | Production build / server |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest unit tests |
| `npm run db:local` | Local Postgres via `prisma dev` |
| `npm run db:migrate` | Create/apply migrations in development |
| `npm run db:deploy` | Apply migrations in production |
| `npm run db:seed` | Demo account + sample data |
| `npm run db:studio` | Prisma Studio |

## Architecture

```
prisma/
  schema.prisma          data model (users, tasks, subtasks, goals, milestones, reminders,
                         calendar events, habits + entries, notes + tags, categories, projects,
                         notifications, attachments, settings, vault, AI conversations/messages)
  migrations/            SQL migrations (applied on deploy)
  pending-migrations/    written but not applied yet (see its README)
  seed.ts                demo account
src/
  middleware.ts          redirects signed-out visitors to /login
  instrumentation.ts     starts the reminder/notification dispatcher (Node runtime)
  lib/
    api.ts               route() wrapper: auth, same-origin check, Zod → JSON errors
    auth.ts              sessions, password hashing, throttling
    crypto.ts            AES-256-GCM helpers for the vault
    time.ts              timezone-aware day math
    recurrence.ts        next-occurrence math for reminders, tasks and events
    notify.ts, push.ts   in-app notifications + Web Push
    dispatcher.ts        fires due reminders, overdue alerts, calendar alerts
    ai/                  provider abstraction, tools, context builder, quick-capture parser
  app/
    (auth)/              login, signup
    (app)/               overview, tasks, goals, calendar, reminders, habits, notes, vault,
                         assistant, planner, insights, archive, trash, settings
    api/                 REST endpoints, one folder per resource
  components/
    ui/                  design-system primitives (button, input, dialog, menu, toast, confirm…)
    layout/              sidebar, top bar, mobile navigation, app shell + shortcuts
    <module>/            feature components
public/sw.js             service worker for push notifications
docs/CONVENTIONS.md      API and UI conventions used across modules
```

### Data and security

- Every user-owned row has a `userId` foreign key with `ON DELETE CASCADE`, plus indexes on the common query paths. Every query is scoped to the signed-in user.
- Sessions use random 256-bit tokens. Only an HMAC of each token is stored. The cookie is `HttpOnly`, `SameSite=Lax`, and `Secure` in production.
- State-changing requests are rejected when the `Origin` header doesn't match the host.
- Personal Information fields are encrypted at rest with AES-256-GCM. Only the title and category stay readable, so they can be searched. The vault refuses values that look like passwords, card numbers, bank details or API secrets.
- Attachments are stored outside `public/` and are only served through an authenticated route.
- Deleting is soft first (Recently Deleted, with Undo); permanent deletion asks for confirmation. Settings → Data has full export/import, removal of sample data, and account deletion.
- In transit: serve the app over HTTPS in production (TLS termination at your host or proxy).

### Notifications

The server dispatcher (`src/lib/dispatcher.ts`) runs every 30 seconds inside the Node server, via `instrumentation.ts`. It turns due reminders, overdue tasks and upcoming calendar events into in-app notifications and sends them by Web Push to every device that allowed notifications, so they arrive even when the tab is closed. On serverless hosts, where there's no long-lived process, call `POST /api/cron/dispatch` every minute with `Authorization: Bearer $CRON_SECRET` (for example from Vercel Cron).

### AI assistant

`/api/ai/chat` sends the conversation and a compact snapshot of the user's data to the configured model with tool definitions:

- **Read-only tools** (overview, search, schedule, week summary) run automatically.
- **Write tools** (create a task, reminder, event or note, update or complete a task, break a goal into tasks) are never executed directly. They come back as confirmation cards, and the change happens only after the user confirms (optionally after editing the fields).

Quick Capture (⌘K) parses input locally with `chrono-node` ("Basic parsing") and can upgrade the parse with the model ("Parsed by AI"). Recurring or ambiguous entries always show a preview before saving.

Quick Capture also understands **Tamil and Tanglish** dates and times without AI (`src/lib/ai/tamil.ts`): a pre-processing layer rewrites phrases like *naalai kaalai 9 mani*, *இன்று மாலை 6 மணிக்கு*, *aduththa vaaram*, *velli kizhamai*, *ovvoru maasam 5 thethi* or *3 naal kalichu* into English that chrono already parses, and leaves the rest of the words as the title. Common spellings are folded together (naalaikku / nalaiku / naalaiku). Words that double as nouns (*velli* = silver, *malai* = hill, *Mani* the name) only count next to another date or time word.

### Bills & renewals (life-admin templates)

Tasks → **Bills & renewals** (or New → *Bill or renewal*, or `/tasks?templates=1`) opens a gallery of ready-made recurring tasks for Indian households: EB bill, water tax, property tax, LIC premium, vehicle insurance, FC / permit, PUC, gas cylinder booking, school fees, rent, credit card bill, mobile / DTH recharge, income tax filing (31 July) and FD maturity (`src/lib/life-admin.ts`). Each comes with a default repeat (including every 2, 3 or 6 months, stored as `Task.recurrenceRule = "every N months"`) and a lead-time reminder at 09:00. The person sets the date and amount (`Task.amount`, minor units of their currency), and can save the reference number to the vault or link an existing vault entry (`Task.vaultItemId`). The vault's usual rules apply: passwords, PINs and card numbers are refused, and the credit-card template doesn't offer a vault entry at all.

### Focus timer

Any open task's menu (and the task dialog) has **Start focus**: a Pomodoro session, 25 / 5 by default, adjustable from 5–120 minutes of focus and 1–30 of break. A `FocusSession` row stores the end time, not a ticking counter, so the floating timer survives reloads, background tabs and closed apps. When it reaches zero with the app open, the app finishes it, chimes and offers the break; otherwise the dispatcher finishes it and sends an in-app notification plus Web Push (never WhatsApp). Focused minutes are added to `Task.focusMinutes`; **Insights → Focus time** charts them per day for the last 7 days.

### Voice capture

Quick capture has a mic button (and **New → Speak it…**, or the *Speak a task* home-screen shortcut). It uses the browser's Web Speech API (`src/lib/speech.ts`): Chrome, Edge and Safari turn speech into text with their own speech service (in Chrome that's Google), and My Diary only gets the text. The transcript goes through the same parser as typing, including Tamil and Tanglish (switch the voice language with the **EN / த** button). With AI on, it's parsed by the model straight away; nothing is saved until you press Save or Enter. Firefox has no speech recognition, so the mic shows as unavailable there.

### Calendar sync (ICS)

Calendar → the ⇄ button opens **Sync with other calendars** (`src/components/calendar/sync-dialog.tsx`):

- **Subscribe link**: a secret `https://…/api/ics/<token>.ics` feed of every event (repeating ones as `RRULE`s) for Google Calendar (*Other calendars → From URL*), Outlook (*Subscribe from web*) or Apple Calendar. No OAuth. It's read-only and those apps refresh it on their own schedule (often every few hours). You can make a new link (the old one stops working) or turn it off. Needs the `ShareLink` table (see *Pending migrations*).
- **Download .ics**: `GET /api/calendar/export`.
- **Import .ics**: `POST /api/calendar/import` with the file's text (2 MB, 1,000 events). Timezones in the file are respected; floating times use yours. Events already here with the same title, start and end are skipped. Repeats the app can't store (every 2 weeks, an end date, several weekdays) are imported once and counted in the toast.

Building and parsing is in `src/lib/ics.ts` (tests in `ics.test.ts`).

### Two-way calendar sync (Google Calendar, Outlook)

The same dialog has **Two-way sync**: connect Google Calendar or Outlook (Microsoft 365 / Outlook.com) with OAuth and changes go both ways (`src/lib/calendar-sync/`, `/api/calendar/connections/*`).

- OAuth: authorization code + PKCE, `access_type=offline` (Google) / `offline_access` (Microsoft). The refresh token and access token are stored AES-GCM encrypted in `CalendarConnection` (needs `VAULT_ENCRYPTION_KEY`).
- Each run pulls remote changes since the last sync token (Google `nextSyncToken`, Graph `calendarView/delta` link; an expired token restarts a full sync), then pushes local creates, edits and deletes. `CalendarEventLink` maps a local event to the remote id with the remote etag/changeKey and the local `updatedAt` at the last sync, so only real changes move and our own writes don't bounce back. If both sides changed an event, the newest edit wins.
- Covers the main calendar from 30 days ago onwards (Outlook: up to ~13 months ahead). Daily/weekly/monthly/yearly repeats sync as a series; changes to a single occurrence don't. Outlook occurrences of series created there come in as single events.
- Runs when the Calendar page opens (if older than 2 minutes), on **Sync now**, and from the dispatcher every 10 minutes per connection (`syncDueConnections`, so on serverless it rides on the `/api/cron/dispatch` schedule).
- Server setup — Google: the existing `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, plus enable the **Google Calendar API** and add the `…/auth/calendar.events` scope to the consent screen (a sensitive scope: Google's verification is needed before people outside your test users can connect). Microsoft: register an app in Microsoft Entra ID (Web platform, delegated `Calendars.ReadWrite`, `User.Read`, `offline_access`) and set `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` and optionally `MICROSOFT_TENANT` (default `common`). Redirect URI for both: `<APP_URL>/api/calendar/connections/callback`. Unconfigured providers show "Not set up on this server yet" with what's missing.
- Tests: `src/lib/calendar-sync/sync.test.ts` (mapping, OAuth URLs, token refresh, paging, and the engine against a fake remote on an in-memory Postgres). Needs the pending migration `20261216090000_teams_calendar_sync`.

### Shared lists (read-only links)

Tasks → **Share** makes a read-only link to a snapshot of a list: a project, Today, Upcoming or all open tasks (`src/lib/list-snapshot.ts`, `/api/share-links`, public page `src/app/s/[token]/page.tsx`). The snapshot holds titles, due dates, priority and subtasks only (no descriptions, tags, notes or files), and the page is `noindex`. **Update copy** refreshes it under the same link; **Stop sharing** deletes it. Tokens are 256-bit random values: the database keeps a SHA-256 for lookups and an AES-GCM copy (with `VAULT_ENCRYPTION_KEY`) so you can copy the link again.

These links are read-only snapshots. For lists other people edit with you, see *Shared lists and teams*. Needs the `ShareLink` table.

### Shared lists and teams

**Shared** (sidebar, `/shared`) turns one of your projects into a list other accounts can edit (`src/lib/collab.ts`, `/api/shared-lists`, `/api/teams`, `/api/invites`).

- **Invite** makes a join link (can edit / can view, one person or up to 25, expires in 14 days), emailed too when `RESEND_API_KEY` is set. The person opens `/invite/<token>`, signs in (or signs up) and joins. Owners change roles, remove people and cancel invites; members can leave.
- **Teams** group people (a household, a crew). Share a list with a team and everyone in it can open it with their team role.
- In a list (`/shared/<id>`) people add tasks, set due dates, assign them to anyone in the list, tick them off ("done by …") and delete them (they go to the owner's Recently Deleted). The page refreshes every 10 seconds; assigning someone sends them a notification.
- Tasks stay owned by the list owner (they keep showing in the owner's own Tasks views). Every request checks access in `requireList` / `requireTeam`; lists you can't open answer 404.
- Only new tables (`Team`, `TeamMember`, `SharedList`, `SharedListMember`, `ShareInvite`, `TaskAssignment`), from the pending migration `20261216090000_teams_calendar_sync`; until it's applied the page says so. Not available in the demo. Tests: `src/lib/collab.test.ts`.

### Place reminders

Reminders → **Places**: "remind me when I'm near…" with a place from *Where I am* or pasted coordinates / a Google or Apple Maps link, a radius (100 m–2 km), once or every arrival (`src/lib/places.ts`, `src/components/places/`). `PlaceWatcher` watches the position with the Geolocation API **only while My Diary is open**, and only once location is already allowed, so opening the app never prompts. On arrival it shows a toast and a system notification; it re-arms after you leave the area. It also checks once the moment you come back to the app (unlocking the phone, switching back to it), since phones pause watching while a web app is hidden; desktop browsers keep watching in a background tab. True background geofencing isn't possible for a web app or PWA: there's no geofencing API, service workers can't read the location, and mobile browsers stop location updates when the app is hidden. These are saved on the device (localStorage), not on the server, so the page says so plainly.

### Today view and home-screen shortcuts

`/today` is a compact page without the sidebar or tab bar, meant for pinning to a home screen or a small window: today's tasks (tick them off), today's events, and one-tap Capture, Speak and Focus. `public/manifest.webmanifest` adds app shortcuts (long-press the installed app icon on Android, right-click it on desktop): **Today**, **Quick capture**, **Speak a task** and **Start focus** (`/today?do=capture|voice|focus`, handled by `src/components/layout/launch-actions.tsx`). 

**Widget (Windows 11):** the manifest declares a **Today** widget (`widgets` entry, Adaptive Card template `public/widgets/today-template.json`, data from `GET /api/widgets/today`). With the app installed from Edge on Windows 11, it can be added to the Widgets board; the service worker (`public/sw.js`) renders it on install/resume, on **Refresh**, by periodic background sync, and after you change tasks or events. **Open Today** opens `/today`. Android and iOS don't offer home-screen widgets to web apps, and a Wear OS app needs a native build; on a watch paired with an Android phone, My Diary's push notifications (reminders, due tasks) show up like any phone notification.

### Pending migrations

`scripts/vercel-build.mjs` applies `prisma/migrations` on every Vercel build, so new migrations that shouldn't go live yet wait in `prisma/pending-migrations/` (see its README). Waiting now: `20261216090000_teams_calendar_sync` (new tables only, for shared lists, teams and two-way calendar sync). `20261215090000_share_links` (the `ShareLink` table) was applied on 16 Dec 2026.

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| ⌘K / Ctrl+K | Quick capture |
| / | Search |
| N | New task |
| ⌘. | Toggle AI panel |
| ⌘\ | Collapse sidebar |
| G then O/T/G/C/R/H/N/A/P/I/S | Go to Overview / Tasks / Goals / Calendar / Reminders / Habits / Notes / Assistant / Planner / Insights / Settings |

## Deployment

1. Provision PostgreSQL and set `DATABASE_URL` / `DIRECT_URL`.
2. Set all secrets from the table above in your host's environment. Never commit `.env`.
3. `npm ci && npm run db:deploy && npm run build && npm start`. Use any Node host; a long-running process keeps the dispatcher alive.
4. On serverless, schedule `/api/cron/dispatch` every minute and point `STORAGE_DIR` at a persistent volume, or swap the attachment storage for an object store.

## Not included (yet)

- Email delivery of notifications. The setting is shown as unavailable instead of pretending to work.
- Password reset by email (needs email delivery). Google sign-in is the recovery path for linked accounts.
- Languages other than English (Quick capture also reads Tamil and Tanglish dates).
- Location reminders while the app is closed (no web platform API for background geofencing).
- Android/iOS home-screen widgets and a Wear OS app (these need a native app; Windows 11 gets a widget).
