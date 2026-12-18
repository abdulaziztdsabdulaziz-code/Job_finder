export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowSec: number,
    private readonly maxKeys = 50_000,
  ) {}

  allow(key: string | number, nowSec?: number): boolean {
    const k = String(key);
    const t = nowSec ?? Date.now() / 1000;
    let q = this.hits.get(k);
    if (!q) {
      q = [];
      if (this.hits.size >= this.maxKeys) {
        const oldestKey = this.hits.keys().next().value;
        if (oldestKey !== undefined) this.hits.delete(oldestKey);
      }
      this.hits.set(k, q);
    } else {
      // Refresh LRU position
      this.hits.delete(k);
      this.hits.set(k, q);
    }
    while (q.length > 0 && t - q[0] > this.windowSec) {
      q.shift();
    }
    if (q.length >= this.limit) return false;
    q.push(t);
    return true;
  }
}

export class SeenUpdates {
  private readonly ids = new Set<number>();

  constructor(private readonly size = 10_000) {}

  seen(updateId: number): boolean {
    if (this.ids.has(updateId)) return true;
    this.ids.add(updateId);
    if (this.ids.size > this.size) {
      const oldest = this.ids.values().next().value;
      if (oldest !== undefined) this.ids.delete(oldest);
    }
    return false;
  }
}

export class DistributedGuard {
  private readonly localLimiters = new Map<string, SlidingWindowLimiter>();
  private readonly localSeen = new SeenUpdates();

  allowRate(bucket: string, key: string | number, limit: number, windowSec: number): boolean {
    let lim = this.localLimiters.get(bucket);
    if (!lim) {
      lim = new SlidingWindowLimiter(limit, windowSec);
      this.localLimiters.set(bucket, lim);
    }
    return lim.allow(key);
  }

  markUpdateSeen(updateId: number): boolean {
    return this.localSeen.seen(updateId);
  }
}
