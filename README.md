# ClassPoll — 2025 BAM (Cloudflare Workers + Supabase)

A neat, mobile-friendly classroom polls and sign-ups site for **2025 BAM**, deployed as a **Cloudflare Worker with Static Assets** (`npx wrangler deploy`) and backed by **Supabase** (PostgreSQL).

---

## Class Roster & Login Rules

- **62 named students** (`927625BAM001` – `927625BAM401`, including `927625BAM023 NARESH R`, `927625BAM047 SHRIMUKESH`, `927625BAM054 SUGANANTH MOHANKUMAR`, and `927625BAM401 SHAHUL HAMEED`) + separate admin **`ELANKEERTHANA`**.
  - Total accounts: **63**
  - Counted in poll totals: **62**
  - Starts clean: **0 polls, 0 responses**
- **Students:** First login uses their **Register Number** for both ID and password. Right after signing in, a **Change your password** popup requires them to set a personal password (6+ chars, different from their Register Number).
- **Admins:**
  - `BAM057` (or `927625BAM057`) — `SURYA V M` (admin + in 62-student roster)
  - `ELANKEERTHANA` — separate admin (not in roster)
  - Initial admin password: **`AIML@2029`** (prompts the same Change Password popup on first login; overridable via `ADMIN_DEFAULT_PASSWORD` secret in Cloudflare).
- **30-day sessions:** Logins expire strictly after **30 days** (no auto-extension), and anyone can tap **Sign out** in the top bar or **Account** tab anytime.
- **Make someone Admin / Reset PW:** In **Students**, click **Make Admin** to promote any student, or **Reset PW** to clear a forgotten password (triggers the Change Password popup on their next login).

---

## Step 1: Run SQL in Supabase

1. Open your Supabase project → **SQL Editor → New query**.
2. Paste the entire contents of [supabase/schema.sql](supabase/schema.sql) and click **Run**.
3. Confirm the output shows:
   - `total_roster_students`: **62**
   - `total_admins`: **2**
   - `total_accounts`: **63**
   - `total_polls`: **0**
   - `total_responses`: **0**
4. Copy your **Project URL** and **`service_role` secret key** from **Supabase → Project Settings → API**.

---

## Step 2: Configure Secrets in Cloudflare & Deploy

Your repo uses `wrangler.toml` with `main = "src/worker.js"` and `[assets] directory = "./public"`, so **`npx wrangler deploy`** works directly with zero extra build config.

1. In Cloudflare Dashboard → **Workers & Pages → your project → Settings → Variables and Secrets**, add:
   - `SUPABASE_URL` = your Supabase Project URL
   - `SUPABASE_SERVICE_ROLE_KEY` = your Supabase `service_role` key *(encrypt as Secret!)*
   - *(Optional)* `ADMIN_DEFAULT_PASSWORD` = `AIML@2029`
   - *(Optional)* `SESSION_TTL_DAYS` = `30`
2. Trigger a deploy (or push to `main`).
3. Visit `https://<your-worker-url>/api/health` — it should return:
   `{"ok":true,"mode":"cloudflare-supabase","className":"2025 BAM","totalStudents":62}`

For local Wrangler testing, copy [.dev.vars.example](.dev.vars.example) to `.dev.vars` (gitignored) and fill in your Supabase keys.

---

## Features

- **In-site graphs:** Completion **Donut Chart** (`Polled %` vs `Unpolled`) for everyone + **Option Breakdown Bar Graph** for admins.
- **Separate Polled & Unpolled lists** visible to all users (searchable + **Copy unpolled list**).
- **One-click PDF Report (Admins):** Generates a crisp A4 `.pdf` with KPI cards, **vector Donut Chart**, **vector Bar Graph**, paginated **Polled** table, and paginated **Unpolled** table.
- **Compact Moonlit Petals side widget** (Originkit) on desktop (`≥ 1180px`, hideable) and slim card below content on mobile.
