"""Shared ZIP safety limits for the bundled skill market.

The skill market is frozen into the repository: ``SKILL_MARKET_ORIGIN`` and
``SKILLSET_ORIGIN`` are retired and no SkillHub host is contacted.
"""

from __future__ import annotations

MAX_HTTP_BYTES = 32 * 1024 * 1024
MAX_ZIP_ENTRIES = 2_000
MAX_ZIP_UNCOMPRESSED_BYTES = 64 * 1024 * 1024
MAX_ZIP_COMPRESSION_RATIO = 100.0
HTTP_READ_CHUNK = 64 * 1024

__all__ = [
    "HTTP_READ_CHUNK",
    "MAX_HTTP_BYTES",
    "MAX_ZIP_COMPRESSION_RATIO",
    "MAX_ZIP_ENTRIES",
    "MAX_ZIP_UNCOMPRESSED_BYTES",
]
