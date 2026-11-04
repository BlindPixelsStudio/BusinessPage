## Blind Pixels Studio Landing Page

This repo contains the Astro-based landing page for **Blind Pixels Studio**. It showcases accessibility-focused apps (like **See My Eyes**, **AI Board Game Rules**, and **Video Cursor Tracker**), along with donation and contact flows.

The apps shown on the homepage are driven by a JSON config file so you can add or update apps without touching layout code

---

## Tech Stack

- [Astro 5](https://astro.build/) (`output: "server"`)
- [@astrojs/react](https://docs.astro.build/en/guides/integrations-guide/react/)
- Tailwind 4 (via `@tailwindcss/vite`)
- Deployed on Vercel using [`@astrojs/vercel`](https://docs.astro.build/en/guides/integrations-guide/vercel/)
- Contact form email delivery via [Resend](https://resend.com/)
- Cursor Cane waitlist storage via [Supabase](https://supabase.com/) using `@supabase/supabase-js`
- Requires Node 24 for local development and deployment compatibility with Vercel's supported runtime

---

## Adding a New App to the Homepage

The app grid on the homepage is powered by `src/data/apps.json`. Each entry in that file becomes a card in the "Apps" section.

### 1. App config schema

Each app object in `src/data/apps.json` looks like this:

```jsonc
{
	"id": "see-my-eyes",              // URL-safe identifier, also used for anchors
	"title": "See My Eyes",           // Display name shown on the card
	"description": "Short summary...", // One- or two-sentence description
	"platform": "iOS",                // Label badge (e.g. "Web", "iOS", "Windows", "macOS")
	"comingSoon": false,               // true = show "Coming Soon" badge
	"primary": {
		"href": "/see-my-eyes",        // Primary action link (internal or external)
		"label": "Learn more"           // Primary button label
	},
	"secondary": {
		"href": "/privacy/see-my-eyes", // Secondary link (usually a privacy policy)
		"label": "Privacy Policy"        // Secondary link label
	}
}
```

How each field is used on the homepage (`src/pages/index.astro`):

- `title` — main heading on the card.
- `description` — body text under the title.
- `platform` — shown as a small badge (e.g. **Web**, **iOS**, **Windows**).
- `comingSoon: true` — renders a **"Coming Soon"** badge next to the platform. The buttons are still clickable; this is only a visual flag.
- `primary.href` + `primary.label` — main call-to-action button on the card. Opens in a new tab.
- `secondary.href` + `secondary.label` — secondary text link (usually pointing to an app-specific privacy page).

### 2. Add a new app entry

1. Open `src/data/apps.json`.
2. Add a new object to the array, following the existing format. For example:

```jsonc
{
	"id": "my-new-app",
	"title": "My New App",
	"description": "A short description of what this app does and who it's for.",
	"platform": "Web",
	"comingSoon": true,
	"primary": {
		"href": "/my-new-app",          // or an external URL like "https://example.com"
		"label": "Learn more"
	},
	"secondary": {
		"href": "/privacy/my-new-app",
		"label": "Privacy Policy"
	}
}
```

3. Ensure the JSON array remains valid:
	 - Commas between objects
	 - Matching braces and brackets

After you save the file and restart the dev server (if needed), the new app card will appear automatically on the homepage.

### 3. (Optional) Create an app detail page

If your `primary.href` points to an internal route (e.g. `/see-my-eyes`), create a corresponding Astro page:

1. Add a new file under `src/pages`, for example:
	 - `src/pages/my-new-app.astro`
2. Use one of the existing app pages as a template, such as:
	 - `src/pages/see-my-eyes.astro`
	 - `src/pages/video-cursor-tracker.astro`

Keep styles and layout consistent with the existing detail pages for a cohesive experience.

### 4. (Optional) Create an app-specific privacy policy page

If your `secondary.href` points to a path like `/privacy/my-new-app`, create:

1. A new file under `src/pages/privacy`:
	 - `src/pages/privacy/my-new-app.astro`
2. Use an existing app privacy page as a starting point:
	 - `src/pages/privacy/see-my-eyes.astro`
	 - `src/pages/privacy/rifframp.astro`
	 - `src/pages/privacy/video-cursor-tracker.astro`

Update:

- The app name in the heading and metadata.
- The "Last updated" date if needed.
- The content to accurately describe what data your app collects (if any), how it’s used, and user rights.

If your app collects **no** data and runs fully locally, keep the wording similar to **See My Eyes** or **Video Cursor Tracker**. If it calls external APIs or stores user data, mirror the more detailed structure from **RiffRamp**.

### 5. Testing your changes locally

From the project root:

```bash
npm install    # only needed once
npm run dev    # start Astro dev server
```

Then open the printed localhost URL (typically `http://localhost:4321`) and:

- Confirm the new app appears in the app grid.
- Click the primary button to verify the detail page or external link.
- Click the secondary link to verify the privacy page (if configured).

For a production-style check:

```bash
npm run build
npm run preview
```

This builds the site and serves the production output locally.

---

## Environment Variables (Contact Form)

The contact form uses [Resend](https://resend.com/) to send emails. Configure these in your `.env` file (not committed to git):

```bash
RESEND_API_KEY=your_resend_api_key_here
CONTACT_FROM_EMAIL=no-reply@feedback.blindpixelsstudio.com
```

On Vercel, set the same variables under **Project → Settings → Environment Variables**.

## Cursor Cane Waitlist

The Cursor Cane waitlist requires a Supabase project:

1. Create a Supabase project and run `database/cursor-cane-waitlist.sql` in its SQL Editor.
2. Copy the variables from `.env.example` into your local `.env` file and set them in Vercel's environment variables:
   - `SUPABASE_URL`: the project's API URL, not a PostgreSQL connection string.
   - `SUPABASE_KEY`: a server-only secret API key from the project's API Keys settings (`sb_secret_...`). A legacy `service_role` key also works as this variable's value. Do not use a publishable/anon key.
   - `RESEND_API_KEY`: the existing Resend email API key.
   - `WAITLIST_FROM_EMAIL`: a sender on a domain verified in Resend. If omitted, `CONTACT_FROM_EMAIL` is used. There is no test-sender fallback.
3. Deploy the site. Waitlist submissions are stored with a unique email constraint; repeated signups receive an already-on-the-list response.

The database also enforces one signup per Gmail inbox: `first.last+tag@gmail.com`,
`firstlast@gmail.com`, and `firstlast@googlemail.com` are treated as duplicates.
The submitted address is still stored (after trimming and lowercasing) for delivery.
Plus tags and dots are not removed for other providers or custom domains.
This does not verify mailbox ownership. A receipt is sent immediately through Resend,
without a confirmation/verification step. It includes the currently available Live/Beta
apps from `src/data/apps.json`, HTML and plain-text content, and an unsubscribe button.
No general newsletter subscription is created. The signup form discloses these emails.
The styled email is in `src/emails/cursor-cane-welcome.html`. Open it with a VS Code
HTML preview extension (such as Live Preview), or directly in a browser; no server or
credentials are needed to view its layout. The app entries between `<!-- apps:start -->`
and `<!-- apps:end -->` are preview samples, replaced from `src/data/apps.json` when
sending. Keep those markers and `{{unsubscribeUrl}}` intact; the latter is replaced
with the recipient's private unsubscribe link. It is not usable in the static preview.
The plain-text version remains in `src/lib/server/waitlist-email.ts`.
The HTML uses the site's navy/cyan palette, high-contrast system typography, a hidden
inbox preheader, responsive spacing, and presentation tables with Outlook width
fallbacks. Critical styles are inline; no external fonts, images, JavaScript, or
animation are required. If editing app card styles, update the matching generated
card markup in `src/lib/server/waitlist-email.ts` as well. Browser previews are not
a substitute for delivery tests in Gmail, Apple Mail, and Outlook; client dark-mode
color overrides and Word-based Outlook rendering can differ.
Email links always use `https://blindpixelsstudio.com`, including unsubscribe links;
no separate site URL variable is needed and the incoming request's host is not used.
Local/preview signups also produce production links, so the public unsubscribe routes
must be deployed against the same database before sending real emails.

For an existing table, rerun `database/cursor-cane-waitlist.sql` to add the inbox
unique index. If existing rows represent the same inbox, index creation fails
without deleting any signups. Review those rows, choose which address to retain,
and rerun the script. Do not remove RLS or grant access to browser roles.

The script also adds a random unsubscribe token, receipt timestamp, and unsubscribe
timestamp, and grants the server role SELECT/UPDATE access. Apply it **before**
deploying this email flow. It preserves existing addresses and does not send emails
to old signups automatically.

Missing email configuration prevents a new signup before it is saved. If sending
fails after saving, the form explicitly says the signup was saved and offers a retry
with the same address. Pending receipts can be retried; sent receipts and Gmail
aliases do not trigger another email. Resend idempotency keys protect simultaneous
retries for 24 hours. An accepted email may still bounce or go to spam; HTTP success
does not guarantee inbox delivery. There is no background retry worker. If a
receipt status update fails after provider acceptance, check Resend delivery logs
before retrying beyond its 24-hour idempotency window.

Unsubscribe links open `/cursor-cane/unsubscribe`, which does not change subscription
state on GET (email link scanners must not unsubscribe people). The page provides
a native POST form with no login. List-Unsubscribe headers point to
`POST /api/cursor-cane/unsubscribe?token=...` for RFC 8058 one-click unsubscribe.
Keep tokens private; they authorize unsubscribe without exposing the email in the URL.
Unsubscribing retains the row as a suppression record and prevents re-enrollment
through this form, including Gmail aliases. Contact support to deliberately rejoin
or request deletion. **Any future launch-email sender must filter
`unsubscribed_at IS NULL`**, reuse the unsubscribe links/headers, and honor provider
bounces/complaints. No launch campaign sender is implemented here.

Disable open/click tracking for this sender in Resend if you do not want that
provider-level tracking. Review sender identity, mailing address, consent, and
local email requirements before launch, since the receipt includes app promotions.
The email currently omits a postal address; commercial-email rules (including
US CAN-SPAM where applicable) may require a valid physical mailing address.

Database operations live in the server-only DataAccess module at
`src/lib/server/data-access.ts`. The API route validates requests and maps its results
to HTTP responses; it does not connect to the database directly. The Supabase client
does not persist auth sessions or refresh tokens.

Never prefix the secret variable with `PUBLIC_` or import the DataAccess module into
client-side scripts. Row Level Security is enabled with no public policies, and
anonymous/authenticated browser clients have no access to the waitlist table.
The server's secret key uses the `service_role` database role.

This replaces the previous Neon connection; `DATABASE_URL` is no longer used.
If you already collected signups in Neon, export/import those rows into Supabase
before switching production traffic. The setup script does not migrate existing data.

The API returns an error when the database is not configured or available; it does not report a signup as successful unless the insert completes.

Run `npm run test:waitlist` to test the route and DataAccess layer against a local
mock of Supabase's HTTP API backed by PGlite's embedded PostgreSQL engine and a
mock Resend endpoint (no cloud credentials, real recipients, or live database required).

The landing page includes a nine-second looping SVG proximity demo in
`src/components/CursorCaneDemo.astro`. It uses no animation library or image download,
provides a pause/play control, and shows a static preview when reduced motion is enabled.
The demo uses 4px, square-cornered cyan element outlines that appear and disappear
instantaneously when the cursor enters or leaves their proximity range, without fading.
The cursor also passes over underlined web links, including an example HTTPS URL,
to demonstrate that links receive the same highlighting as buttons.

---

## Deployment Notes (Vercel)

The project is configured for Vercel using the official Astro adapter:

```js
import { defineConfig } from 'astro/config';
import vercel from '@astrojs/vercel';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
	output: 'server',
	adapter: vercel(),
	integrations: [react()],
	vite: {
		plugins: [tailwindcss()],
	},
});
```

Vercel project settings:

- Framework preset: **Astro**
- Build command: default (`npm run build`)
- Output directory override: **disabled** (Vercel auto-detects `.vercel/output`)

Pushing to the `main` branch will trigger a new deployment.

---

## Summary

To add or update apps on the homepage, you generally only need to:

1. Edit `src/data/apps.json` and add/update an app object.
2. Optionally create:
	 - A detail page under `src/pages/<id>.astro`.
	 - A privacy policy under `src/pages/privacy/<id>.astro`.
3. Run the dev server locally to verify.
4. Commit and push your changes to deploy.

This keeps the marketing layout stable while letting you iterate quickly on the app catalog and copy.
