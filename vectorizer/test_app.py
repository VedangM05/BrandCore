"""Self-check, needs vectorizer/model/. Run: vectorizer/.venv/bin/python vectorizer/test_app.py"""
import base64
import json

import numpy as np

import app

app.TOKEN = "t"


def call(body, token="t", **extra):
    res = app.handler({"headers": {"authorization": f"Bearer {token}"}, "body": body, **extra})
    return res["statusCode"], json.loads(res["body"])


def vec(text):
    status, out = call(json.dumps({"text": text}))
    assert status == 200, out
    return np.array(out["vector"])


assert call("{}", token="wrong")[0] == 401
assert call("{}", token="é")[0] == 401
app.TOKEN = ""
assert call("{}", token="")[0] == 401  # unset token must reject, not allow
app.TOKEN = "t"
for bad in ("", "nope", "[]", "{}", '{"text":" "}', '{"text":5}', json.dumps({"text": "a" * 20_001})):
    assert call(bad)[0] == 400, bad

q = vec("How do I get my money back?")
assert q.shape == (1024,) and abs(np.linalg.norm(q) - 1) < 1e-5
refund, office = vec("Refunds are issued within 14 days of purchase."), vec("Our office is in Mumbai.")
for question in (q, vec("मुझे मेरे पैसे वापस कैसे मिलेंगे?")):
    assert question @ refund > question @ office + 0.1
assert vec("word " * 3000).shape == (1024,)  # over 512 tokens truncates
b64 = base64.b64encode(b'{"text":"a"}').decode()
assert call(b64, isBase64Encoded=True)[0] == 200
print("OK")
