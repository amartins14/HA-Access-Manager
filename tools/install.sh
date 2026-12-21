#!/bin/sh
# Manual installation over preconfigured SSH. Installs files and restarts Core once;
# it does not change any user, role or device. Usage: install.sh <zip> <sha256>
set -eu
archive=${1:?Expected uploaded ZIP path}
expected=${2:?Expected SHA256}
case "$expected" in *[!0-9a-f]*|'') exit 2;; esac
[ "${#expected}" -eq 64 ] || exit 2
root=${ACCESS_MANAGER_HOME:-/config/access_manager_install}  # backups and the install lock
target=/config/custom_components/access_manager
stamp=$(date -u +%Y%m%dT%H%M%SZ)
backup="$root/backups/$stamp"
mkdir -p "$root/backups" /config/custom_components
mkdir "$root/install-lock" || { echo 'Another Access Manager install is active' >&2; exit 1; }
trap 'rmdir "$root/install-lock"' EXIT
printf '%s  %s\n' "$expected" "$archive" | sha256sum -c -
version=$(ha core info --raw-json | jq -r '.data.version')
mkdir -p "$backup/staged"
unzip -q "$archive" -d "$backup/staged"
(cd "$backup/staged" && sha256sum -c SHA256SUMS)
# The integration sits at the zip root; packages up to 0.21.6 kept it under custom_components/.
content="$backup/staged"
[ -f "$content/manifest.json" ] || content="$backup/staged/custom_components/access_manager"
[ -f "$content/manifest.json" ] || exit 1
refuse() {
    echo "$1" >&2
    rm -rf "$backup/staged"
    rmdir "$backup"
    exit 1
}
# The auth bridge relies on HA internals; only run on the release lines this package was checked
# against: TESTED in its compat.py, a one-line tuple of "year.month" strings.
tested=$(sed -n 's/^TESTED *= *(\([^)]*\)).*/\1/p' "$content/compat.py" |
    grep -oE "[0-9]+\.[0-9]+" || true)
[ -n "$tested" ] || refuse 'Cannot read the tested HA versions from the package; not installing'
supported=false
accepted=
for line in $tested; do
    accepted="$accepted $line.*"
    case "$version" in "$line".*) supported=true;; esac
done
# $accepted holds patterns to print, so it is only ever expanded inside quotes.
[ "$supported" = true ] || refuse "Unsupported HA $version (this package accepts:$accepted); verify auth internals first"
had_previous=false
if [ -e "$target" ]; then
    [ -d "$target" ] && [ ! -L "$target" ] || exit 1
    cp -a "$target" "$backup/previous"
    had_previous=true
fi
printf '%s\n' "$had_previous" > "$backup/had-previous"
printf '%s\n' "$expected" > "$backup/archive-sha256"
rollback() {
    if [ -e "$target" ]; then mv "$target" "$backup/failed-install"; fi
    if [ "$had_previous" = true ]; then cp -a "$backup/previous" "$target"; fi
    ha core check
    ha core restart
    echo "Restored previous installation; failed candidate preserved at $backup/failed-install" >&2
}
if [ -e "$target" ]; then mv "$target" "$backup/replaced"; fi
cp -a "$content" "$target"
if ! ha core check; then rollback; exit 1; fi
if ! ha core restart; then rollback; exit 1; fi
healthy=false
for attempt in 1 2 3 4 5 6 7 8 9 10 11 12; do
    if ha core stats >/dev/null 2>&1; then healthy=true; break; fi
    sleep 5
done
if [ "$healthy" != true ]; then rollback; exit 1; fi
printf '%s\n' "$backup" > "$root/last-backup.txt"
echo "Access Manager files installed; backup: $backup"
