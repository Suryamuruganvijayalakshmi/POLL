# LostPoll by Zenithway Solutions — Pure PostgreSQL Edition

A real-time, mobile-friendly, multi-classroom polling and sign-up platform backed by **pure PostgreSQL** (zero Supabase dependency), deployed on **Cloudflare Workers with Static Assets** (`npx wrangler deploy`) using `DATABASE_URL` or a Cloudflare **Hyperdrive** binding.

---

## Architecture

- **Global registry tables:** `public.classrooms`, `public.auth_directory`, `public.sessions`
- **Isolated physical tables per classroom:** `<prefix>_students`, `<prefix>_polls`, `<prefix>_poll_options`, `<prefix>_poll_responses`
- **Super Admin:** `SURYA V M` (`927625BAM057`, alias `BAM057`) — full admin on `AIML 2025-2029` + overall Super Admin across all classrooms (protected from demotion, reset, or deletion by others).
- **Classroom Admin:** `ELANKEERTHANA` — full admin on `AIML 2025-2029`.
- **Roster:** 62 named students in `AIML 2025-2029` + `ELANKEERTHANA` (63 accounts, 64 login entries including alias `BAM057`).

---

## Step 1 — Set Up PostgreSQL

1. Open **pgAdmin** (or `psql`) on your PostgreSQL 14+ database.
2. Open the **Query Tool** on your database (e.g. `lostpoll`).
3. Run the entire contents of [postgres/schema.sql](postgres/schema.sql).
4. Confirm the verification row returns: **`1 | 62 | 2 | 1 | 63 | 64 | 0`**.

---

## Step 2 — Connect Cloudflare Workers to PostgreSQL

Choose either option (NO Supabase keys needed):

### Option A — Cloudflare Hyperdrive *(Recommended)*
1. Create a Hyperdrive config in Cloudflare Dashboard pointing to your PostgreSQL host.
2. Uncomment the `[[hyperdrive]]` block in [wrangler.toml](wrangler.toml) with your config ID.

### Option B — Direct `DATABASE_URL` Secret
In **Cloudflare Dashboard → Workers & Pages → your worker → Settings → Variables and Secrets**, add:
- `DATABASE_URL` = `postgresql://USER:PASSWORD@HOST:5432/lostpoll` *(encrypt as **Secret**)*
- *(Optional)* `ADMIN_DEFAULT_PASSWORD` = `AIML@2029`
- *(Optional)* `SESSION_TTL_DAYS` = `30`

Then verify **`https://<your-site>/api/health`** returns:
```json
{"ok":true,"mode":"postgresql-isolated","classrooms":1}
```

---

## Useful PostgreSQL Commands

```sql
-- Register a new pending classroom
select public.register_classroom('CSE 2025-2029', 'A', 'CLASS REP', 'CSEAADMIN01', null);

-- Approve a classroom as Super Admin (creates its 4 separate tables)
select public.approve_classroom('<classroom_id>', 'BAM057');

-- View all classrooms
select id, name, section, status, table_prefix, join_token, requested_by_reg_no, approved_by
from public.classrooms
order by created_at desc;
```
