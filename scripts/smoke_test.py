#!/usr/bin/env python3
"""Prueba rapida de la API (requiere backend en 127.0.0.1:8000)."""
from __future__ import annotations

import json
import sys
import urllib.error
import urllib.request

BASE = "http://127.0.0.1:8000"


def req(method: str, path: str, body: dict | None = None, headers: dict | None = None):
    data = None
    h = {"Content-Type": "application/json", **(headers or {})}
    if body is not None:
        data = json.dumps(body).encode()
    r = urllib.request.Request(f"{BASE}{path}", data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(r, timeout=5) as res:
            return res.status, json.loads(res.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        payload = e.read().decode()
        try:
            detail = json.loads(payload)
        except json.JSONDecodeError:
            detail = payload
        return e.code, detail


def main() -> int:
    code, body = req("GET", "/api/health")
    if code != 200:
        print("FAIL health", code, body)
        return 1
    print("OK health", body)

    code, body = req("GET", "/api/auth/csrf")
    if code != 200 or "csrf_token" not in body:
        print("FAIL csrf", code, body)
        return 1
    print("OK csrf")

    user = "smoke_test_user"
    code, body = req("POST", "/api/auth/register/start", {"username": user})
    if code not in (200, 409):
        print("FAIL register/start", code, body)
        return 1
    print("OK register/start", code)

    print("Smoke test passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
