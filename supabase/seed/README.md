# FY2570 indicator inventory

`indicators-fy2570.json` is the normalized candidate inventory derived from the source workbook `_ตัวชี้วัด QA ภารกิจ 2570 ล่าสุด.xlsx`.

- 14 source worksheets
- 622 source-row candidates: 40 central and 582 departmental
- All rows start as `pending_review`; the source workbook's rows are not treated as approved policy until the Nursing Group reviews them.
- IPD indicators are assigned to the exact 12 IPD wards.
- 379 exact-name central mapping candidates are created; they are not approved automatically.
- 364 candidates have compatible numerator/denominator or count structures suitable for review for automatic aggregation; 15 are `latest`/manual-review candidates.
- `source_row` is the stable source identity. Indicator codes may repeat between dimensions, so they are not used as the unique key.

## Re-seed a fresh project

Apply all SQL migrations first, then run:

```bash
SUPABASE_URL=https://YOUR_PROJECT.supabase.co \
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY \
npm run seed:indicators
```

The script is idempotent for existing indicator and mapping rows. Keep the service-role key in a secure shell/CI secret only; never add it to Vite environment variables or commit it to GitHub.
