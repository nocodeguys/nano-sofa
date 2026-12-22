"""The S3-type storage behind ``nano.backup``: five calls and errors in plain words."""

from __future__ import annotations

import mimetypes
import uuid
from collections.abc import Callable
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from nano.settings import get_settings


class StoreError(Exception):
    """The storage refused or did not answer; the text says what to look at."""


_HINTS = {
    "InvalidAccessKeyId": "the storage does not know this access key. Check BACKUP_S3_ACCESS_KEY.",
    "SignatureDoesNotMatch": "the secret key is wrong. Check BACKUP_S3_SECRET_KEY.",
    "NoSuchBucket": "there is no such bucket. Check BACKUP_S3_BUCKET and BACKUP_S3_ENDPOINT.",
    "AccessDenied": "the key may not read and write in this bucket. Give it read and write rights.",
    "403": "the key may not read and write in this bucket. Give it read and write rights.",
    "404": "the bucket was not found. Check BACKUP_S3_BUCKET and BACKUP_S3_ENDPOINT.",
}


def endpoint_of(address: str, bucket: str) -> str | None:
    """What people paste (no https://, a slash or the bucket at the end) → the address."""
    address = address.strip().rstrip("/")
    if not address:
        return None  # Amazon itself
    if "://" not in address:
        address = f"https://{address}"
    return address.removesuffix(f"/{bucket}")


class Store:
    def __init__(self, client: Any, bucket: str, prefix: str) -> None:
        self._client = client
        self._bucket = bucket
        self._prefix = f"{prefix.strip('/')}/" if prefix.strip("/") else ""
        self.place = f"{bucket}/{self._prefix}"

    @classmethod
    def from_settings(cls) -> Store:
        import boto3
        from botocore.config import Config

        settings = get_settings()
        config = Config(
            connect_timeout=15,
            read_timeout=120,
            retries={"max_attempts": 3, "mode": "standard"},
            s3={"addressing_style": "path"},
            # Not every storage understands the newer checksums of Amazon.
            request_checksum_calculation="when_required",
            response_checksum_validation="when_required",
        )
        try:
            client = boto3.client(
                "s3",
                endpoint_url=endpoint_of(settings.backup_s3_endpoint, settings.backup_s3_bucket),
                region_name=settings.backup_s3_region or "auto",
                aws_access_key_id=settings.backup_s3_access_key,
                aws_secret_access_key=settings.backup_s3_secret_key,
                config=config,
            )
        except ValueError as exc:
            raise StoreError(f"BACKUP_S3_ENDPOINT is not a web address: {exc}") from exc
        return cls(client, settings.backup_s3_bucket, settings.backup_s3_prefix)

    def _call(self, function: Callable[..., Any], **values: Any) -> Any:
        from botocore.exceptions import BotoCoreError, ClientError

        try:
            return function(Bucket=self._bucket, **values)
        except ClientError as exc:
            code = str(exc.response.get("Error", {}).get("Code", ""))
            raise StoreError(_HINTS.get(code) or f"the storage answered: {exc}") from exc
        except BotoCoreError as exc:
            host = urlsplit(str(self._client.meta.endpoint_url)).netloc
            raise StoreError(f"no connection to {host}. Check BACKUP_S3_ENDPOINT. ({exc})") from exc

    def put_file(self, key: str, path: Path) -> None:
        mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        with path.open("rb") as body:
            self._call(self._client.put_object, Key=self._prefix + key, Body=body, ContentType=mime)

    def put_bytes(self, key: str, data: bytes) -> None:
        self._call(self._client.put_object, Key=self._prefix + key, Body=data)

    def get(self, key: str) -> bytes:
        answer = self._call(self._client.get_object, Key=self._prefix + key)
        return bytes(answer["Body"].read())

    def list(self, start: str) -> set[str]:
        """All names that begin with ``start``."""
        names: set[str] = set()
        more: dict[str, str] = {}
        while True:
            answer = self._call(self._client.list_objects_v2, Prefix=self._prefix + start, **more)
            names.update(str(entry["Key"]).removeprefix(self._prefix) for entry in answer.get("Contents", []))
            if not answer.get("IsTruncated"):
                return names
            more = {"ContinuationToken": answer["NextContinuationToken"]}

    def check(self) -> None:
        """Write, read, list and delete a small file."""
        key, data = f"check-{uuid.uuid4().hex[:8]}.txt", b"Nano Sofa: this file may be deleted."
        self.put_bytes(key, data)
        if self.get(key) != data or key not in self.list("check-"):
            raise StoreError("the storage gave back something else than was written.")
        self._call(self._client.delete_object, Key=self._prefix + key)
