// Prediction accuracy from a recording made by tools/record-predictions.mjs.
// Usage: node tools/analyse-predictions.mjs <samples.jsonl> [more.jsonl ...]
// Several files (e.g. data/raw/*.jsonl from the collection workflow) are
// analysed together; each file is its own recording session, so "still in the
// feed when sampling ended" is judged per file.
// A "trip" is one vehicle's run of predictions for one platform at one
// station. Its actual arrival is taken from the last prediction made with
// <= 60 s to go (TfL's near-term figure is good to a few tens of seconds).
// Error = actual - predicted arrival, in seconds: positive = train later
// than predicted. Trips that vanish without ever getting within 60 s are
// counted separately (predicted trains that never came).
import fs from "node:fs";
import { predictionCaution, EPPING_BRANCH_EARLY_MIN } from "./branch-zone.mjs";
import crypto from "node:crypto";
import { execSync } from "node:child_process";

const files = process.argv.slice(2);
if (!files.length) { console.error("usage: node tools/analyse-predictions.mjs <samples.jsonl> [...]"); process.exit(1); }

// Reproducibility header: when, which code, which exact inputs.
let sha = "unknown";
try { sha = execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch {}
console.log(`# analysed ${new Date().toISOString()} · node ${process.version} · analysis code at git ${sha}`);
for (const f of files) {
  console.log(`# input ${f} sha256 ${crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex").slice(0, 16)}`);
}
console.log("");

const rows = [];
const lastPollOf = new Map(); // file -> last poll time (ms)
files.forEach((f, i) => {
  const part = fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((r) => !r.error);
  const period = (f.match(/_([a-z_]+)\.jsonl$/) || [])[1] || "unlabelled";
  for (const r of part) { r.file = i; r.period = period; rows.push(r); }
  lastPollOf.set(i, Math.max(...part.map((r) => Date.parse(r.t))));
});
rows.sort((a, b) => Date.parse(a.t) - Date.parse(b.t));

const trips = new Map();
for (const r of rows) {
  const dir = /west|outer/i.test(r.platform) ? "westbound" : "eastbound";
  const key = `${r.station}|${dir}|${r.vehicleId}|${r.platform}`;
  let list = trips.get(key);
  if (!list) trips.set(key, (list = []));
  // split into separate trips if the same vehicle reappears after a long gap
  const prev = list.at(-1)?.at(-1);
  if (!prev || Date.parse(r.t) - Date.parse(prev.t) > 180000) list.push([]);
  list.at(-1).push({ ...r, dir });
}

const errs = []; // {station, dir, lead, err, startLoc, towards}
const vanished = [];
let complete = 0;
for (const [key, list] of trips) {
  for (const obs of list) {
    const final = [...obs].reverse().find((o) => o.tts <= 60);
    const lastSeen = Date.parse(obs.at(-1).t);
    if (!final) {
      // still in the feed at the end of sampling: not a vanish, just unfinished
      if (lastPollOf.get(obs.at(-1).file) - lastSeen < 60000) continue;
      const first = obs[0];
      vanished.push({ station: first.station, dir: first.dir, vehicle: first.vehicleId, towards: first.towards,
        lastTts: obs.at(-1).tts, lastLoc: obs.at(-1).loc, polls: obs.length });
      continue;
    }
    complete++;
    const actual = Date.parse(final.expected);
    for (const o of obs) {
      const lead = o.tts / 60;
      if (lead < 1.5) continue;
      errs.push({ station: o.station, dir: o.dir, lead, err: (actual - Date.parse(o.expected)) / 1000,
        loc: o.loc, towards: o.towards, vehicle: o.vehicleId, period: o.period, file: o.file });
    }
  }
}

const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const fmt = (n) => (n >= 0 ? "+" : "") + Math.round(n);
const buckets = [[1.5, 5], [5, 10], [10, 15], [15, 30]];
console.log(`polls ${new Set(rows.map((r) => r.t)).size}, trips completed ${complete}, prediction samples ${errs.length}\n`);
console.log("station      dir        lead      n   median   mean|err|   p90|err|   worst");
for (const station of ["Wanstead", "Snaresbrook"]) {
  for (const dir of ["westbound", "eastbound"]) {
    for (const [lo, hi] of buckets) {
      const e = errs.filter((x) => x.station === station && x.dir === dir && x.lead >= lo && x.lead < hi).map((x) => x.err);
      if (!e.length) continue;
      const abs = e.map(Math.abs);
      console.log(`${station.padEnd(12)} ${dir.padEnd(10)} ${`${lo}-${hi}m`.padEnd(8)} ${String(e.length).padStart(4)}   ${fmt(q(e, 0.5)).padStart(6)}s   ${String(Math.round(abs.reduce((a, b) => a + b, 0) / abs.length)).padStart(7)}s   ${String(Math.round(q(abs, 0.9))).padStart(7)}s   ${fmt(e.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0)).padStart(6)}s`);
    }
  }
}

// Where were the worst-predicted trains when the prediction was made?
console.log("\nWorst predictions (|error| > 90 s), grouped by where the train was:");
const bad = errs.filter((x) => Math.abs(x.err) > 90);
const byLoc = new Map();
for (const b of bad) {
  const k = `${b.station} ${b.dir} | ${b.loc}`;
  const v = byLoc.get(k) || { n: 0, sum: 0 };
  v.n++; v.sum += b.err; byLoc.set(k, v);
}
for (const [k, v] of [...byLoc].sort((a, b) => b[1].n - a[1].n).slice(0, 15)) {
  console.log(`  ${String(v.n).padStart(3)} x  avg ${fmt(v.sum / v.n)}s  ${k}`);
}

console.log(`\nVanished predictions (trains predicted that never came within 60 s): ${vanished.length}`);
for (const v of vanished) {
  console.log(`  ${v.station} ${v.dir} vehicle ${v.vehicle} to ${v.towards}: last seen ${Math.round(v.lastTts / 60)} min out, "${v.lastLoc}" (${v.polls} polls)`);
}

// ---- Epping-branch caution sizing (app.js predictionCaution) -------------
// For Snaresbrook westbound trains still up the branch, how early do they
// really arrive? The correction (EPPING_BRANCH_EARLY_MIN) should cover most
// of the early tail: compare it with the 20th/10th percentile below.
const zone = errs.filter((x) => x.station === "Snaresbrook" && x.dir === "westbound" && x.lead >= 3
  && predictionCaution({ station: "Snaresbrook", platformName: "Westbound", currentLocation: x.loc }).approx);
const rest = errs.filter((x) => x.station === "Snaresbrook" && x.dir === "westbound" && x.lead >= 3 && !zone.includes(x));
const describe = (label, list) => {
  if (!list.length) { console.log(`  ${label}: no samples`); return; }
  const e = list.map((x) => x.err);
  console.log(`  ${label}: n=${e.length} trains=${new Set(list.map((x) => x.vehicle)).size}  median ${fmt(q(e, 0.5))}s  `
    + `p25 ${fmt(q(e, 0.25))}s  p10 ${fmt(q(e, 0.1))}s  earliest ${fmt(Math.min(...e))}s  (negative = arrived early)`);
};
console.log(`\nSnaresbrook westbound, 3+ min out (current correction: ${EPPING_BRANCH_EARLY_MIN} min = ${EPPING_BRANCH_EARLY_MIN * 60}s early):`);
describe("up the branch (≈ trains)", zone);
describe("past Woodford", rest);
for (const where of ["At Woodford", "At Loughton", "At Buckhurst Hill", "At Debden"]) {
  describe(`  "${where}"`, zone.filter((x) => x.loc === where));
}

// ---- By period (stratified collection) -----------------------------------
// Is one constant enough? Compare the early tail of branch trains per period.
// "need" = the early arrival (min) that covers 80% of trains in that period
// (the 20th percentile of error, sign flipped; 0 if none arrive early).
// Rule of thumb: one constant is fine if the periods' "need" values are close
// (say within ~0.5 min) and each period has >= ~30 trains; otherwise look at
// per-period values. Sampling error is large with few trains: check the
// bootstrap range, not just the point estimate.
console.log("\nBranch trains (Snaresbrook westbound, 3+ min out) by period:");
const periods = [...new Set(zone.map((x) => x.period))].sort();
const boot = (list, p, reps = 500) => {
  // resample whole trains (not samples) so repeated polls of one train don't overstate precision
  const byTrain = new Map();
  for (const x of list) { const k = x.file + x.vehicle; (byTrain.get(k) || byTrain.set(k, []).get(k)).push(x.err); }
  const trains = [...byTrain.values()];
  let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296); // fixed seed: reproducible
  const out = [];
  for (let b = 0; b < reps; b++) {
    const e = []; for (let i = 0; i < trains.length; i++) e.push(...trains[Math.floor(rnd() * trains.length)]);
    out.push(Math.max(0, -q(e, p)) / 60);
  }
  return [q(out, 0.1), q(out, 0.9)];
};
for (const per of [...periods, "ALL"]) {
  const list = per === "ALL" ? zone : zone.filter((x) => x.period === per);
  if (!list.length) continue;
  const e = list.map((x) => x.err);
  const need = Math.max(0, -q(e, 0.2)) / 60;
  const [lo, hi] = boot(list, 0.2);
  console.log(`  ${per.padEnd(10)} trains=${String(new Set(list.map((x) => x.file + x.vehicle)).size).padStart(3)} n=${String(e.length).padStart(4)}  median ${fmt(q(e, 0.5)).padStart(5)}s  need(80%) ${need.toFixed(2)} min  (bootstrap 10-90%: ${lo.toFixed(2)}-${hi.toFixed(2)})`);
}
