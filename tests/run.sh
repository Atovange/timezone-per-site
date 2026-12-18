#!/bin/sh
# Run all browser tests. Needs python3 and LibreWolf (or set BROWSER=firefox).
# Exits non-zero if any test fails.
cd "$(dirname "$0")" || exit 1
status=0
for t in test_functional.py test_differential.py; do
    echo "=== $t"
    python3 "$t" "$@" || status=1
    echo
done
[ "$status" -eq 0 ] && echo "All tests passed." || echo "Some tests FAILED."
exit "$status"
