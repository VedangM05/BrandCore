"""Standalone HTTP wrapper around crawl_agent.py, for hosting the crawler
on a platform that can run Python + a headless browser (Railway/Render/Fly)
separately from the main Node app on Vercel, which can't.

Deliberately stdlib-only (http.server, subprocess) - no FastAPI/uvicorn -
this wrapper does one thing (spawn crawl_agent.py, return its JSON stdout
over HTTP), and Python's ThreadingHTTPServer already handles concurrent
requests fine at this scale.

Run: CRAWLER_SERVICE_TOKEN=<secret> python3 server.py
The main app's dna.service.ts calls this same way, with
CRAWLER_SERVICE_URL=http://this-host:PORT and the same token.
"""
import json
import os
import subprocess
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("PORT", "8000"))
AUTH_TOKEN = os.environ.get("CRAWLER_SERVICE_TOKEN", "")
# .venv is built alongside this file by crawler/Dockerfile (same layout the
# main Dockerfile uses at the repo root - see requirements.txt's comment).
PYTHON_PATH = os.path.join(os.path.dirname(__file__), ".venv", "bin", "python")
SCRIPT_PATH = os.path.join(os.path.dirname(__file__), "crawl_agent.py")


def parse_crawl_output(stdout: str):
    """Scans crawl_agent.py's stdout bottom-up for its final JSON result
    line, ignoring any progress/log lines printed before it. Returns None
    if no valid result line is found."""
    for line in reversed(stdout.strip().splitlines()):
        line = line.strip()
        if line.startswith("{") and line.endswith("}"):
            try:
                candidate = json.loads(line)
            except json.JSONDecodeError:
                continue
            if "success" in candidate:
                return candidate
    return None


class Handler(BaseHTTPRequestHandler):
    def _send_json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            return self._send_json(200, {"status": "ok"})
        self._send_json(404, {"error": "not found"})

    def do_POST(self):
        if self.path != "/crawl":
            return self._send_json(404, {"error": "not found"})

        # SECURITY: without this check anyone who finds this service's URL
        # could make it fetch arbitrary sites at your expense (cost/abuse),
        # and every crawl already goes through the caller's own SSRF check
        # (ssrf.service.ts) before it ever reaches here - this token is the
        # only thing stopping requests that skip that caller entirely.
        if not AUTH_TOKEN or self.headers.get("Authorization") != f"Bearer {AUTH_TOKEN}":
            return self._send_json(401, {"error": "unauthorized"})

        try:
            length = int(self.headers.get("Content-Length", 0))
            body = json.loads(self.rfile.read(length) or b"{}")
            url = body.get("url")
        except (ValueError, json.JSONDecodeError):
            return self._send_json(400, {"error": "invalid JSON body"})

        if not url:
            return self._send_json(400, {"error": "url is required"})

        result = subprocess.run(
            [PYTHON_PATH, SCRIPT_PATH, url],
            capture_output=True,
            text=True,
            timeout=120,
        )
        if result.stderr:
            sys.stderr.write(f"[crawl_agent stderr]\n{result.stderr}\n")

        candidate = parse_crawl_output(result.stdout)
        if candidate is not None:
            status = 200 if candidate.get("success") else 502
            return self._send_json(status, candidate)

        self._send_json(502, {
            "success": False,
            "error": f"No valid JSON output from crawl_agent.py (exit {result.returncode})",
        })

    def log_message(self, fmt, *args):
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))


if __name__ == "__main__":
    if not AUTH_TOKEN:
        print("[crawler] WARNING: CRAWLER_SERVICE_TOKEN not set - /crawl will reject every request.", file=sys.stderr)
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print(f"[crawler] Listening on :{PORT}")
    server.serve_forever()
