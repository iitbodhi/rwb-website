#!/usr/bin/env bash
# Checks every native library (.so) in an APK for 16 KB page-size support (Google Play's "could crash on 16 KB devices").
# Usage: check-16kb.sh path/to/app.apk   — prints OK / WARN per library, never fails the build.
apk="$1"
[ -f "$apk" ] || { echo "16 KB check: no APK at $apk"; exit 0; }
command -v readelf >/dev/null || { echo "16 KB check: readelf not installed, skipped"; exit 0; }
tmp=$(mktemp -d)
unzip -q -o "$apk" 'lib/arm64-v8a/*' 'lib/x86_64/*' -d "$tmp" 2>/dev/null
bad=0
for so in "$tmp"/lib/*/*.so; do
  [ -f "$so" ] || continue
  name="${so#$tmp/lib/}"
  info=$(readelf -lW "$so" 2>/dev/null)
  small=""; relro=""; ends=" "
  rows=$(echo "$info" | grep -E '^\s+(LOAD|GNU_RELRO)\s')
  while read -r t off va pa fs ms rest; do
    al="${rest##* }"
    # every LOAD segment must be aligned to 16 KB (0x4000) or more
    if [ "$t" = LOAD ]; then [ $((al)) -lt 16384 ] && small="$al"; ends="$ends$(( va + ms )) "; fi
  done <<< "$rows"
  while read -r t off va pa fs ms rest; do
    # the RELRO segment must end on a 16 KB boundary, or exactly where its LOAD segment ends (a suffix: also fine)
    if [ "$t" = GNU_RELRO ]; then e=$(( va + ms )); if [ $((e % 16384)) -ne 0 ] && [[ "$ends" != *" $e "* ]]; then relro=$(printf '0x%x' $e); fi; fi
  done <<< "$rows"
  if [ -n "$small" ] || [ -n "$relro" ]; then
    bad=1; echo "16 KB check: WARN $name${small:+ (LOAD align $small)}${relro:+ (RELRO ends at $relro)}"
  else
    echo "16 KB check: OK   $name"
  fi
done
rm -rf "$tmp"
[ $bad = 0 ] && echo "16 KB check: all native libraries support 16 KB pages"
exit 0
