"""BrandCore's own text vectoriser: bge-m3 (multilingual, 8-bit ONNX, CPU), 1024-dim.

AWS Lambda calls handler() through a Function URL. Locally, the same handler
is served over HTTP (needs vectorizer/model/ - run get_model.sh once):
  VECTORIZER_TOKEN=<secret> vectorizer/.venv/bin/python vectorizer/app.py

POST {"text": "..."}  ->  {"vector": [1024 floats]}
"""
import base64
import hmac
import json
import os
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

TOKEN = os.environ.get("VECTORIZER_TOKEN", "")
MAX_CHARS = 20_000

MODEL_DIR = Path(__file__).parent / "model"
tokenizer = Tokenizer.from_file(str(MODEL_DIR / "tokenizer.json"))
tokenizer.enable_truncation(max_length=512)  # the app's chunks fit; the model allows 8192
session = ort.InferenceSession(str(MODEL_DIR / "model.onnx"), providers=["CPUExecutionProvider"])


def embed(text):
    enc = tokenizer.encode(text)
    hidden = session.run(None, {
        "input_ids": np.array([enc.ids], dtype=np.int64),
        "attention_mask": np.array([enc.attention_mask], dtype=np.int64),
    })[0]
    cls = hidden[0, 0]  # BGE pools on the [CLS] token, not the mean
    return (cls / np.linalg.norm(cls)).tolist()


def reply(status, payload):
    return {"statusCode": status, "headers": {"Content-Type": "application/json"}, "body": json.dumps(payload)}


def handler(event, _context=None):
    # SECURITY: the Function URL is public; this token is the only gate.
    auth = (event.get("headers") or {}).get("authorization", "")
    if not TOKEN or not hmac.compare_digest(auth.encode(), f"Bearer {TOKEN}".encode()):
        return reply(401, {"error": "unauthorized"})
    try:
        raw = event.get("body") or ""
        body = json.loads(base64.b64decode(raw) if event.get("isBase64Encoded") else raw)
        text = body["text"]
    except (ValueError, KeyError, TypeError):
        return reply(400, {"error": "body must be JSON with text"})
    if not isinstance(text, str) or not text.strip() or len(text) > MAX_CHARS:
        return reply(400, {"error": f"text must be 1-{MAX_CHARS} characters"})
    return reply(200, {"vector": embed(text.strip())})


if __name__ == "__main__":
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

    class Local(BaseHTTPRequestHandler):
        def do_POST(self):
            body = self.rfile.read(int(self.headers.get("Content-Length", 0))).decode("utf-8", "replace")
            res = handler({"headers": {k.lower(): v for k, v in self.headers.items()}, "body": body})
            data = res["body"].encode()
            self.send_response(res["statusCode"])
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, *_):
            pass

    port = int(os.environ.get("PORT", "8001"))
    print(f"[vectorizer] http://127.0.0.1:{port}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", port), Local).serve_forever()
