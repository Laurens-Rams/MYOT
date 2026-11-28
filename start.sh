#!/usr/bin/env bash
set -euo pipefail
cd -- "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then
  echo 'Run this as your normal user, without sudo.' >&2; exit 1
fi
case "$(uname -s)" in
  Darwin) runtime_os=darwin ;;
  Linux) runtime_os=linux ;;
  *) echo 'Use macOS or Linux here; on Windows use start.cmd.' >&2; exit 1 ;;
esac
case "$(uname -m)" in
  arm64|aarch64) runtime_arch=arm64 ;;
  x86_64|amd64) runtime_arch=x64 ;;
  *) echo 'This pilot supports x64 and arm64 computers.' >&2; exit 1 ;;
esac
export PATH="${PATH}:/opt/homebrew/bin:/usr/local/bin"
if command -v node >/dev/null 2>&1 && node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)' 2>/dev/null; then
  exec node launcher.mjs "$@"
fi
runtime_root="${XDG_CACHE_HOME:-$HOME/.cache}/mind-your-own-traffic/node24-${runtime_os}-${runtime_arch}"
if [ ! -x "$runtime_root/bin/node" ]; then
  echo 'Downloading Node 24 LTS from nodejs.org into your user cache.'
  echo 'Its SHA-256 checksum will be checked before it runs. No system Node is replaced.'
  command -v curl >/dev/null || { echo 'Install curl using your system package manager, then retry.' >&2; exit 1; }
  if command -v sha256sum >/dev/null 2>&1; then checksum=sha256sum
  elif command -v shasum >/dev/null 2>&1; then checksum=shasum
  else echo 'Install sha256sum or shasum, then retry.' >&2; exit 1; fi
  umask 077
  mkdir -p -- "$(dirname -- "$runtime_root")"
  runtime_work=$(mktemp -d "$(dirname -- "$runtime_root")/download.XXXXXX")
  trap 'rm -rf -- "$runtime_work"' EXIT
  fetch() { curl --fail --show-error --location --proto '=https' --tlsv1.2 --connect-timeout 20 --retry 2 "$1" --output "$2"; }
  fetch https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt "$runtime_work/checksums"
  runtime_archive=$(awk -v suffix="-${runtime_os}-${runtime_arch}.tar.gz" '$2 ~ /^node-v24\.[0-9]+\.[0-9]+-/ && substr($2,length($2)-length(suffix)+1)==suffix {print $2}' "$runtime_work/checksums")
  if [[ ! "$runtime_archive" =~ ^node-v24\.[0-9]+\.[0-9]+-(darwin|linux)-(x64|arm64)\.tar\.gz$ ]]; then
    echo 'No matching official Node archive found. Install Node 22+ from nodejs.org and retry.' >&2; exit 1
  fi
  # Use the exact version from the checksum index, avoiding a latest-version race.
  runtime_version=${runtime_archive#node-}; runtime_version=${runtime_version%%-*}
  fetch "https://nodejs.org/dist/${runtime_version}/${runtime_archive}" "$runtime_work/$runtime_archive"
  awk -v file="$runtime_archive" '$2==file {print}' "$runtime_work/checksums" > "$runtime_work/selected.sha256"
  if [ "$checksum" = sha256sum ]; then (cd "$runtime_work" && sha256sum -c selected.sha256)
  else (cd "$runtime_work" && shasum -a 256 -c selected.sha256); fi
  mkdir "$runtime_work/unpacked"
  tar -xzf "$runtime_work/$runtime_archive" --strip-components=1 -C "$runtime_work/unpacked"
  "$runtime_work/unpacked/bin/node" -e 'process.exit(Number(process.versions.node.split(".")[0]) === 24 ? 0 : 1)'
  if [ -e "$runtime_root" ]; then echo "Incomplete runtime exists at $runtime_root; remove it and retry." >&2; exit 1; fi
  mv -- "$runtime_work/unpacked" "$runtime_root"
  rm -rf -- "$runtime_work"
  trap - EXIT
fi
export PATH="$runtime_root/bin:$PATH"
exec "$runtime_root/bin/node" launcher.mjs "$@"
