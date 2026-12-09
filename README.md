# Hull Clean Progress

Franmarine hull cleaning progress app. Crew log cleaning on a 3D hull model, the client signs in to a read-only live view, and a manager reviews and sends a daily update.

## Files
- `index.html` — the whole app (markup, styles, script)
- `vendor/` — three.js r128, OrbitControls, supabase-js
- `assets/franmarine.png` — logo
- `sw.js` — offline cache. Bump `VERSION` whenever app files change
- `tools/test-backend/supabase.js` — stand-in backend for trying the app without Supabase. Copy it over `vendor/supabase.js` in a scratch copy only; never deploy it

## Help
- A "How to use" guide by role sits in the menu, with a short tour on first sign-in

## Backend
Supabase project "Hull Clean Progress" (`nrobfopjgjkjnpkqslle`, ap-southeast-2).
- Tables: `profiles`, `jobs`, `job_members`, `cell_status`, `updates`, `findings`, `shift_events`, `daily_updates`
- Functions: `record_update()`, `set_draft()`, `set_plan()`
- Edge function `users` (source in `supabase/functions/`): first-time setup, user administration, and welcome and password-reset emails with a one-time link to set a password
- Edge function `send-daily-update` (source in `supabase/functions/`): emails an approved daily update to the client users on the job, copying the manager. Office 365 SMTP; needs the secrets `SMTP_USER` and `SMTP_PASS` (optional `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`, `APP_URL`)
- Storage bucket `photos` (private), one folder per job
- Roles: manager, crew, client. Clients are read-only, enforced by row-level security

## Not built yet
- Offline queueing for findings, shift entries and photos (cleaning entries already queue)
