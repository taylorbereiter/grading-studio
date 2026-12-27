#!/usr/bin/env bash
# Arm runners don't ship Chrome. Install Chrome for Testing, with the full
# browser for screenshots and the headless shell for the parallel test suites.
set -euo pipefail
# The runner can install Chrome while setup-node restores dependencies.
# Each step gets a different GITHUB_ENV, so publish the paths in the step
# that waits for the installer. A failed install must fail that step too.
case "${1:-}" in
  start)
    (
      trap 'echo "$?" > "$RUNNER_TEMP/gs-install.status"' EXIT
      bash "$0" install "${2:-}" &
      chrome=$!
      if [ "${2:-}" = fonts ] || [ "${2:-}" = full ]; then bash test/tools/ci-fonts.sh; fi
      wait "$chrome"
    ) </dev/null > "$RUNNER_TEMP/gs-install.log" 2>&1 &
    exit 0 ;;
  wait)
    until [ -s "$RUNNER_TEMP/gs-install.status" ]; do sleep .1; done
    cat "$RUNNER_TEMP/gs-install.log"
    test "$(cat "$RUNNER_TEMP/gs-install.status")" = 0
    # The synthetic scans draw a name in Arial over its OCR box. A wider
    # fallback changes the fixture and leaves ink outside the box.
    fc-match Arial
    test "$(fc-match -f '%{family}' Arial)" = 'Liberation Sans'
    echo "CHROME_PATH=/opt/google/chrome/chrome" >> "$GITHUB_ENV"
    cat "$RUNNER_TEMP/gs-browser.env" >> "$GITHUB_ENV"
    exit 0 ;;
  install) ;;
  *) exit 2 ;;
esac
cd "$RUNNER_TEMP"
if [ "${2:-}" = full ]; then
  product=chrome
  sha=e843c235a8544e90d5db31d8113d49b3cffc40e57e3701280791a455c2994b5d
  echo 'GS_HEADLESS_SHELL=0' > gs-browser.env
else
  product=chrome-headless-shell
  sha=c9133d3f2ab193c266b6b5611e65d30813c8168896e15d00440df4030757bd00
  echo 'GS_HEADLESS_SHELL=1' > gs-browser.env
fi
archive=$product-linux-arm64.zip
# Allow all four 90-second attempts and their backoff. A missing status
# file must fail here even if the background shell was interrupted.
timeout 400 bash -c 'until [ -s gs-download.status ]; do sleep .1; done'
cat gs-download.log
test "$(cat gs-download.status)" = 0
echo "$sha  $archive" | sha256sum -c -
# Ubuntu grants Chrome's sandbox access to user namespaces at its standard
# installation path. Keep the verified binary root-owned on the disposable VM.
test ! -e /opt/google/chrome
sudo unzip -q "$archive" -d /opt/google
sudo mv -T "/opt/google/$product-linux-arm64" /opt/google/chrome
chrome=/opt/google/chrome/chrome
if [ "$product" != chrome ]; then sudo mv -T "/opt/google/chrome/$product" "$chrome"; fi
"$chrome" --version

# Cached font packages only include what the original x64 runner lacked.
# Install its built-in Arial and Times substitutes on Arm as well.
if [ "$(fc-match -f '%{family}' Arial)" != 'Liberation Sans' ]; then
  curl -fsSL --retry 3 --max-time 30 https://archive.ubuntu.com/ubuntu/pool/main/f/fonts-liberation/fonts-liberation_2.1.5-3_all.deb -o fonts.deb
  echo '065c2ab1abc9108b17d401016dc594b79750904390f095845c93bb06e1153acc  fonts.deb' | sha256sum -c -
  dpkg-deb -x fonts.deb liberation
  mkdir -p ~/.local/share/fonts
  cp -r liberation/usr/share/fonts/. ~/.local/share/fonts/
fi
