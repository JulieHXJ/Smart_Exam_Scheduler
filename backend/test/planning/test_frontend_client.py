"""Exercise the actual Vite-loaded TypeScript client/store against FastAPI + PG."""
import os
from pathlib import Path
import shutil
import socket
import subprocess
from threading import Thread
import time

import pytest
import uvicorn

from app.main import app


def test_real_frontend_client_generate_edit_validate_confirm_stale_and_archive(client):
    frontend = Path(__file__).resolve().parents[3] / 'frontend'
    if not shutil.which('node') or not (frontend / 'node_modules/vite').exists():
        pytest.skip('npm ci in frontend and Node are required for the real-client integration test')
    sock = socket.socket();sock.bind(('127.0.0.1', 0))
    server = uvicorn.Server(uvicorn.Config(app, lifespan='off', log_level='error'))
    thread = Thread(target=server.run, kwargs={'sockets':[sock]}, daemon=True)
    thread.start()
    try:
        for _ in range(100):
            if server.started:
                break
            if not thread.is_alive():
                pytest.fail('local test API did not start')
            time.sleep(.02)
        else:
            pytest.fail('local test API startup timed out')
        url=f'http://127.0.0.1:{sock.getsockname()[1]}'
        result=subprocess.run(['node','test/support/planning-live-client.mjs'], cwd=frontend,
            env={**os.environ,'PLANNING_TEST_URL':url},capture_output=True,text=True,timeout=45)
        assert result.returncode==0,result.stdout+'\n'+result.stderr
        assert 'REAL_CLIENT_WORKFLOW_OK' in result.stdout
    finally:
        server.should_exit=True
        thread.join(timeout=10)
        sock.close()
