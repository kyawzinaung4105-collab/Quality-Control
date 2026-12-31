# Clarity Quality Control

Call-center QA review dashboard aligned to the supplied 100-point P / I / W workbook. Import the original `.xlsx` file directly; the app reads the `Audit Raw` sheet, excludes customer contact/client identifiers, and recalculates score, agent, call-type, trend, and category finding analyses from its detail rows.

## Run it now (no account or database required)

Requirements: Node.js 20.19+ or 22.12+.

```bash
npm install
npm run dev
```

Open the local URL printed by Vite. Without Supabase environment variables, the app runs in **local mode**: reviews are saved in that browser's local storage and remain there after refresh. They are not synced to other users or devices. Use **Call reviews → Backup all** regularly to keep a CSV backup; clearing browser site data removes local records.

For a clean workspace, add a review or import your `.xlsx` workbook. Imported records stay in browser local storage unless you configure the optional shared Supabase workspace below.

## Importing audit data

Choose **Import data** and upload the original `.xlsx` file. The importer uses only the `Audit Raw` worksheet; it does not use workbook pivot/summary sheets. It maps the date, agent, call type, remarks, nine rubric point values, P/I/W category outcomes, and source `Total "I"` / `Total "W"` counts. Contact numbers and client names are not imported. The workbook's `Call Time` is a time-of-day field, not call duration, so imported records do not treat it as duration.

The app uses source row totals for overall incomplete/wrong headline counts, and the source category outcomes for category-level finding breakdowns.

## Optional CSV import format

Use a header row. `Agent` is required; optional columns include `Team`, `Call date`, `Customer`, `Call type`, `Duration seconds`, `Notes`, and rubric columns. Rubric columns accept points up to their workbook category maximum or rubric labels/P-I-W values. The maxima are Closing 5, Customer demand 13, Listening 15, TOV 20, Word choice 10, Information & Script 10, Holding time 5, Client Data Record 20, and Confidence 2. A simple template:

```csv
Call date,Agent,Team,Call type,Duration seconds,Closing,Customer demand,Listening,TOV,Word choice,Information & Script,Holding time,Client Data Record,Confidence,Notes
2026-12-31,May Thu,Premium Care,Inbound,372,5,13,15,20,10,10,5,20,2,Great call
```

## Optional shared Supabase database

1. Create a Supabase project and run every SQL file in `supabase/migrations/` in filename order using the SQL editor. The final migration revokes anonymous table access and requires sign-in.
2. In Supabase Authentication, disable public sign-ups and invite each staff member who should access this shared QA workspace. The app is single-workspace: invited signed-in members can read and manage the same reviews.
3. Copy `.env.example` to `.env.local`, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from the project API settings, then restart `npm run dev`. The app will require staff sign-in for cloud access.

**Security:** run the final auth migration before deploying or moving real records into Supabase. Invited authenticated users share the workspace; there is no per-team row isolation. If your project previously ran only the earlier migrations, apply the new migration before using cloud mode. Never put a service-role key in this frontend.

## Checks

```bash
npm run typecheck
npm run lint
npm run build
```

## Raw and Performance sheets

The **Raw sheet** is a dedicated, paginated spreadsheet-style view with one row per audited call. Search/filter records, edit dates, agents, call types, rubric points, and reviewer remarks, then save each row to persist it to this browser or the configured Supabase workspace. Point edits recalculate the total score, status, and category outcomes. **Export CSV** downloads the raw reviews in a format that opens in Excel.

The **Performance** sheet ranks agents and clearly flags coaching needs when an agent's average score is below 85%, any call is below 70%, or their latest call contains a W finding. Expand an agent and then a specific call to see its date, call type, score, each non-pass rubric category, P/I/W outcome, points, reviewer remark, and the matching rubric reason when the source data is specific enough. When an imported row contains only an outcome/score and not a distinct reason, the app explicitly says that the exact reason was not recorded instead of guessing. No customer contact or client identifiers are displayed.

The overview continues to summarize score trends, category strengths, call types, and agent averages. All performance and call-level analysis recalculates when records are imported or edited.
