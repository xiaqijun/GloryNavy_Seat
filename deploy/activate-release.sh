#!/bin/bash
# Run as root after uploading and verifying a release, and provisioning secrets.
set -euo pipefail
exec 9>/run/lock/glorynavy-storage.lock
flock 9
version=${1:?Usage: activate-release.sh v0.1.0[-suffix]}
[[ "$version" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[A-Za-z0-9.-]+)?$ ]] || exit 2
release=/opt/glorynavy/releases/$version
test -d "$release"
test -s /etc/glorynavy/seat.env
(cd "$release" && test -s release.json)
source_branch=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("source_branch", ""))' "$release/release.json")
source_dirty=$(python3 -c 'import json,sys; value=json.load(open(sys.argv[1])).get("source_dirty"); print("unknown" if value is None else str(value).lower())' "$release/release.json")
if [[ -z "$source_branch" || "$source_dirty" == "unknown" ]]; then
  if [[ "${ALLOW_LEGACY_RELEASE:-}" != "1" ]]; then
    printf 'Refusing production activation: release has no main-branch provenance; set ALLOW_LEGACY_RELEASE=1 only for an approved historical rollback\n' >&2
    exit 3
  fi
  printf 'Warning: activating historical release without branch provenance (explicit rollback override)\n' >&2
elif [[ "$source_branch" != "main" || "$source_dirty" != "false" ]]; then
  printf 'Refusing production activation: release must be built from a clean main branch (branch=%s dirty=%s)\n' "$source_branch" "$source_dirty" >&2
  exit 3
fi
(cd "$release" && sha256sum --quiet -c SHA256SUMS)
chmod 0755 "$release"/bin/*
install -m 0644 "$release/deploy/compose.database.yaml" /etc/glorynavy/compose.database.yaml
install -m 0755 "$release/deploy/api-firewall.sh" /etc/glorynavy/api-firewall.sh
test -s "$release/deploy/glorynavy.service"
for exe in server migrate jobs-migrate; do test -s "$release/bin/$exe"; done
for tool in docker systemctl curl sha256sum readlink ln mv cp mktemp stat date seq rm; do command -v "$tool" >/dev/null; done
# Keep the running API's unit untouched until current points to the new release.
for unit in glorynavy-database glorynavy-network; do
  install -m 0644 "$release/deploy/$unit.service" "/etc/systemd/system/$unit.service"
done
systemctl daemon-reload
systemctl enable --now glorynavy-database.service glorynavy-network.service
python3 "$release/deploy/provision-database.py"

current=/opt/glorynavy/current
service_file=/etc/systemd/system/glorynavy.service
settings=/etc/glorynavy/seat.env
backup_dir=/var/backups/glorynavy
db=(docker compose -f /etc/glorynavy/compose.database.yaml exec -T db)
install -d -m 0700 "$backup_dir"
umask 077
stamp=$(date -u +%Y%m%dT%H%M%SZ)
backup="$backup_dir/before-$version-$stamp"
for name in "$backup.dump" "$backup.env" "$backup.meta.json" "$current.next"; do
  [[ ! -e "$name" && ! -L "$name" ]] || { echo 'Activation path already exists; inspect the previous attempt' >&2; exit 1; }
done
# A custom dump may be smaller than the database. Use the last complete dump
# as a second estimate, never as evidence that this dump will actually fit.
db_size=$("${db[@]}" psql -XAtq -v ON_ERROR_STOP=1 -U postgres -d glorynavy -c 'SELECT pg_database_size(current_database())')
python3 - "$backup_dir" "$db_size" "$settings" <<'PY'
from pathlib import Path
import shutil, sys
root = Path(sys.argv[1])
estimate = int(sys.argv[2])
if estimate <= 0:
    raise SystemExit("Invalid database size")
for dump in sorted(root.glob("before-*.dump"), key=lambda p: p.stat().st_mtime, reverse=True):
    config = dump.with_suffix(".env")
    if all(not p.is_symlink() and p.is_file() and p.stat().st_size for p in (dump, config)):
        estimate = min(estimate, dump.stat().st_size)
        break
if shutil.disk_usage(root).free <= estimate + Path(sys.argv[3]).stat().st_size:
    raise SystemExit("Insufficient backup space; service not stopped")
PY

previous=
if [[ -e "$current" || -L "$current" ]]; then
  test -L "$current"
  previous=$(readlink -e "$current")
  [[ "${previous%/*}" == /opt/glorynavy/releases && -d "$previous" ]]
fi
was_active=0
state=inactive
if [[ -n "$previous" || -e "$service_file" ]]; then
  state=$(systemctl show -p ActiveState --value glorynavy.service)
fi
if [[ "$state" == active ]]; then
  was_active=1
  test -n "$previous"
  pid=$(systemctl show -p MainPID --value glorynavy.service)
  [[ "$pid" =~ ^[1-9][0-9]*$ && "$(readlink -e "/proc/$pid/exe")" == "$previous/bin/server" ]]
  original=$(sha256sum "$settings" "$service_file")
  # If settings were already replaced after the API started, the old binary
  # may not be compatible with them, even when the file stays unchanged now.
  started=$(LC_ALL=C TZ=UTC systemctl show -p ExecMainStartTimestamp --value glorynavy.service)
  test -n "$started"
  started_at=$(LC_ALL=C date -d "$started" +%s)
  config_changed=$(stat -c %Z "$settings")
  unit_changed=$(stat -c %Z "$service_file")
  # Installing the versioned unit and starting its process often take place
  # in the same second. Only that exact unit can resolve a timestamp tie.
  if (( config_changed >= started_at || unit_changed > started_at )) ||
     { (( unit_changed == started_at )) && ! cmp -s "$service_file" "$previous/deploy/glorynavy.service"; }; then
    echo 'Pre-existing changes to API settings or unit; automatic restart disabled' >&2
    original=
  fi
elif [[ "$state" != inactive && "$state" != failed ]]; then
  echo 'API state is not stable; wait for the current operation to finish' >&2
  exit 1
fi

wait_ready() {
  for attempt in $(seq 1 30); do
    if curl --fail --silent --max-time 2 http://10.233.53.209:18080/health/ready >/dev/null; then
      return 0
    fi
    sleep 2
  done
  return 1
}

# An interrupted mv may already have committed the link. Never switch it back:
# once the new unit starts, Goose or River may have advanced the database.
finish_activation() {
  local status=$?
  trap - EXIT
  trap '' HUP INT TERM
  if [[ -n "${partial:-}" && -f "$partial" ]]; then
    rm -f -- "$partial" || echo 'Incomplete backup needs manual cleanup' >&2
  fi
  if (( status != 0 )); then
    if [[ "$phase" == switched ]]; then
      echo 'Failure after cutover; inspect unit and migrations. No automatic rollback.' >&2
    elif (( was_active )); then
      if [[ -z "$original" || "$(readlink -e "$current")" != "$previous" || "$(sha256sum "$settings" "$service_file")" != "$original" ]]; then
        echo 'Recovery skipped: release, unit or configuration changed; inspect manually' >&2
      elif systemctl start glorynavy.service && wait_ready; then
        echo 'Activation aborted before cutover; previous API is ready' >&2
      else
        echo 'Previous API recovery failed; inspect glorynavy.service immediately' >&2
      fi
    fi
  fi
  exit "$status"
}

partial=
phase=backup
trap finish_activation EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
if (( was_active )); then systemctl stop glorynavy.service; fi
partial=$(mktemp "$backup.partial.XXXXXXXX")
"${db[@]}" pg_dump -U postgres -d glorynavy -Fc > "$partial"
test -s "$partial"
"${db[@]}" pg_restore --list < "$partial" >/dev/null
cp "$settings" "$backup.env"
test -s "$backup.env"
if [[ -n "$previous" ]]; then
  python3 - "$backup.meta.json" "${previous##*/}" <<'PY'
import json, sys
with open(sys.argv[1], 'x') as f:
    json.dump({'backend_release': sys.argv[2]}, f)
PY
fi
mv -T "$partial" "$backup.dump"
partial=
if [[ -n "$previous" ]]; then
  [[ "$(readlink -e "$current")" == "$previous" ]]
else
  [[ ! -e "$current" && ! -L "$current" ]]
fi
ln -s "$release" "$current.next"
mv -Tf "$current.next" "$current"
phase=switched
install -m 0644 "$release/deploy/glorynavy.service" "$service_file"
systemctl daemon-reload
systemctl enable --now glorynavy.service
wait_ready
printf 'Release %s is ready\n' "$version"
