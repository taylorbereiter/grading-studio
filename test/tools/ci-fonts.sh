#!/usr/bin/env bash
# Packages for the synthetic papers. The workflow restores ~/font-debs first.
set -e
fonts="fonts-liberation fonts-dejavu fonts-freefont-ttf fonts-wqy-zenhei fonts-ipafont-gothic fonts-thai-tlwg fonts-noto-color-emoji"
got=
if ls ~/font-debs/*.deb >/dev/null 2>&1 && sudo dpkg -i ~/font-debs/*.deb >/dev/null; then got=1; echo "Fonts: installed from the kept packages"; fi
# Otherwise download them. The runner's package mirror is sometimes unreachable: try three times, give up
# on a try after a few minutes instead of twenty, and ask Ubuntu's own server on the second and third tries.
for try in 1 2 3; do
  [ -n "$got" ] && break
  if sudo timeout 180 apt-get -o Acquire::Retries=2 update -qq && sudo timeout 420 apt-get -o Acquire::Retries=2 install -y -qq --download-only $fonts; then
    mkdir -p ~/font-debs && cp /var/cache/apt/archives/fonts-*.deb ~/font-debs/ 2>/dev/null || true
    sudo apt-get install -y -qq $fonts && got=1 && break
  fi
  echo "Fonts: try $try failed. What the runner can reach:"
  getent hosts azure.archive.ubuntu.com archive.ubuntu.com security.ubuntu.com || echo "  a name did not resolve"
  curl -sS -m 15 -o /dev/null -w "  archive.ubuntu.com answered %{http_code} in %{time_total}s\n" http://archive.ubuntu.com/ubuntu/dists/noble/InRelease || true
  if [ -f /etc/apt/apt-mirrors.txt ]; then echo "http://archive.ubuntu.com/ubuntu/" | sudo tee /etc/apt/apt-mirrors.txt >/dev/null; fi
  sleep 20
done
# Last, the same package files from mirrors that are not Ubuntu's own, each checked against the
# checksum in test/tools/ci-fonts.sha256 (the packages the runner image does not already have).
if [ -z "$got" ]; then
  mkdir -p ~/font-debs && cd ~/font-debs
  for base in https://mirrors.kernel.org/ubuntu https://ftp.halifax.rwth-aachen.de/ubuntu; do
    ok=1
    while read -r sum path; do
      file=$(basename "$path")
      echo "$sum  $file" | sha256sum -c --status 2>/dev/null && continue
      curl -sSfL -m 120 --retry 2 -o "$file" "$base/pool/$path" && echo "$sum  $file" | sha256sum -c --status || { rm -f "$file"; ok=; break; }
    done < "$GITHUB_WORKSPACE/test/tools/ci-fonts.sha256"
    if [ -n "$ok" ] && sudo dpkg -i ./*.deb >/dev/null; then got=1; echo "Fonts: installed from $base"; break; fi
    echo "Fonts: $base did not work"
  done
  cd "$GITHUB_WORKSPACE"
fi
[ -n "$got" ]
mkdir -p ~/.config/fontconfig && cp test/tools/ci-fonts.conf ~/.config/fontconfig/fonts.conf
fc-cache >/dev/null
fc-match monospace; fc-match Consolas; fc-match sans-serif; fc-match serif; fc-match Arial; fc-match "Courier New"
