"""Shared ZIP limits for bundled market packages.

The market is fully bundled: archives are read from ``packages/`` and no
remote portal is contacted at runtime.
"""

from __future__ import annotations

MAX_INDEX_BYTES = 1024 * 1024
MAX_ARCHIVE_BYTES = 32 * 1024 * 1024
READ_CHUNK = 64 * 1024
