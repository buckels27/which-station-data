# TfL prediction recordings: Snaresbrook and Wanstead (Central line)

Raw recordings of TfL's public Arrivals API for Wanstead and Snaresbrook
stations, taken on a stratified weekly rota (AM peak, interpeak, PM peak,
evening, weekend) to measure how early Snaresbrook westbound trains arrive
compared with their predicted time, especially trains still on the Epping branch.

- `data/raw/<London start>_<period>.jsonl`: one JSON line per prediction per
  20-second poll. Append-only: files are never edited or deleted.
- `data/MANIFEST.jsonl`: per file, sha256, line counts, code commit, Node version, run id.
- `tools/record-predictions.mjs`: the recorder. `tools/analyse-predictions.mjs`: the analysis.
- `.github/workflows/collect-predictions.yml`: continuous collection in chained 40 min sessions from 2026-12-11 to 2026-12-23 (the first week used timed 50 min sessions; GitHub started those 4 to 7 hours late, so from 21 Dec each run starts the next). Overnight 01:00-05:00 London is skipped. Each file is labelled by the stratum at its start time.

```bash
node tools/analyse-predictions.mjs data/raw/*.jsonl | tee analysis-$(date +%F).txt
```

The analysis prints its date, code commit and input checksums, and a per-period
table with a seeded bootstrap range (resampling whole trains), so results can be reproduced.

Contains Transport for London open data, powered by TfL Open Data.
