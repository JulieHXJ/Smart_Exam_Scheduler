import json
from contextlib import nullcontext
from io import BytesIO
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.testclient import TestClient
from openpyxl import Workbook

from app.auth import core
from app.main import app


def test_five_pilot_logins_and_registration_import_over_https(monkeypatch):
    settings = {
        "EMAIL_TRANSPORT": "brevo", "BREVO_API_KEY": "example-key",
        "BREVO_SENDER_EMAIL": "sender@example.org", "AUTH_SECRET": "test-secret-" * 5,
        "AUTH_SECURE_COOKIE": "true", "ALLOWED_ADMIN_EMAILS": "pilot0@example.org",
        "ALLOWED_TEST_EMAILS": ",".join(f"pilot{i}@example.org" for i in range(1, 5)),
    }
    for key, value in settings.items():
        monkeypatch.setenv(key, value)
    sent = []

    def accept_email(request, *, timeout):
        assert request.full_url == "https://api.brevo.com/v3/smtp/email"
        assert request.method == "POST"
        assert request.get_header("Api-key") == "example-key"
        assert timeout == 10
        sent.append(json.loads(request.data))
        return nullcontext(SimpleNamespace(status=201))

    monkeypatch.setattr(core, "urlopen", accept_email)

    workbook = Workbook()
    workbook.active.append(["pnr", "Matrikelnummer", "psem", "pltxt1", "stg"])
    workbook.active.append([1234567, "SIM-001", 20262, "Simulated exam", "IIS"])
    stream = BytesIO()
    workbook.save(stream)

    with patch.multiple(core, _requests=core.defaultdict(core.deque), _sessions={}, _challenges={}):
        for i in range(5):
            email = f"pilot{i}@example.org"
            with TestClient(app, base_url="https://testserver") as session:
                assert session.get("/health").json() == {"status": "ok"}
                assert session.post("/api/auth/request-code", json={"email": email}).status_code == 200
                assert sent[-1]["to"] == [{"email": email}]
                assert sent[-1]["sender"]["email"] == "sender@example.org"
                code = sent[-1]["textContent"].splitlines()[0].rsplit(" ", 1)[1]
                response = session.post("/api/auth/verify-code", json={"email": email, "code": code})
                assert response.status_code == 200
                assert "Secure" in response.headers["Set-Cookie"]
                assert session.get("/api/auth/me").json() == {
                    "email": email, "role": "tester" if i else "admin",
                }

                upload = session.post(
                    "/api/imports/registrations/preview",
                    files={"file": ("sample.xlsx", stream.getvalue())},
                    data={"cycle_term": "WS 2026"},
                )
                assert upload.status_code == (403 if i else 200)
                if i == 0:
                    assert upload.json()["rows"][0]["students"] == 1
