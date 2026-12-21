#!/usr/bin/env bash
# The measured runs: R runs, each with 10 tasks one at a time and 20 at once.
# The order alternates so drift over the session does not favour one mode.
set -euo pipefail
R=${1:-5}
for r in $(seq 1 "$R"); do
  if (( r % 2 )); then order="seq par"; else order="par seq"; fi
  for m in $order; do
    if [[ $m == seq ]]; then n=10; else n=20; fi
    node scripts/02-agents.mjs "$m" "$n" "r$r" 2>&1 | grep --line-buffered -E '^(seq|par|extra|batch|results)'
  done
done
