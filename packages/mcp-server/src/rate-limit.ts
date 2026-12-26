export interface RateLimitResult {
  allowed: boolean
  remaining: number
  retryAfterSeconds: number
}

interface Bucket {
  tokens: number
  updatedAt: number
}

/** Per-client token bucket. Refills continuously, with at most capacity requests per window. */
export class TokenBucketRateLimiter {
  private readonly buckets = new Map<string, Bucket>()

  constructor(
    readonly capacity: number,
    readonly windowMs: number,
    private readonly maxClients = 1024,
  ) {
    if (!Number.isInteger(capacity) || capacity < 1) throw new Error('速率上限必须是正整数')
    if (!Number.isInteger(windowMs) || windowMs < 1) throw new Error('速率窗口必须是正整数毫秒')
  }

  consume(key: string, now = Date.now()): RateLimitResult {
    let bucket = this.buckets.get(key)
    if (!bucket) {
      if (this.buckets.size >= this.maxClients) {
        const oldest = this.buckets.keys().next().value
        if (oldest !== undefined) this.buckets.delete(oldest)
      }
      bucket = { tokens: this.capacity, updatedAt: now }
      this.buckets.set(key, bucket)
    }
    const elapsed = Math.max(0, now - bucket.updatedAt)
    bucket.tokens = Math.min(
      this.capacity,
      bucket.tokens + (elapsed * this.capacity) / this.windowMs,
    )
    bucket.updatedAt = now
    if (bucket.tokens + Number.EPSILON < 1) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil(((1 - bucket.tokens) * this.windowMs) / this.capacity / 1000),
      )
      return { allowed: false, remaining: 0, retryAfterSeconds }
    }
    bucket.tokens = Math.max(0, bucket.tokens - 1)
    return { allowed: true, remaining: Math.floor(bucket.tokens), retryAfterSeconds: 0 }
  }

  clear(): void {
    this.buckets.clear()
  }
}
