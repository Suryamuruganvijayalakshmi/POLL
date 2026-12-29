# ClassPoll — Multi-Classroom Polls (Cloudflare Workers + Supabase)

A neat, mobile-friendly, multi-classroom polling and sign-up platform for **AIML 2025-2029** (and additional classrooms approved by Super Admin), deployed as a **Cloudflare Worker with Static Assets** (`npx wrangler deploy`) and backed by **Supabase** (PostgreSQL) with **physically isolated tables per classroom**.

---

## Class Roster & Login Rules

- **Primary classroom:** `AIML 2025-2029` (section `BAM`, invite code `AIML2025`, tables `aiml_2025_2029_*`).
- **62 named students** (`927625BAM001` – `927625BAM401`, including `927625BAM023 NARESH R`, `927625BAM047 SHRIMUKESH`, `927625BAM054 SUGANANTH MOHANKUMAR`, and `927625BAM401 SHAHUL HAMEED`) + separate admin **`ELANKEERTHANA`**.
  - Total accounts: **63** (plus alias `BAM057` in `auth_directory` = **64** login IDs)
  - Counted in poll totals: **62**
  - Starts clean: **0 polls, 0 responses**
- **Students:** First login uses their **Register Number** for both ID and password. Right after signing in, a **Change your password** popup requires them to set a personal password (6+ chars, different from their Register Number). Students joining via an **Invite Link** (`/?join=<token>`) set their password during sign-up and land straight inside their classroom.
- **Admins:**
  - `BAM057` (or `927625BAM057`) — `SURYA V M` (**Super Admin**, approves new classrooms + in 62-student roster)
  - `ELANKEERTHANA` — separate admin (not in roster)
  - Initial admin password: **`AIML@2029`** (prompts the Change Password popup on first login; overridable via `ADMIN_DEFAULT_PASSWORD` secret in Cloudflare).
- **30-day sessions:** Logins expire strictly after **30 days** (no auto-extension), and anyone can tap **Sign out** in the top bar or **Account** tab anytime.
- **Make someone Admin / Reset PW:** In **Students**, click **Make Admin** to promote any student, or **Reset PW** to clear a forgotten password.

---

## Isolated Multi-Classroom Architecture

Each classroom has its own **4 physically separate PostgreSQL tables** created automatically when Super Admin (`SURYA V M` / `BAM057`) approves a classroom request:

- `<prefix>_students`
- `<prefix>_polls`
- `<prefix>_poll_options`
- `<prefix>_poll_responses`

Shared global registry tables only map login IDs and sessions: `classrooms`, `auth_directory`, and `sessions`. One classroom can never read or overwrite another classroom's data.

---

## Step 1: Run SQL in Supabase

1. Open your Supabase project → **SQL Editor → New query**.
2. Paste the entire contents of [supabase/schema.sql](supabase/schema.sql) and click **Run**.
3. Confirm the verification row shows:
   - `classrooms`: **1**
   - `total_roster_students`: **62**
   - `total_admins`: **2**
   - `super_admins`: **1**
   - `total_accounts`: **63**
   - `auth_directory_rows`: **64**
   - `total_polls`: **0**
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
   `{"ok":true,"mode":"cloudflare-supabase-isolated","classrooms":1}`

For local Wrangler testing, copy [.dev.vars.example](.dev.vars.example) to `.dev.vars` (gitignored) and fill in your Supabase keys.

---

## Features

- **Student Invite Link:** Every admin dashboard shows a copyable `/?join=<token>` link (+ **WhatsApp** share message & **New link** regenerate button) so students can self-sign-up directly into that classroom.
- **Real-time Live Sync (`● Live`):** Open polls, results charts, polled/unpolled lists, and Super Admin classroom requests refresh automatically every 8 seconds.
- **In-site graphs:** Theme-aware Completion **Donut Chart** (`Polled %` vs `Unpolled`) for everyone + **Option Breakdown Bar Graph** for admins.
- **Separate Polled & Unpolled lists** visible to all users (searchable + **Copy unpolled list**).
- **One-click PDF Report (Admins):** Generates a crisp A4 `.pdf` with KPI cards, **vector Donut Chart**, **vector Bar Graph**, paginated **Polled** table, and paginated **Unpolled** table.
- **Full Light & Dark theme** over the Originkit **Cursor Ring Field** WebGL backdrop.
