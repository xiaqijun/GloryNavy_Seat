"""Exercise the release script in a disposable tree, with no system services."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


# Use the real shell control flow. Replace every machine path and stub all
# service, network and database commands before loading the script.
STUBS = r"""
set -euo pipefail
if [[ "$CASE" != initial ]]; then
  ln -s "$PWD/opt/glorynavy/releases/v0.1.0" opt/glorynavy/current
  ln -s "$PWD/opt/glorynavy/releases/v0.1.0/bin/server" proc/11/exe
  if [[ "$CASE" != inactive ]]; then echo active > state; fi
fi
flock() { :; }
install() {
  if [[ "${MSYSTEM:-}" != "" && "$1" == -d ]]; then
    mkdir -p "${!#}"
  else
    command install "$@"
  fi
}
sleep() { :; }
stat() {
  if [[ "$CASE" == same_second && "$2" == %Z ]]; then
    if [[ "$3" == *seat.env ]]; then echo 900000000; else echo 1000000000; fi
  else
    command stat "$@"
  fi
}
curl() { [[ "$CASE" != not_ready ]]; }
python3() { "$TEST_PYTHON" "$@"; }
systemctl() {
  echo "$*" >> calls
  case "$1" in
    show)
      case "$*" in
        *MainPID*) echo 11 ;;
        *Timestamp*)
          case "$CASE" in
            old_config) echo '2000-01-01 UTC' ;;
            same_second) echo '@1000000000' ;;
            *) echo '2090-01-01 UTC' ;;
          esac ;;
        *ActiveState*) if [[ "$CASE" == busy ]]; then echo activating; else cat state; fi ;;
      esac ;;
    stop) echo inactive > state ;;
    start)
      [[ "$(cat etc/systemd/system/glorynavy.service)" == old ]] || return 54
      [[ "$(readlink -e opt/glorynavy/current)" == "$PWD/opt/glorynavy/releases/v0.1.0" ]] || return 55
      [[ "$CASE" != restart_failed ]] || return 56
      echo active > state ;;
    enable)
      if [[ "$*" == *'--now glorynavy.service' ]]; then
        echo 'migration-start' >> calls
        [[ "$CASE" != migrate_failed ]] || return 57
      fi ;;
  esac
}
docker() {
  case "$*" in
    *pg_database_size*) if [[ "$CASE" == no_space ]]; then echo 99999999999999999; else echo 1000; fi ;;
    *pg_dump*)
      case "$CASE" in
        interrupted) kill -TERM "$$" ;;
        changed_env) echo changed >> etc/glorynavy/seat.env; return 51 ;;
        changed_link) ln -sfn "$PWD/opt/glorynavy/releases/v0.2.0" opt/glorynavy/current; return 51 ;;
        dump_failed|inactive|old_config|restart_failed|same_second) echo partial; return 51 ;;
        empty) return 0 ;;
      esac
      echo archive ;;
    *pg_restore*) [[ "$CASE" != corrupt ]] ;;
    *) return 52 ;;
  esac
}
"""


class ActivationTests(unittest.TestCase):
    def activate(self, case):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        paths = ["run/lock", "etc/systemd/system", "etc/glorynavy", "proc/11", "var/backups/glorynavy"]
        for directory in paths:
            (root / directory).mkdir(parents=True)
        for v in ("v0.1.0", "v0.2.0"):
            release = root / "opt/glorynavy/releases" / v
            (release / "bin").mkdir(parents=True)
            for name in ("server", "migrate", "jobs-migrate"):
                (release / "bin" / name).write_text("binary")
        (release / "deploy").mkdir()
        for name in ("compose.database.yaml", "api-firewall.sh", "glorynavy-network.service",
                     "glorynavy-database.service", "glorynavy.service", "provision-database.py"):
            (release / "deploy" / name).write_text("# new")
        (release / "release.json").write_text(json.dumps({"source_branch": "main", "source_dirty": False}))
        (root / "etc/glorynavy/seat.env").write_text("TEST=private-placeholder")
        if case != "initial":
            (root / "etc/systemd/system/glorynavy.service").write_text("old")
            previous = root / "opt/glorynavy/releases/v0.1.0/deploy"
            previous.mkdir()
            (previous / "glorynavy.service").write_text("old")
        (root / "state").write_text("inactive")
        (root / "calls").touch()
        script = Path(__file__).with_name("activate-release.sh").read_text()
        for prefix in ("opt", "etc", "var", "run", "proc"):
            script = script.replace(f"/{prefix}/", f"$sandbox/{prefix}/")
        body = STUBS + """
sandbox="$PWD"
(cd opt/glorynavy/releases/v0.2.0 && sha256sum release.json > SHA256SUMS)
""" + script
        bash = os.environ.get("TEST_BASH") or shutil.which("bash")
        env = dict(os.environ, CASE=case, TEST_PYTHON=Path(sys.executable).as_posix(), MSYS="winsymlinks:sys")
        if os.name == "nt":
            env["MSYSTEM"] = "MINGW64"
        (root / "test.sh").write_text(body, encoding="utf-8", newline="\n")
        result = subprocess.run([bash, "--noprofile", "--norc", "test.sh", "v0.2.0"],
                                cwd=root, env=env, capture_output=True, encoding="utf-8", errors="replace", timeout=30)
        self.assertNotIn("private-placeholder", result.stderr + result.stdout)
        calls = (root / "calls").read_text().splitlines()
        return root, result, calls

    def test_recovers_old_service_before_cutover(self):
        for case in ("dump_failed", "empty", "corrupt", "interrupted", "restart_failed", "same_second"):
            with self.subTest(case=case):
                root, result, calls = self.activate(case)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("stop glorynavy.service", calls, result.stderr)
                self.assertEqual(calls.count("start glorynavy.service"), 1, result.stderr)
                self.assertNotIn("migration-start", calls)
                self.assertFalse(list((root / "var/backups/glorynavy").glob("*.dump")))
                if case == "restart_failed":
                    self.assertIn("recovery failed", result.stderr)
                else:
                    self.assertEqual((root / "state").read_text().strip(), "active")

    def test_preflight_failure_keeps_service_running(self):
        for case in ("no_space", "busy"):
            with self.subTest(case=case):
                _, result, calls = self.activate(case)
                self.assertNotEqual(result.returncode, 0)
                self.assertNotIn("stop glorynavy.service", calls)
                self.assertNotIn("start glorynavy.service", calls)

    def test_never_restarts_on_uncertain_state_or_after_cutover(self):
        for case in ("inactive", "old_config", "changed_env", "changed_link", "migrate_failed", "not_ready"):
            with self.subTest(case=case):
                _, result, calls = self.activate(case)
                self.assertNotEqual(result.returncode, 0)
                self.assertNotIn("start glorynavy.service", calls)
                if case in ("migrate_failed", "not_ready"):
                    self.assertIn("migration-start", calls, result.stderr)

    def test_success_and_initial_activation(self):
        for case in ("ok", "initial"):
            with self.subTest(case=case):
                root, result, calls = self.activate(case)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(calls.count("migration-start"), 1)
                self.assertNotIn("start glorynavy.service", calls)
                backup = root / "var/backups/glorynavy"
                self.assertEqual(len(list(backup.glob("*.dump"))), 1)
                self.assertEqual(len(list(backup.glob("*.env"))), 1)
                if case == "ok":
                    meta = next(backup.glob("*.meta.json"))
                    self.assertEqual(json.loads(meta.read_text())["backend_release"], "v0.1.0")


if __name__ == "__main__":
    unittest.main()
