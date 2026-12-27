#!/usr/bin/env bash
# Chrome starts before checkout. Start the font installation as soon as its
# files are available, then check both results after building the app.
set -euo pipefail
case "${1:-}" in
  start)
    (
      trap 'echo "$?" > "$RUNNER_TEMP/gs-fonts.status"' EXIT
      bash test/tools/ci-fonts.sh "${2:-}"
    ) </dev/null > "$RUNNER_TEMP/gs-fonts.log" 2>&1 & ;;
  wait)
    cd "$RUNNER_TEMP"
    # Allow all four 90-second attempts, backoff and extraction.
    timeout 420 bash -c 'until [ -s gs-chrome.status ]; do sleep .1; done' || {
      echo 'Chrome installation did not finish.' >&2
      cat gs-chrome.log >&2
      exit 1
    }
    cat gs-chrome.log
    test "$(cat gs-chrome.status)" = 0
    until [ -s gs-fonts.status ]; do sleep .1; done
    cat gs-fonts.log
    test "$(cat gs-fonts.status)" = 0
    # The synthetic scans draw a name in Arial over its OCR box. A wider
    # fallback changes the fixture and leaves ink outside the box.
    fc-match Arial
    test "$(fc-match -f '%{family}' Arial)" = 'Liberation Sans'
    echo "CHROME_PATH=/opt/google/chrome/chrome" >> "$GITHUB_ENV"
    echo 'GS_HEADLESS_SHELL=1' >> "$GITHUB_ENV" ;;
  *) exit 2 ;;
esac
