# ClassPoll — 2025 BAM (Cloudflare Pages + Supabase)

A simple, mobile-friendly classroom polls and sign-ups site for **2025 BAM**, ready to deploy on **Cloudflare Pages** with **Supabase** (PostgreSQL) storing all accounts, polls, responses, and sessions.

---

## Key Features

- **59 named students preloaded** (`927625BAM001` – `927625BAM401`) + separate admins:
  - `BAM057` (or `927625BAM057`) — **SURYA V M** (admin + included in poll totals)
  - `ELANKEERTHANA` — separate admin (not included in poll totals)
- **Mandatory password change on first login:**
  - Students & admins sign in the first time using their Register Number / Admin ID as both username and password.
  - Immediately after signing in, they are **required** to set a new personal password (6+ characters, different from their ID) before accessing any poll — enforced on both the UI and the server API (`403 PASSWORD_CHANGE_REQUIRED`).
- **Stay signed in:** 365-day sliding `HttpOnly` session cookie so users don't have to log in again on their device.
- **Separate Polled & Unpolled lists visible to everyone** on every poll (searchable by Register Number or Name, plus **Copy unpolled list**). Admins also see each student's chosen option, breakdown chart, and **Export CSV**.
- **Atomic slot limits:** Uses a PostgreSQL row-locked RPC function (`submit_poll_response`) in Supabase so capped sign-up slots can never be overbooked.

---

## Step 1: Set Up Supabase Database

1. Create a free project at [supabase.com](https://supabase.com/).
2. Open **SQL Editor → New query**.
3. Copy the entire contents of [supabase/schema.sql](supabase/schema.sql), paste it in, and click **Run**.
4. Verify the output shows:
   - `total_roster_students`: **59**
   - `total_admins`: **2**
   - `total_accounts`: **60**
5. Go to **Project Settings → API** and copy:
   - **Project URL** (`SUPABASE_URL`, e.g. `https://xxxx.supabase.co`)
   - **`service_role` secret key** (`SUPABASE_SERVICE_ROLE_KEY`) — **keep this secret!** It is only used server-side inside Cloudflare Pages Functions and is never sent to the browser.

*(Row Level Security is enabled on all 5 tables with zero public policies, so nobody can query your database with a public key.)*

---

## Step 2: Deploy to Cloudflare Pages

1. Go to [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages → Create → Pages → Connect to Git**.
2. Select your GitHub repository: `Suryamuruganvijayalakshmi/POLL` (branch: `main`).
3. Build settings:
   - **Framework preset:** `None`
   - **Build command:** *(leave empty)*
   - **Build output directory:** `public`
4. Open **Settings → Variables and Secrets** and add **as encrypted Secrets**:
   - `SUPABASE_URL` = your Supabase Project URL
   - `SUPABASE_SERVICE_ROLE_KEY` = your Supabase `service_role` key
   - *(Optional)* `SESSION_TTL_DAYS` = `365`
5. Click **Save and Deploy**. Cloudflare automatically serves `public/` and runs `functions/api/[[path]].js` for all `/api/*` requests!
6. Open your `*.pages.dev` URL and check `https://your-site.pages.dev/api/health` — it should return `{"ok":true,"mode":"cloudflare-supabase","className":"2025 BAM","totalStudents":59}`.

---

## Login & Password Reset Guide

| Account | First-Time Login ID | First-Time Password | Next Step |
| --- | --- | --- | --- |
| Students | `927625BAM001` … `927625BAM401` | Same as Register Number | **Mandatory** new password screen |
| Admin (Student) | `BAM057` or `927625BAM057` | Same as ID | **Mandatory** new password screen |
| Admin (Faculty) | `ELANKEERTHANA` | `ELANKEERTHANA` | **Mandatory** new password screen |

- If someone forgets their changed password, an admin opens **Students → Reset PW**. That clears their password hash, signs them out of old sessions, and requires them to log in with their Register Number and set a new password again.
- Blank register numbers (`927625BAM023`, `927625BAM047`, `927625BAM054`) were excluded from the active count and can be added anytime under **Students → Add student** or **Bulk import**.

---

## Project Structure

```text
e:\POLL\
├── supabase/
│   └── schema.sql            # Full Postgres schema, RLS, atomic RPC, 59-student seed
├── functions/
│   └── api/
│       └── [[path]].js       # Cloudflare Pages Functions API (Web Crypto PBKDF2 + Supabase)
├── wrangler.toml             # Cloudflare Pages configuration
├── public/
│   ├── index.html            # Mobile-first app shell
│   ├── styles.css            # Responsive UI styling
│   ├── app.js                # Frontend + mandatory password change screen
│   ├── demo-adapter.js       # Browser-only preview fallback (no server)
│   └── _headers              # Cloudflare Pages CSP & security headers
├── server.js                 # Optional local Node.js backend
└── README.md
```
