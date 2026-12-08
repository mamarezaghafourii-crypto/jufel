"""Serve the public market feed and refresh it independently of the app."""

import json
import os
import shutil
import subprocess
import sys
import time
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

from market_retention import prune_prices


APP_ORIGIN = "https://mamarezaghafourii-crypto.github.io"
ROOT = Path(__file__).resolve().parent
SEED = ROOT / "seed.json"
EXTRACTOR = ROOT / "update-market.py"
DATA = Path(os.environ.get("RAILWAY_VOLUME_MOUNT_PATH", "/tmp/jufel-market"))
FEED = DATA / "market-prices.json"
INTERVAL = 15 * 60


def refresh_feed():
    while True:
        pending = DATA / "market-prices.pending.json"
        try:
            previous = json.loads(FEED.read_text(encoding="utf-8"))
            retained = prune_prices(previous, datetime.now(ZoneInfo("Asia/Tehran")).date())
            if retained != previous:
                pending.write_text(json.dumps(retained, ensure_ascii=False), encoding="utf-8")
                pending.replace(FEED)
                removed = len(previous["rows"]) - len(retained["rows"])
                print(f"Anguor cache cleanup checked: {removed} expired price rows removed", flush=True)
            shutil.copyfile(FEED, pending)
            command = [sys.executable, str(EXTRACTOR), "--out", str(pending)]
            source = os.environ.get("ANGUOR_SOURCE_URL")
            if source:
                command.extend(["--source-url", source])
            subprocess.run(command, check=True, timeout=40)
            pending.replace(FEED)
        except (OSError, subprocess.SubprocessError) as error:
            print(f"Market refresh failed: {error}", file=sys.stderr)
            # Readers always see a complete document, including during recovery.
            previous = json.loads(FEED.read_text(encoding="utf-8"))
            previous["status"] = "unavailable" if previous["rows"] else "expired"
            pending.write_text(json.dumps(previous, ensure_ascii=False), encoding="utf-8")
            pending.replace(FEED)
        time.sleep(INTERVAL)


class MarketHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/health":
            self.send_json(b'{"ok":true}')
        elif path == "/market-prices.json":
            self.send_json(FEED.read_bytes(), public=True)
        else:
            self.send_error(404)

    def send_json(self, body, public=False):
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if public:
            self.send_header("Access-Control-Allow-Origin", APP_ORIGIN)
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    DATA.mkdir(parents=True, exist_ok=True)
    if not FEED.exists():
        shutil.copyfile(SEED, FEED)
    with ThreadingHTTPServer(("0.0.0.0", int(os.environ.get("PORT", "8080"))), MarketHandler) as server:
        Thread(target=refresh_feed, daemon=True).start()
        server.serve_forever()
