# ClassPoll — 2025 BAM (Cloudflare Pages + Supabase)

A neat, mobile-friendly classroom polls and sign-ups site for **2025 BAM**, ready for **Cloudflare Pages** + **Supabase** with live **charts** and one-click **PDF reports**.

---

## Clean Slate & Login Rules

- **Starts at zero:** `0` polls, `0` responses, `0` sessions — only the exact **59 named students** (`927625BAM001` – `927625BAM401`) and separate admin **`ELANKEERTHANA`** (total: **60 accounts**, **59** counted in poll totals).
- **Students:** Use their **Register Number** for **both ID and password** (e.g. `927625BAM001` / `927625BAM001`). Case-insensitive, no password change required, stays signed in on that device for 365 days.
- **Admins (only admins have a separate password):**
  - `BAM057` (or `927625BAM057`) — `SURYA V M` (admin + counted in the 59-student class roster)
  - `ELANKEERTHANA` — separate admin (not counted in poll totals)
  - Default admin password: **`AIML@2029`** (can be customized in **Account → Change admin password** or overridden with the `ADMIN_DEFAULT_PASSWORD` secret in Cloudflare).
- **Make someone Admin:** Open **Students** and tap **Make Admin** next to any student (they keep their spot in the 59-student roster and receive the admin password). Tap **Remove Admin** to revert them back to Student.

### Blank Register Numbers Omitted

These register numbers had no names in the provided list and were left out of the active class total (59):
`927625BAM023`, `927625BAM047`, `927625BAM054`.
Admins can add them anytime from **Students → Add student** or **Bulk import**.

---

## Charts & PDF Reports

- **In-site graphs** on every poll's results screen:
  - **Completion Donut Chart** (`Polled %` vs `Unpolled`) — visible to everyone.
  - **Option Breakdown Bar Graph** — visible to admins.
- **Separate Polled & Unpolled lists** visible to all users (searchable by Register Number or Name, plus **Copy unpolled list**).
- **Download PDF Report (Admins):** One-click **PDF** button on poll cards and **Download PDF Report** inside results. Generates a crisp A4 `.pdf` directly in the browser (zero external libraries) containing:
  - Poll header, status, and KPI cards (`Total`, `Polled`, `Unpolled`)
  - Vector **Donut Chart** + Vector **Option Breakdown Bar Graph**
  - Paginated **Polled Students** table (Reg No, Name, Selected Option, Time)
  - Paginated **Unpolled Students** table (Reg No, Name)
- **Moonlit Petals** compact ambient widget sits neatly on the left side on desktop (with a hide/show toggle) and compactly below content on mobile, never overlapping polls.

---

## Step 1: Reset & Seed Supabase

1. Open your Supabase project → **SQL Editor → New query**.
2. Copy all of [supabase/schema.sql](supabase/schema.sql), paste it, and click **Run**.
3. The final query should return:
   - `total_roster_students`: **59**
   - `total_admins`: **2**
   - `total_accounts`: **60**
   - `total_polls`: **0**
   - `total_responses`: **0**

---

## Step 2: Deploy on Cloudflare Pages

1. Go to [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages → Create → Pages → Connect to Git**.
2. Select `Suryamuruganvijayalakshmi/POLL`, branch `main`.
3. Build settings:
   - **Framework preset:** `None`
   - **Build command:** *(leave empty)*
   - **Build output directory:** `public`
4. Add encrypted Secrets under **Settings → Variables and Secrets**:
   - `SUPABASE_URL` = your Supabase Project URL
   - `SUPABASE_SERVICE_ROLE_KEY` = your Supabase `service_role` key
   - *(Optional)* `ADMIN_DEFAULT_PASSWORD` = `AIML@2029`
5. Deploy and verify `https://<your-project>.pages.dev/api/health`.
