"""Rate limiting & update deduplication with optional Redis backend and safe in-memory fallback."""
from __future__ import annotations

import logging
import time
from collections import OrderedDict, deque

log = logging.getLogger("jobfinder.guards")


class SlidingWindowLimiter:
    def __init__(self, limit: int, window: float, max_keys: int = 50_000):
        self.limit, self.window, self.max_keys = limit, window, max_keys
        self._hits: OrderedDict[int | str, deque[float]] = OrderedDict()

    def allow(self, key: int | str, now: float | None = None) -> bool:
        t = time.monotonic() if now is None else now
        q = self._hits.get(key)
        if q is None:
            q = self._hits[key] = deque()
            if len(self._hits) > self.max_keys:
                self._hits.popitem(last=False)
        else:
            self._hits.move_to_end(key)
        while q and t - q[0] > self.window:
            q.popleft()
        if len(q) >= self.limit:
            return False
        q.append(t)
        return True


class SeenUpdates:
    """Webhook idempotency: Telegram may redeliver the same update_id."""

    def __init__(self, size: int = 10_000):
        self.size = size
        self._ids: OrderedDict[int, None] = OrderedDict()

    def seen(self, update_id: int) -> bool:
        if update_id in self._ids:
            return True
        self._ids[update_id] = None
        if len(self._ids) > self.size:
            self._ids.popitem(last=False)
        return False


class DistributedGuard:
    """Uses Redis when REDIS_URL is configured; automatically degrades to local guard on single instance."""

    def __init__(self, redis_client=None, prefix: str = "jf"):
        self.redis = redis_client
        self.prefix = prefix
        self._local_limiters: dict[str, SlidingWindowLimiter] = {}
        self._local_seen = SeenUpdates()

    async def allow_rate(self, bucket: str, key: int | str, limit: int, window: int) -> bool:
        if self.redis is not None:
            try:
                rkey = f"{self.prefix}:rl:{bucket}:{key}"
                count = await self.redis.incr(rkey)
                if count == 1:
                    await self.redis.expire(rkey, window)
                return int(count) <= limit
            except Exception:
                log.warning("redis rate-limit fallback to local")
        lim = self._local_limiters.get(bucket)
        if lim is None:
            lim = self._local_limiters[bucket] = SlidingWindowLimiter(limit=limit, window=float(window))
        return lim.allow(key)

    async def mark_update_seen(self, update_id: int, ttl_seconds: int = 3600) -> bool:
        """Returns True if update_id was already seen."""
        if self.redis is not None:
            try:
                rkey = f"{self.prefix}:upd:{update_id}"
                added = await self.redis.set(rkey, "1", ex=ttl_seconds, nx=True)
                return added is None
            except Exception:
                log.warning("redis dedup fallback to local")
        return self._local_seen.seen(update_id)
