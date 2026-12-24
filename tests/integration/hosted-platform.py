"""An isolated Platform with a deterministic loopback inference endpoint."""

import json
import socket
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from sys import argv
from threading import Thread

import uvicorn
from cryptography.fernet import Fernet
from hivelane.bootstrap import create_app
from hivelane.config import Settings


class Model(BaseHTTPRequestHandler):
    def do_POST(self):
        assert self.path == "/v1/chat/completions"
        query = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        assert query["model"] == "fixture"
        message = json.dumps({"type": "delivery", "body": "Use one cart ID per order."})
        self.send_response(200)
        self.end_headers()
        self.wfile.write(
            json.dumps({"choices": [{"message": {"content": message}}]}).encode()
        )


class Server(uvicorn.Server):
    async def startup(self, sockets=None):
        await super().startup(sockets)
        print(origin, flush=True)


with socket.socket() as sock, ThreadingHTTPServer(("127.0.0.1", 0), Model) as peer:
    sock.bind(("127.0.0.1", 0))
    origin = f"http://127.0.0.1:{sock.getsockname()[1]}"
    Thread(target=peer.serve_forever, daemon=True).start()
    app = create_app(
        Settings(
            data_dir=Path(argv[1]),
            web_dir=Path(argv[2]),
            site_origin=origin,
            mcp_public_url=origin,
            password_signup_enabled=True,
            hosted_skill_key=Fernet.generate_key().decode(),
            hosted_model="fixture",
            hosted_model_port=peer.server_port,
            hosted_model_label="Example model",
            hosted_harness_label="Example harness",
        )
    )
    config = uvicorn.Config(
        app, log_level="warning", access_log=False, timeout_graceful_shutdown=3
    )
    Server(config).run(sockets=[sock])
