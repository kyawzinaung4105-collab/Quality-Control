# Clarity Quality Control

Call-center QA review dashboard aligned to the supplied 100-point P / I / W workbook. Import the original `.xlsx` file directly; the app reads the `Audit Raw` sheet and recalculates score, agent, call-type, trend, and category finding analyses from its detail rows.

## Run it now (no account or database required)

Requirements: Node.js 20.19+ or 22.12+.

```bash
npm install
npm run dev
```

Open the local URL printed by Vite. Without Supabase environment variables, the app runs in **local mode**: reviews are saved in that browser's local storage and remain there after refresh. They are not synced to other users or devices. Use **Call reviews → Backup all** regularly to keep a CSV backup; clearing browser site data removes local records.

For a clean workspace, add a review or import your `.xlsx` workbook. Imported records stay in browser local storage unless you configure the optional shared Supabase workspace below.

## Importing audit data

Choose **Import data** and upload the original `.xlsx` file. The importer uses only the `Audit Raw` worksheet; it does not use workbook pivot/summary sheets. It maps the date, agent, call type, reviewer remark, `Client ID`, `Contact No`, nine rubric point values, P/I/W category outcomes, and source `Total "I"` / `Total "W"` counts. Client names are not imported. The workbook's `Call Time` is a time-of-day field, not call duration, so imported records do not treat it as duration. Phone and client IDs are preserved as the cell values provided by Excel; the app does not guess or restore leading zeroes that may have been lost in a numeric cell.

The app uses source row totals for overall incomplete/wrong headline counts, and the source category outcomes for category-level finding breakdowns.

If audits were imported before client/contact mapping was added, the existing rows may have blank `client_id` and `phone_number` fields even though the workbook contains them. After applying the contact-field SQL migration, open **Import data → Backfill contacts on existing audits** and select the original `.xlsx` workbook. This mode matches on date, agent, team, call type, remark, rubric points, and outcomes; it updates only unique one-to-one matches with blank contact fields, skips ambiguous or conflicting matches, and never inserts audit rows. Do not use the normal import action to backfill existing records, as that action adds new rows.

## Optional CSV import format

Use a header row. `Agent` is required; optional columns include `Team`, `Call date`, `Customer`, `Client ID`, `Phone number` (also accepts `Phone No` / `Contact No`), `Call type`, `Duration seconds`, `Notes` / `Remark`, and rubric columns. Rubric columns accept points up to their workbook category maximum or rubric labels/P-I-W values. The maxima are Closing 5, Customer demand 13, Listening 15, TOV 20, Word choice 10, Information & Script 10, Holding time 5, Client Data Record 20, and Confidence 2. A simple template:

```csv
Call date,Agent,Team,Client ID,Phone number,Call type,Duration seconds,Closing,Customer demand,Listening,TOV,Word choice,Information & Script,Holding time,Client Data Record,Confidence,Notes
2026-12-31,Agent Name,Premium Care,CLIENT-REFERENCE,PHONE-REFERENCE,Inbound,372,5,13,15,20,10,10,5,20,2,Great call
```

## Optional shared Supabase database

1. Create a Supabase project and run every SQL file in `supabase/migrations/` in filename order using the SQL editor. The final migration revokes anonymous table access and requires sign-in.
2. In Supabase Authentication, disable public sign-ups and invite each staff member who should access this shared QA workspace. The app is single-workspace: invited signed-in members can read and manage the same reviews.
3. Copy `.env.example` to `.env.local`, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from the project API settings, then restart `npm run dev`. The app will require staff sign-in for cloud access.

**Security and privacy:** invited authenticated users share the workspace; there is no per-team row isolation. That includes imported client IDs, phone numbers, remarks, and coaching evidence. Import only data your team is authorized to access, and invite only authorized staff. In local mode, records remain in that browser's local storage. Run the final auth migration before deploying or moving real records into Supabase. If your project previously ran only earlier migrations, apply every later migration before using cloud mode. Never put a service-role key in this frontend.

## Checks

```bash
npm run typecheck
npm run lint
npm run build
```

## Separate QA sheets

The sidebar separates the work into four focused sheets:

- **Overview** summarizes audit volume, average score, wrong/incomplete findings, trends, and shortcuts to the detailed views.
- **Performance** compares each agent's weighted score, audit volume, strongest/weakest rubric categories, and team/call-type performance.
- **Coaching** provides a prioritized agent queue with the total agent count and High priority / Coaching focus / Monitor counts at a glance. Each agent row shows the number of distinct audit rows with findings and the total rubric findings available as coaching evidence. Select an agent to review wrong (W) and incomplete (I) counts by rubric category, score impact, call-type patterns, and source workbook defect descriptions where available. Record each delivered coaching session with its date, coach, focus areas, and notes; select the exact audit findings discussed to snapshot their error dates, remarks, client IDs, phone numbers, call types, and defects into that session's history. The queue shows **Not yet coached**, **Coached**, or **Follow-up**. Open **Coaching → select an agent → Coaching history** to see who was coached and the associated evidence; use **Copy phone** to copy a number for a recording lookup.
- **Raw Data** contains the editable spreadsheet-style audit grid and CSV export.

Coaching priority is a transparent, configurable-by-code starting heuristic: **High priority** if average score is below 85%, source W averages at least 0.75 per audit, or at least 25% of that agent's audits score below 85%; **Coaching focus** if average is below 96%, any source W exists, or source I averages at least 0.5 per audit; otherwise **Monitor**. These bands are decision aids, not an automatic judgment. The selected agent's category and call-type counts are calculated from the audit records; workbook defect narratives are shown as examples when present.

## Raw data editing and export

In **Raw Data**, edit audit values in the spreadsheet-style grid and save changed rows. Point edits recalculate the total score, status, and rubric outcomes. **Export CSV** downloads the current reviews in an Excel-friendly format and includes client ID, phone number, per-category points, outcome, and defect-description columns; importing that CSV restores those fields.

The supplied workbook's nine defect-description columns are mapped in rubric order, and empty numeric-zero cells are treated as blank rather than as a defect description. The app imports only audit details from `Audit Raw`; do not commit or publicly share the original workbook, which may contain personal data.

## Supabase migrations for coaching history, audit evidence, and contact fields

Apply all migration files in filename order. `20270102090000_add_defect_details.sql` adds the per-category workbook defect descriptions. `20270102100000_create_coaching_sessions.sql` adds the authenticated `coaching_sessions` table. `20270102110000_add_coaching_evidence_and_contact_fields.sql` adds `client_id` and `phone_number` to audits and a JSON evidence snapshot to coaching sessions. Local browser mode stores coaching history in browser local storage; Supabase projects must apply the relevant migrations before using coaching evidence/contact data in cloud mode.
