# Clarity Quality Control

Call-center QA review dashboard with a P / I / W rubric, review entry, CSV import/export, filters, and performance summaries.

## Run it now (no account or database required)

Requirements: Node.js 20.19+ or 22.12+.

```bash
npm install
npm run dev
```

Open the local URL printed by Vite. Without Supabase environment variables, the app runs in **local mode**: reviews are saved in that browser's local storage and remain there after refresh. They are not synced to other users or devices. Use **Call reviews → Export** regularly to keep a CSV backup; clearing browser site data removes local records.

The empty dashboard offers **Preview with demo data**. To start with a clean workspace instead, add a review or import a CSV.

## CSV import format

Use a header row. The `Agent` column is recommended; optional columns include `Team`, `Call date`, `Customer`, `Call type`, `Duration seconds`, `Notes`, and rubric columns. Rubric columns accept points up to their category maximum or rubric labels/P-I-W values. A simple template:

```csv
Call date,Agent,Team,Call type,Duration seconds,Closing,Customer demand,Listening,TOV,Word choice,Information & Script,Holding time,Client Data Record,Confidence,Notes
2026-12-31,May Thu,Premium Care,Inbound,372,5,20,10,20,15,10,5,20,2,Great call
```

## Optional shared Supabase database

1. Create a Supabase project and run every SQL file in `supabase/migrations/` in filename order using the SQL editor.
2. Copy `.env.example` to `.env.local`, then set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from the project API settings.
3. Restart `npm run dev`. The dashboard will show **Cloud data** when the credentials are configured.

**Security:** the included migration intentionally allows anonymous read/write access for a no-login prototype. Anyone with the deployed site's public anon key can access that table under those policies. Do not put customer personal data in a public deployment. For a real multi-user or internet-facing workspace, add Supabase Auth, restrict row-level-security policies to authenticated users/workspaces, and review the policies before deployment. Never put a service-role key in this frontend.

## Checks

```bash
npm run typecheck
npm run lint
npm run build
```
