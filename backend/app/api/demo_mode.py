"""Legacy in-memory endpoints are available only by explicit local opt-in."""
import os
from fastapi import HTTPException


def require_demo_api():
    if os.getenv("ENABLE_DEMO_API", "false").lower() != "true":
        raise HTTPException(404, detail={"code": "DEMO_API_DISABLED", "hint": "Use /api/planning for persistent data."})
