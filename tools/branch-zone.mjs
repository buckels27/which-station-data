// Which Snaresbrook westbound trains count as "still up the Epping branch",
// copied from the consuming app so this repo is self-contained. Predictions
// for these trains are the ones suspected of arriving early.
// EPPING_BRANCH_EARLY_MIN is the correction in use when collection began
// (2026-12-10); the analysis compares it with what the data show.
export const EPPING_BRANCH_EARLY_MIN = 1.5;
const UP_THE_BRANCH = /epping|theydon bois|debden|loughton|buckhurst hill|woodford|road 21|roding valley|chigwell|grange hill/;

export function predictionCaution(train) {
  const none = { earlyMin: 0, approx: false };
  if (train.station !== "Snaresbrook" || !/west|outer/i.test(train.platformName || "")) return none;
  const loc = (train.currentLocation || "").toLowerCase();
  if (!loc || /south woodford/.test(loc)) return none; // past the holding point
  return UP_THE_BRANCH.test(loc) ? { earlyMin: EPPING_BRANCH_EARLY_MIN, approx: true } : none;
}
