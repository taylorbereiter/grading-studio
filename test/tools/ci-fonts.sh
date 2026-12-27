#!/usr/bin/env bash
# Ubuntu 24.04 already supplies DejaVu and Noto Color Emoji. Fetch just the
# packages needed for the made-up papers, without refreshing every apt index.
set -euo pipefail
manifest="$PWD/test/tools/ci-fonts.sha256"
mkdir -p "$RUNNER_TEMP/gs-font-debs"
cd "$RUNNER_TEMP/gs-font-debs"

fetch_font() {
  local sum="$1" path="$2" file="${2##*/}" mirror
  for mirror in https://archive.ubuntu.com/ubuntu https://mirrors.kernel.org/ubuntu https://ftp.halifax.rwth-aachen.de/ubuntu; do
    if curl -fsSL --connect-timeout 3 --max-time 12 "$mirror/pool/$path" -o "$file" &&
       echo "$sum  $file" | sha256sum -c --status; then
      dpkg-deb -x "$file" "$file.dir" || return 1
      return 0
    fi
  done
  echo "Could not download and verify $file" >&2
  return 1
}
export -f fetch_font

# The browser suite only needs the Arial and Times substitutes.
if [ "${1:-}" != fonts ]; then
  if [ "$(fc-match -f '%{family}' Arial)" != 'Liberation Sans' ]; then
    read -r sum path < <(grep '/fonts-liberation_' "$manifest")
    fetch_font "$sum" "$path"
    mkdir -p ~/.local/share/fonts
    cp -r "${path##*/}.dir/usr/share/fonts/." ~/.local/share/fonts/
  fi
  exit 0
fi
# Keep the verified fonts in this user's directory. Install the enabled rules
# at their original priority, since user-level aliases run before Ubuntu's
# generic fallbacks and can change which font Chrome uses for plain text.
if xargs -n 2 -P 8 bash -c 'fetch_font "$1" "$2"' _ < "$manifest" &&
   dpkg-query -W -f='${db:Status-Status}\n' fonts-dejavu fonts-noto-color-emoji | grep -cx installed | grep -qx 2; then
  mkdir -p ~/.local/share/fonts
  find . -type f \( -name '*.ttf' -o -name '*.ttc' -o -name '*.otf' \) -exec cp -t ~/.local/share/fonts {} +
  rules=()
  for conf in *.dir/{etc/fonts,usr/share/fontconfig}/conf.avail/*.conf; do
    if [ -L "${conf%%/*}/etc/fonts/conf.d/${conf##*/}" ]; then
      rules+=("$conf")
    fi
  done
  sudo install -m 644 -t /etc/fonts/conf.d/ "${rules[@]}"
else
  # Fall back to Ubuntu's signed package index if an image or mirror changed.
  sudo timeout 180 apt-get -o Acquire::Retries=2 update -qq
  sudo timeout 420 apt-get -o Acquire::Retries=2 install -y -qq fonts-liberation fonts-dejavu fonts-freefont-ttf fonts-wqy-zenhei fonts-ipafont-gothic fonts-thai-tlwg fonts-noto-color-emoji
fi
cd "$GITHUB_WORKSPACE"
mkdir -p ~/.config/fontconfig
cp test/tools/ci-fonts.conf ~/.config/fontconfig/fonts.conf
fc-match monospace; fc-match Consolas; fc-match sans-serif; fc-match serif; fc-match Arial; fc-match "Courier New"
test "$(fc-match -f '%{family}' monospace)" = 'DejaVu Sans Mono'
