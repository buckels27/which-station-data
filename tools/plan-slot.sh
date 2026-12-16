#!/usr/bin/env bash
# Prints the stratum for a collection slot if the given London time falls inside
# one, otherwise prints nothing. Usage: tools/plan-slot.sh <dow 1-7, Mon=1> <HH:MM>
# The rota below is the single source of truth; the cron lines in
# .github/workflows/collect-predictions.yml must match it (see README).
# Slot = London start time. A run counts if it starts within LATE_MAX minutes
# after the slot, so a late or repeated trigger still lands in the right stratum.
LATE_MAX=${LATE_MAX:-30}
SLOTS="
1 12:00 interpeak
1 17:00 pm_peak
2 08:00 am_peak
3 14:00 interpeak
3 20:00 evening
4 07:30 am_peak
5 17:30 pm_peak
6 11:00 weekend
7 15:00 weekend
"
DOW=$1; NOW=$((10#${2%:*} * 60 + 10#${2#*:}))
while read -r d t p; do
  [ -n "$d" ] || continue
  S=$((10#${t%:*} * 60 + 10#${t#*:}))
  if [ "$d" = "$DOW" ] && [ "$NOW" -ge "$S" ] && [ "$NOW" -le $((S + LATE_MAX)) ]; then echo "$p"; exit 0; fi
done <<< "$SLOTS"
