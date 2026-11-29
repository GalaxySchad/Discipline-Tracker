# Discipline

A private discipline tracker: one passcode, one JSON document in Supabase, available from any device. Nothing is stored in a public account.

## Run locally

Requires Node 18.18 or newer.

```bash
npm install
copy .env.example .env.local   # macOS/Linux: cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Fill in `.env.local` before unlocking:

| Variable | Purpose |
| --- | --- |
| `APP_PASSCODE` | Shared secret. Checked on the server for every read and write. Not stored in the database. |
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL from Supabase dashboard. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Anon/public key from the same page. |

## Supabase setup

1. Create a project at [supabase.com](https://supabase.com/dashboard).
2. In the SQL Editor, run this to create the table:

```sql
create table discipline (
  id bigint primary key generated always as identity,
  data jsonb
);

-- Optional: Restrict so only your row can be accessed
alter table discipline enable row level security;

create policy "Only allow single row access" on discipline
  for all using (id = 1);
```

3. Go to **Project Settings → API** and copy:
   - **Project URL** → `NEXT_PUBLIC_SUPABASE_URL`
   - **anon public** key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
4. Put them in `.env.local` (and later in Vercel).

The app stores the whole tracker as a single row with `id = 1`.

## Deploy on Vercel

1. Push this project to a Git host Vercel can read, or import the folder with the Vercel CLI (`npx vercel`).
2. Framework preset: **Next.js**. Build command: `next build`. Install command: `npm install`. No extra output directory.
3. In the Vercel project, open **Settings → Environment Variables** and add `APP_PASSCODE`, `NEXT_PUBLIC_SUPABASE_URL`, and `NEXT_PUBLIC_SUPABASE_ANON_KEY` for Production. Add them to Preview as well if preview deployments should open the log.
4. Deploy, or **Redeploy** if the variables were added after the first build. Next.js reads them on the server at runtime.
5. Open the deployment over HTTPS, enter the passcode, and the log loads. The browser remembers the passcode until you use **Lock this device** (Setup, and the desktop sidebar).

Wrong passcodes receive a `401` after a short delay. A `503` means the Supabase variables are missing.

## How access works

- The lock screen sends the passcode only as the `x-pass` header to `GET` and `PUT /api/data`.
- The route compares it with `APP_PASSCODE` and never writes that value to the database.
- After a successful unlock the passcode is kept in `localStorage` on that device. **Lock this device** deletes it. The Supabase document stays.
- Edits save automatically about 700ms after you stop typing. The status reads Saving, Saved, or Offline.
- Two devices can overwrite each other; the last save is the document.

Use a long passcode you do not use anywhere else.
