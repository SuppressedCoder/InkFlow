# Turning on sync

Sync keeps notes in a [Supabase](https://supabase.com) project that you own. Until
`crates/inkflow-sync/project.json` names one, InkFlow hides everything about sync.

1. Create a project. The free plan is enough to try sync: 500 MB of notes, 1 GB of files,
   and at most 50 MB for one file. It pauses after a week without use.
2. In **SQL Editor**, run
   [`supabase/migrations/20261222000000_sync.sql`](../supabase/migrations/20261222000000_sync.sql)
   once.
3. In **Authentication → URL Configuration**, add `http://127.0.0.1:14417/` to the redirect
   URLs. The sign-in link in the mail leads there, where InkFlow is waiting. For the
   [web app](web.md), add its address too, such as `https://inkflow.example.workers.dev/`.
4. Put the project's URL and its publishable key (`sb_publishable_…`) in `project.json`.
   Both are meant to be public. Never put the secret key there.

Supabase's own mail service sends 2 mails an hour, and only to members of your Supabase
team. That is enough for you alone. Before anyone else signs in, set up an SMTP provider in
**Authentication → Emails**. You can then also add `{{ .Token }}` to the "Magic link" and
"Confirm sign up" templates, which lets people type a code instead of opening the link.

If the project is only for you, turn off **Allow new users to sign up** in
**Authentication → Sign In / Providers** after you have signed in once.

To try a project without changing the file, set `INKFLOW_SYNC_URL` and `INKFLOW_SYNC_KEY`.

## In a browser

The web app syncs with the same project, so notes from the desktop app open on a phone and
the other way round. A mail's link signs in the browser that asked for it. If it opens in
another one, such as Safari instead of the app on the Home Screen, that page shows a code to
paste where the mail was asked for.

Browsers keep the sign-in in `localStorage`, where only InkFlow's own address can read it.
Signing out removes it.

## What syncs

Notebooks, sections, pages, drawings, files, flashcards, and reviews. Chats with Claude,
settings, and API keys stay on each device. A file that is too large for the project's plan
stays on the device it was added on.

Everyone's notes are separated by row level security. Whoever runs the Supabase project can
read what is in it: notes are encrypted on the way and on Supabase's disks, not end to end.
