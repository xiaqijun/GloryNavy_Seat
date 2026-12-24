"""Exercise the real SeAT edge locations on loopback, with two local web builds."""
import argparse
import hashlib
import http.client
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import re
import shutil
import socket
import subprocess
import tempfile
from threading import Thread
import time

DEPLOY = Path(__file__).resolve().parent
HOST = "127.0.0.1"
PUBLIC_PATHS = (
    "/", "/en/", "/recruitment/", "/en/recruitment/",
    "/fleet-activity/", "/en/fleet-activity/",
    "/chinese-corps/", "/en/chinese-corps/",
    "/frt-recruitment/", "/en/frt-recruitment/",
    "/new-pilots/", "/en/new-pilots/",
)
DISCOVERY = ("robots.txt", "sitemap.xml", "llms.txt")


def check(ok, message):
    if not ok:
        raise RuntimeError(message)


class LocalCallback(BaseHTTPRequestHandler):
    # Only a probe for proxy forwarding and caching. No SSO codes or credentials.
    def do_GET(self):
        if (self.path != "/api/v1/eve/callback" or self.headers.get("Host") != "seat.glorynavy.com"
                or self.headers.get("X-Forwarded-Proto") != "https"):
            self.send_error(400)
            return
        self.server.calls += 1
        self.send_response(303)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Location", "/account")
        self.end_headers()

    def log_message(self, *args):
        pass


def configure(root, port, backend):
    edge = (DEPLOY / "edge-https.conf").read_text(encoding="utf-8")
    proxy = (DEPLOY / "edge-api-proxy.conf").read_text(encoding="utf-8")
    # Keep the static locations and generic proxy intact. No TLS, 1Panel,
    # upstream integrations, real domains for outbound requests, or access logs.
    static = edge[edge.index("    location /assets/ {"):]
    previous = "/www/sites/seat.kisectool.com/previous-static/web"
    check(static.count(previous) == 1, "unexpected previous asset root")
    static = static.replace(previous, "previous-static/web")
    api = proxy[proxy.index("location ^~ /api/ {"):]
    check(re.findall(r"proxy_pass\s+([^;]+)", api + static) == ["http://glorynavy_api"],
          "unexpected upstream in test configuration")
    for name in ["logs", "temp"]:
        (root / name).mkdir()
    (root / "nginx.conf").write_text(f"""
daemon off;
master_process off;
worker_processes 1;
events {{ worker_connections 128; }}
http {{
    access_log off;
    types {{ text/html html; text/css css; application/javascript js; }}
    upstream glorynavy_api {{ server {HOST}:{backend}; }}
    server {{
        listen {HOST}:{port};
        server_name seat.glorynavy.com;
        root current/web;
        {api}
        {static}
}}
""", encoding="utf-8")


def prepare(source, target, member):
    web = target / "web"
    web.mkdir(parents=True)
    check((source / "member.html").is_file() == member, "wrong build for " + target.name)
    documents = ["app.html"] + (["member.html"] if member else [])
    for path in PUBLIC_PATHS:
        name = path.lstrip("/") + "index.html"
        # A baseline made before the bilingual release may only contain "/".
        if member or path == "/" or (source / name).is_file():
            documents.append(name)
    for name in [*documents, *DISCOVERY]:
        (web / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source / name, web / name)
    shutil.copytree(source / "assets", web / "assets")
    hashes = {}
    for asset in (web / "assets").iterdir():
        check(re.fullmatch(r"[\w.-]+-[\w-]{8}\.(js|css)", asset.name, re.ASCII),
              "unexpected bundle name " + asset.name)
        hashes["/assets/" + asset.name] = hashlib.sha256(asset.read_bytes()).digest()
    check(hashes, "empty asset directory")
    for name in documents:
        doc = (web / name).read_text(encoding="utf-8")
        refs = re.findall(r'(?:src|href)="(/assets/[^"]+)"', doc)
        check(refs and all(ref in hashes for ref in refs), "missing dependency in " + name)
    return hashes


def check_public_routes(get, web):
    for path in PUBLIC_PATHS:
        file = web / path.lstrip("/") / "index.html"
        status, headers, body = get(path + "?test=1")
        if not file.is_file():
            check(status == 404, "missing public page fell back to SPA " + path)
            continue
        check(status == 200 and body == file.read_bytes(), "wrong public page " + path)
        check(headers.get("Cache-Control") == "no-cache", "cached public HTML " + path)
        check(not headers.get("X-Robots-Tag") and b"noindex" not in body,
              "blocked public HTML " + path)
        check(b"data-prerendered" in body and b"application/ld+json" in body,
              "missing public content " + path)
        aliases = [path + "index.html"]
        if path != "/":
            aliases.append(path.rstrip("/"))
        for alias in aliases:
            code, headers, _ = get(alias + "?test=2")
            check(code == 301 and headers.get("Location") == "https://seat.glorynavy.com" + path + "?test=2",
                  "invalid redirect " + alias)
    for name in DISCOVERY:
        status, headers, body = get("/" + name)
        check(status == 200 and body == (web / name).read_bytes(), "wrong discovery file " + name)
        check(headers.get("Cache-Control") == "max-age=3600", "unexpected expiry " + name)
    for path in ["/en/account", "/en/settings/", "/recruitment/other", "/fleet-activity-old"]:
        status, headers, body = get(path)
        check(status == 200 and headers.get("X-Robots-Tag") == "noindex, nofollow"
              and body == (web / "app.html").read_bytes(), "unexpected public path " + path)


def exercise(port, backend, root, old, new):
    client = http.client.HTTPConnection(HOST, port, timeout=5)

    def get(path, etag=None):
        client.request("GET", path, headers={"If-None-Match": etag} if etag else {})
        resp = client.getresponse()
        return resp.status, resp.headers, resp.read()

    validators = {}
    all_assets = {**old, **new}
    check(all(all_assets[k] == v for k, v in old.items()), "conflicting immutable assets")
    try:
        for stage in ["original", "candidate", "rollback"]:
            if stage == "candidate":
                (root / "current").rename(root / "previous-static")
                (root / "candidate").rename(root / "current")
            if stage == "rollback":
                (root / "current").rename(root / "candidate")
                (root / "previous-static").rename(root / "current")
                (root / "candidate").rename(root / "previous-static")
            member = stage == "candidate"
            check_public_routes(get, root / "current/web")
            for path in ["/", "/login", "/account", "/workspace", "/wallet?part=journal", "/member.html"]:
                name = "index.html" if path == "/" else "app.html"
                if member and path == "/member.html":
                    name = "member.html"
                status, headers, body = get(path, validators.get(path))
                check(status == 200 and body == (root / "current/web" / name).read_bytes(),
                      f"{stage} {path} stale document or wrong route ({status})")
                check(headers.get("Cache-Control") == "no-cache", "cached HTML " + path)
                if path != "/":
                    check(headers.get("X-Robots-Tag") == "noindex, nofollow", "robots " + path)
                check((b"data-live-member" in body) == (name == "member.html"), "wrong member entry")
                check((b"data-prerendered" in body) == (name == "index.html"), "wrong homepage")
                validators[path] = headers["ETag"]
                check(validators[path] and get(path, validators[path])[0] == 304, "validator " + path)

            assets = old if stage == "original" else all_assets
            for path, digest in assets.items():
                status, headers, body = get(path)
                check(status == 200 and hashlib.sha256(body).digest() == digest,
                      f"{stage} missing or corrupt {path} ({status})")
                check(headers.get("Cache-Control") == "max-age=31536000", "asset expiry " + path)
            if stage != "original":
                for name in ["plain.js", "test-00000000.js.map", "test.html"]:
                    (root / "previous-static/web/assets" / name).write_bytes(b"fixture")
                    check(get("/assets/" + name)[0] == 404, "unexpected fallback " + name)
                    (root / "previous-static/web/assets" / name).unlink()
            for bad in ["missing-00000000.js", "plain.js", "test-00000000.js.map", "test.html"]:
                check(get("/assets/" + bad)[0] == 404, "unexpected asset fallback " + bad)
            before = backend.calls
            for _ in range(2):
                status, headers, _ = get("/api/v1/eve/callback")
                check(status == 303 and headers.get("Location") == "/account"
                      and headers.get("Referrer-Policy") == "no-referrer"
                      and headers.get("Cache-Control") == "no-store", "unexpected callback proxy response")
            check(backend.calls == before + 2, "callback was cached")
            print(f"PASS {stage}: public routes, discovery files, app shell, {len(assets)} assets, "
                  "4 missing files, 2 callback probes")
    finally:
        client.close()


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--nginx", required=True, type=Path)
    parser.add_argument("baseline", type=Path)
    parser.add_argument("candidate", type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="seat-edge-") as tmp, HTTPServer((HOST, 0), LocalCallback) as api:
        root = Path(tmp)
        old = prepare(args.baseline, root / "current", False)
        new = prepare(args.candidate, root / "candidate", True)
        with socket.socket() as reserve:
            reserve.bind((HOST, 0))
            port = reserve.getsockname()[1]
            configure(root, port, api.server_port)
        api.calls = 0
        cmd = [str(args.nginx.resolve(strict=True)), "-p", "./", "-c", "nginx.conf"]
        subprocess.run(cmd + ["-t"], cwd=root, check=True, timeout=10)
        Thread(target=api.serve_forever, daemon=True).start()
        with subprocess.Popen(cmd, cwd=root) as gateway:
            try:
                for _ in range(100):
                    check(gateway.poll() is None, "nginx exited unexpectedly")
                    try:
                        with socket.create_connection((HOST, port), timeout=0.1):
                            break
                    except OSError:
                        time.sleep(0.05)
                else:
                    raise RuntimeError("local nginx did not start")
                exercise(port, api, root, old, new)
            finally:
                gateway.terminate()
                gateway.wait(timeout=10)
                api.shutdown()


if __name__ == "__main__":
    run()
