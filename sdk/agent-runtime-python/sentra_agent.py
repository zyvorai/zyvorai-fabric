# Copyright 2026 Zyvor AI Labs · https://zyvor.dev
# SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
"""Synchronous client for the Sentra Agent Runtime."""

import json
from http.client import HTTPConnection, HTTPSConnection
from urllib.parse import urlsplit
from uuid import UUID


class RuntimeAPIError(Exception):
    def __init__(self, status: int, detail: str):
        self.status = status
        super().__init__(f"Sentra HTTP {status}: {detail}")


class Client:
    def __init__(self, base_url="http://127.0.0.1:9096", *, token=None, timeout=30):
        url = urlsplit(base_url)
        if (url.scheme not in ("http", "https") or not url.hostname
                or url.username is not None or url.query or url.fragment):
            raise ValueError("Expected an HTTP(S) runtime URL without credentials, query or fragment")
        self._url = url
        self._token = token
        self._timeout = timeout

    def _request(self, method, path, payload=None):
        url = self._url
        transport = HTTPSConnection if url.scheme == "https" else HTTPConnection
        conn = transport(url.hostname, url.port, timeout=self._timeout)
        headers = {"Accept": "application/json"}
        if self._token:
            headers["Authorization"] = f"Bearer {self._token}"
        body = None
        if payload is not None:
            headers["Content-Type"] = "application/json"
            body = json.dumps(payload, allow_nan=False).encode()
        try:
            # Never forward a bearer token through a redirect.
            conn.request(method, url.path.rstrip("/") + "/v1/" + path, body, headers)
            response = conn.getresponse()
            raw = response.read()
            if not 200 <= response.status < 300:
                try:
                    detail = json.loads(raw)["error"]
                except (ValueError, TypeError, KeyError):
                    detail = response.reason
                raise RuntimeAPIError(response.status, detail)
            return json.loads(raw) if raw else None
        finally:
            conn.close()

    def list_agents(self):
        return self._request("GET", "agents")["items"]

    def list_sessions(self):
        return self._request("GET", "sessions")["items"]

    def create_session(self, agent, input=None, *, request_id=None, ttl_seconds=None,
                       start_policy=None, user_id=None):
        """Reuse request_id for retries of the same task on the same agent."""
        options = dict(request_id=request_id, ttl_seconds=ttl_seconds,
                       start_policy=start_policy, user_id=user_id)
        body = {k: v for k, v in options.items() if v is not None}
        return self._request("POST", "sessions", dict(body, agent=agent, input=input))

    def get_session(self, session_id):
        return self._request("GET", f"sessions/{UUID(str(session_id))}")

    def steer(self, session_id, message):
        return self._request("POST", f"sessions/{UUID(str(session_id))}/steer", {"message": message})

    def hibernate(self, session_id):
        return self._request("POST", f"sessions/{UUID(str(session_id))}/hibernate", {})

    def resume(self, session_id):
        return self._request("POST", f"sessions/{UUID(str(session_id))}/resume", {})

    def cancel(self, session_id):
        return self._request("POST", f"sessions/{UUID(str(session_id))}/cancel", {})

    def delete_session(self, session_id):
        self._request("DELETE", f"sessions/{UUID(str(session_id))}")
