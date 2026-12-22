"""A very small S3 storage for the tests: put, get, list, delete, and a wrong key."""

from __future__ import annotations

import threading
from collections.abc import Iterator
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlsplit

KEY = "test-key"
BUCKET = "photos"


class FakeS3(ThreadingHTTPServer):
    def __init__(self) -> None:
        super().__init__(("127.0.0.1", 0), _Handler)
        self.files: dict[str, bytes] = {}
        self.refuse_puts = False

    @property
    def address(self) -> str:
        return f"http://127.0.0.1:{self.server_address[1]}"


class _Handler(BaseHTTPRequestHandler):
    server: FakeS3
    protocol_version = "HTTP/1.1"  # so that it answers "Expect: 100-continue" at once

    def log_message(self, *_: object) -> None:
        pass

    def _answer(self, status: int, body: bytes = b"") -> None:
        self.send_response(status)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _refuse(self, status: int, code: str) -> None:
        self._answer(status, f"<Error><Code>{code}</Code><Message>{code}</Message></Error>".encode())

    def _key(self) -> str | None:
        """The name of the file; None when the request was already refused."""
        self.body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        bucket, _, key = unquote(urlsplit(self.path).path).lstrip("/").partition("/")
        if f"Credential={KEY}/" not in self.headers.get("Authorization", ""):
            self._refuse(403, "InvalidAccessKeyId")
        elif bucket != BUCKET:
            self._refuse(404, "NoSuchBucket")
        else:
            return key
        return None

    def do_PUT(self) -> None:
        key = self._key()
        if key is None:
            return
        if self.server.refuse_puts:
            self._refuse(403, "AccessDenied")
            return
        self.server.files[key] = self.body
        self._answer(200)

    def do_GET(self) -> None:
        key = self._key()
        if key is None:
            return
        if key:
            data = self.server.files.get(key)
            if data is None:
                self._refuse(404, "NoSuchKey")
            else:
                self._answer(200, data)
            return
        # Two names per page, so the paging of the caller is tested too.
        query = parse_qs(urlsplit(self.path).query)
        start, after = query.get("prefix", [""])[0], query.get("continuation-token", [""])[0]
        names = sorted(n for n in list(self.server.files) if n.startswith(start) and n > after)
        page = "".join(f"<Contents><Key>{n}</Key><Size>1</Size></Contents>" for n in names[:2])
        more = len(names) > 2
        token = f"<NextContinuationToken>{names[1]}</NextContinuationToken>" if more else ""
        body = f"<ListBucketResult><IsTruncated>{str(more).lower()}</IsTruncated>{token}{page}</ListBucketResult>"
        self._answer(200, body.encode())

    def do_DELETE(self) -> None:
        key = self._key()
        if key is not None:
            self.server.files.pop(key, None)
            self._answer(204)


@contextmanager
def running() -> Iterator[FakeS3]:
    server = FakeS3()
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        yield server
    finally:
        server.shutdown()
        server.server_close()
