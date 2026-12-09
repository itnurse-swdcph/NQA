# NQA — Nursing Quality Assurance

ระบบประกันคุณภาพทางการพยาบาล โรงพยาบาลสมเด็จพระยุพราชสว่างแดนดิน

## Stack
- React 18 + TypeScript + Vite
- Tailwind CSS, Lucide React, IBM Plex Sans Thai
- Supabase Postgres, RLS, Edge Functions
- ExcelJS for workbook import/export

## Local development
1. Install Node.js 20+.
2. Copy `.env.example` to `.env.local`.
3. Run `npm install`.
4. Run `npm run dev`.

## Deployment
Set the two Vite variables from `.env.example` in the hosting provider, then run `npm run build`. The publishable key is intended for the browser; never put a Supabase service-role key in frontend variables.

## First-time access
Before first use, add an Edge Function secret named `NQA_BOOTSTRAP_SECRET` in Supabase Dashboard → Edge Functions → Secrets. Choose a long random value and enter the same value in the first-run setup screen. The setup screen then initializes department credentials using a password entered by the administrator. Only bcrypt hashes are stored. The initial password can be shared across all departments as agreed; each department can rotate its own password later (minimum 8 characters). Sessions expire after 12 hours.

## Access model
- 12 IPD wards use the IPD indicator set from the workbook.
- Other nursing areas use their corresponding source worksheets.
- Nursing Group is the central account and can view/download all unit reports.
- Department data is restricted by RLS to the active department session.
- Unit entries save directly; there is no submission, review, or approval step for recorded values.
- Users can search indicators by code or name and save several changed values together.
- Historical edits create before/after audit records.
- Imported indicators are available for direct entry immediately. Central indicators aggregate automatically only when names, formulas, and rate multipliers match; other central results can be entered directly.

## FY2570
October 2026 through September 2027. Month index 1 is October and month index 12 is September. Missing entries are displayed as “–”, not zero. Monthly indicators default to all 12 months, January/July indicators to month indexes 4 and 10, and annual indicators to month 12 (September). The central account can set custom reporting months in the indicator catalog by entering fiscal month numbers separated by commas (for example `1,4,10`).

## Supabase project
Project ref: `rbnlevjjiynuvoaqckhp`
Edge Function: `department-auth`
