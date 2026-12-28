# ClassPoll — 2025 BAM Classroom Polls & Sign-ups

A simple, mobile-friendly website for the **2025 BAM** class to run polls and sign-ups. Built to replace WhatsApp polls so everyone can immediately see **Total**, **Polled**, and **Unpolled** students in two separate lists.

- **Zero external npm dependencies** (`server.js` uses only built-in Node.js 18+ modules).
- **Preloaded class roster:** All **59 named students** (`927625BAM001` through `927625BAM401`) plus separate admin access for **BAM057 (`SURYA V M`)** and **ELANKEERTHANA**.
- **Stay signed in:** Persistent 365-day sliding session so students only log in once on their device.
- **Instant preview:** Open [public/index.html](public/index.html) directly in a browser to try it without installing Node.js.

---

## Login Details

| Role | Login ID | Initial Password | Included in poll total? |
| --- | --- | --- | --- |
| **Students** | Register Number (e.g. `927625BAM001` … `927625BAM401`) | Same as Register Number | Yes (59 students) |
| **Admin (Student + Admin)** | `BAM057` (or `927625BAM057`) — `SURYA V M` | `BAM057` (or `927625BAM057`) | Yes |
| **Admin (Separate)** | `ELANKEERTHANA` | `ELANKEERTHANA` | No |

- Login IDs and default passwords are case-insensitive (mobile auto-capitalization won't cause errors).
- Anyone can optionally change their password anytime under **Account → Change password** so nobody else can vote on their behalf.
- If a student forgets their custom password, an admin can tap **Reset PW** in **Students** to reset it back to their Register Number.

### Blank Register Numbers Not Yet Added

These register numbers had no names in the list and were left out of the active class total (59):
- `927625BAM023`
- `927625BAM047`
- `927625BAM054`

Admins can add them anytime from **Students → Add student** or **Bulk import** (`RegisterNumber, Name`).

---

## What Everyone Sees vs. Admin Controls

- **Everyone (Students & Admins):**
  - View **Open polls** and **Closed** polls.
  - Submit or update their response until the poll closes (respecting option limits on sign-ups).
  - View **Total**, **Polled**, and **Unpolled** counts and the two **separate lists** (**Polled students** and **Unpolled students**), searchable by Register Number or Name, plus **Copy unpolled list** for WhatsApp reminders.
- **Admins (`BAM057` & `ELANKEERTHANA`) only:**
  - Create, edit, close/reopen, and delete polls and sign-ups.
  - View each student's selected option and the **Option breakdown** chart.
  - **Copy summary** (WhatsApp-ready) and **Export CSV**.
  - Add, edit, bulk import, reset password, or remove student/admin accounts.

---

## Run Locally & Deploy

### Local (Real Shared Backend)

Requires **Node.js 18+** (no `npm install` needed):

```bash
cd e:\POLL
npm start
```

Open **http://localhost:3000**.

To reset `data/store.json` back to the clean initial roster and starter polls:

```bash
npm run reset-data
npm start
```

### Deploy Online (So the Whole Class Can Vote Together)

1. Push this folder to a **private** GitHub repository.
2. Deploy to **Render** (uses the included [render.yaml](render.yaml)) or **Railway / Fly.io** (uses the included [Dockerfile](Dockerfile)).
3. Ensure a persistent volume/disk is mounted at `/app/data` so responses and student accounts survive restarts.
4. Share the generated HTTPS URL with the class.

> **Note on Preview Mode:** Opening `public/index.html` directly without a server uses browser `localStorage` only (votes won't sync between phones). Deploy `server.js` for real class-wide polling.

> **Security note:** Because initial passwords match Register Numbers, anyone who knows a classmate's Register Number could sign in as them until they set a custom password under **Account**. Encourage students to set a personal password if you need strict vote integrity.
