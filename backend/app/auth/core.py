"""Small, single-process email OTP MVP. Use shared persistent storage for production."""
import hashlib
import hmac
import json
import os
import secrets
import smtplib
import ssl
import string
import threading
import time
from collections import defaultdict, deque
from email.message import EmailMessage
from html import escape
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from fastapi import Cookie, Depends, HTTPException

ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no 0/O/1/I
TTL_SECONDS = 300
SESSION_SECONDS = 8 * 60 * 60
MAX_ATTEMPTS = 5
_lock = threading.RLock()
_challenges = {}  # email -> {digest, expires, attempts}
_sessions = {}  # token digest -> {email, expires}
_requests = defaultdict(deque)  # per email and IP

def allowed_accounts():
    accounts = {}
    for role, legacy_key in (("tester", "ALLOWED_TEST_EMAIL"), ("admin", "ALLOWED_ADMIN_EMAIL")):
        for key in (legacy_key, f"{legacy_key}S"):
            for value in os.getenv(key, "").split(","):
                if email := value.strip().casefold():
                    accounts[email] = role
    return accounts

def signing_key():
    value = os.getenv("AUTH_SECRET", "")
    if len(value) < 32:
        raise RuntimeError("AUTH_SECRET must be set to a random secret of at least 32 characters")
    return value.encode()

def digest(value):
    return hmac.new(signing_key(), value.encode(), hashlib.sha256).hexdigest()

def generate_code():
    return "".join(secrets.choice(ALPHABET) for _ in range(6))

def _send_brevo(email, subject, body):
    api_key = os.getenv("BREVO_API_KEY", "").strip()
    sender = os.getenv("BREVO_SENDER_EMAIL", "").strip()
    if not api_key or not sender:
        raise RuntimeError("Brevo requires BREVO_API_KEY and BREVO_SENDER_EMAIL")
    html_body = escape(body).replace("\n", "<br>")
    payload = {
        "sender": {"email": sender, "name": "Smart Exam"},
        "to": [{"email": email}],
        "subject": subject,
        "textContent": body,
        "htmlContent": f"<p>{html_body}</p>",
    }
    request = Request(
        "https://api.brevo.com/v3/smtp/email",
        data=json.dumps(payload).encode(),
        headers={"api-key": api_key, "Content-Type": "application/json", "Accept": "application/json"},
        method="POST",
    )
    try:
        with urlopen(request, timeout=10) as response:
            if response.status != 201:
                raise RuntimeError(f"Brevo rejected the sign-in email (HTTP {response.status})")
    except HTTPError as error:
        raise RuntimeError(f"Brevo rejected the sign-in email (HTTP {error.code})") from None
    except OSError:
        raise RuntimeError("Could not reach Brevo to send the sign-in email") from None

def send_code(email, code):
    subject = "Smart Exam sign-in code"
    body = f"Your sign-in code is: {code}\nIt expires in 5 minutes.\n"
    transport = os.getenv("EMAIL_TRANSPORT", "smtp").strip().lower()
    if transport == "brevo":
        _send_brevo(email, subject, body)
        return
    if transport != "smtp":
        raise RuntimeError("EMAIL_TRANSPORT must be smtp or brevo")
    host = os.getenv("SMTP_HOST", "localhost")
    port = int(os.getenv("SMTP_PORT", "1025"))
    sender = os.getenv("SMTP_FROM", "Smart Exam <login@example.invalid>")
    msg = EmailMessage()
    msg["From"] = sender
    msg["To"] = email
    msg["Subject"] = subject
    msg.set_content(body)
    with smtplib.SMTP(host, port, timeout=10) as smtp:
        if os.getenv("SMTP_STARTTLS", "false").lower() == "true":
            smtp.starttls(context=ssl.create_default_context())
        username = os.getenv("SMTP_USERNAME")
        if username:
            smtp.login(username, os.environ["SMTP_PASSWORD"])
        smtp.send_message(msg)

def check_rate_limit(key, now, limit):
    records = _requests[key]
    while records and records[0] <= now - 3600:
        records.popleft()
    if len(records) >= limit:
        raise HTTPException(status_code=429, detail="Too many requests; try again later")
    records.append(now)

def request_code(email, ip):
    normalized = email.strip().casefold()
    now = time.time()
    with _lock:
        check_rate_limit("ip:" + ip, now, 30)
        check_rate_limit("email:" + normalized, now, 10)
        if normalized not in allowed_accounts():
            return  # generic response, do not reveal whitelist
        code = generate_code()
        # Don't persist a challenge unless the email is accepted by the email provider.
        send_code(normalized, code)
        _challenges[normalized] = {
            "digest": digest(normalized + ":" + code),
            "expires": now + TTL_SECONDS,
            "attempts": 0,
        }

def verify_code(email, code, ip):
    normalized = email.strip().casefold()
    now = time.time()
    with _lock:
        check_rate_limit("verify-ip:" + ip, now, 60)
        challenge = _challenges.get(normalized)
        if not challenge or normalized not in allowed_accounts() or now >= challenge["expires"]:
            _challenges.pop(normalized, None)
            raise HTTPException(status_code=401, detail="Invalid or expired code")
        challenge["attempts"] += 1
        if challenge["attempts"] > MAX_ATTEMPTS:
            _challenges.pop(normalized, None)
            raise HTTPException(status_code=401, detail="Invalid or expired code")
        valid = hmac.compare_digest(challenge["digest"], digest(normalized + ":" + code.upper()))
        if not valid:
            if challenge["attempts"] >= MAX_ATTEMPTS:
                _challenges.pop(normalized, None)
            raise HTTPException(status_code=401, detail="Invalid or expired code")
        del _challenges[normalized]  # one-time use
        token = secrets.token_urlsafe(32)
        _sessions[digest(token)] = {"email": normalized, "expires": now + SESSION_SECONDS}
        return token

def get_current_user(smart_exam_session: str | None = Cookie(default=None)):
    if not smart_exam_session:
        raise HTTPException(status_code=401, detail="Not authenticated")
    with _lock:
        key = digest(smart_exam_session)
        entry = _sessions.get(key)
        if not entry or entry["expires"] <= time.time():
            _sessions.pop(key, None)
            raise HTTPException(status_code=401, detail="Session expired")
        role = allowed_accounts().get(entry["email"])
        if not role:
            raise HTTPException(status_code=403, detail="Account not allowed")
        return {"email": entry["email"], "role": role}

def require_admin(user=Depends(get_current_user)):
    if user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    return user

def logout(token):
    if token:
        with _lock:
            _sessions.pop(digest(token), None)
