// Records TfL arrival predictions for Wanstead and Snaresbrook every 20 s,
// one JSON line per prediction per poll, for measuring prediction accuracy.
// Usage: node tools/record-predictions.mjs <out.jsonl> [minutes=35]
import fs from "node:fs";

const OUT = process.argv[2];
const MINUTES = Number(process.argv[3] || 35);
const STOPS = { Wanstead: "940GZZLUWSD", Snaresbrook: "940GZZLUSNB" };
const end = Date.now() + MINUTES * 60000;

async function poll() {
  const t = new Date().toISOString();
  for (const [station, id] of Object.entries(STOPS)) {
    try {
      const r = await fetch(`https://api.tfl.gov.uk/StopPoint/${id}/Arrivals?mode=tube`, {
        signal: AbortSignal.timeout(8000),
      });
      const arr = await r.json();
      for (const a of arr) {
        fs.appendFileSync(OUT, JSON.stringify({
          t, station, vehicleId: a.vehicleId, platform: a.platformName, direction: a.direction,
          towards: a.towards, dest: a.destinationName, tts: a.timeToStation,
          expected: a.expectedArrival, loc: a.currentLocation, ts: a.timestamp, id: a.id,
        }) + "\n");
      }
    } catch (e) {
      fs.appendFileSync(OUT, JSON.stringify({ t, station, error: String(e) }) + "\n");
    }
  }
}

while (Date.now() < end) {
  await poll();
  await new Promise((r) => setTimeout(r, 20000));
}
console.log("done");
