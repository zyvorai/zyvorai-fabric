# SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import json
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from uuid import uuid4

from sentra_agent import Client, RuntimeAPIError


class Handler(BaseHTTPRequestHandler):
    def handle_request(self):
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        self.server.calls.append((self.command, self.path, self.headers.get("Authorization"),
                                  json.loads(body) if body else None))
        code, data = self.server.reply
        self.send_response(code)
        if code == 302:
            self.send_header("Location", "/elsewhere")
        self.end_headers()
        self.wfile.write(data)

    do_GET = do_POST = do_DELETE = handle_request

    def log_message(self, *args):
        pass


class ClientTest(unittest.TestCase):
    def setUp(self):
        self.server = HTTPServer(("127.0.0.1", 0), Handler)
        self.server.calls = []
        thread = threading.Thread(target=self.server.serve_forever, args=(0.01,))
        thread.start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(thread.join)
        self.addCleanup(self.server.shutdown)
        self.client = Client(f"http://127.0.0.1:{self.server.server_port}/api/", token="test")

    def test_lifecycle(self):
        sid = str(uuid4())
        path = "/api/v1/sessions"
        self.server.reply = 201, json.dumps({"id": sid}).encode()
        session = self.client.create_session("echo", False, request_id="retry")
        self.assertEqual(session["id"], sid)
        self.assertEqual(self.server.calls[-1], ("POST", path, "Bearer test",
                         {"agent": "echo", "input": False, "request_id": "retry"}))
        path += "/" + sid
        self.client.get_session(sid)
        self.assertEqual(self.server.calls[-1][:2], ("GET", path))
        self.server.reply = 204, b""
        self.client.steer(sid, {"next": 1})
        self.assertEqual(self.server.calls[-1], ("POST", path + "/steer", "Bearer test",
                                                {"message": {"next": 1}}))
        for action in ("hibernate", "resume", "cancel"):
            getattr(self.client, action)(sid)
            self.assertEqual(self.server.calls[-1][:2], ("POST", path + "/" + action))
        self.client.delete_session(sid)
        self.assertEqual(self.server.calls[-1][:2], ("DELETE", path))

    def test_lists_and_errors(self):
        self.server.reply = 200, b'{"items":[1]}'
        self.assertEqual(self.client.list_agents(), [1])
        self.assertEqual(self.client.list_sessions(), [1])
        self.server.reply = 403, b'{"error":"denied"}'
        with self.assertRaisesRegex(RuntimeAPIError, "denied") as error:
            self.client.list_agents()
        self.assertEqual(error.exception.status, 403)
        self.server.reply = 302, b""
        with self.assertRaises(RuntimeAPIError):
            self.client.list_agents()
        self.assertEqual(len(self.server.calls), 4)

    def test_invalid_id_never_reaches_runtime(self):
        with self.assertRaises(ValueError):
            self.client.cancel("../other")
        self.assertFalse(self.server.calls)
