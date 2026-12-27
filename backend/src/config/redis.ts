import Redis from 'ioredis';
import { env } from './env';

interface CacheEntry {
  value: string;
  expiresAt: number | null;
}

class InMemoryTTLStore {
  private store = new Map<string, CacheEntry>();

  constructor() {
    // Expired one-shot keys (rate limits, SSE tickets) may never be read again.
    const cleanup = setInterval(() => {
      const now = Date.now();
      for (const [key, entry] of this.store) {
        if (entry.expiresAt !== null && entry.expiresAt <= now) this.store.delete(key);
      }
    }, 60_000);
    cleanup.unref();
  }

  get(key: string): string | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt && entry.expiresAt <= Date.now()) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  consume(key: string): string | null {
    const value = this.get(key);
    this.store.delete(key);
    return value;
  }

  set(key: string, value: string, mode?: 'EX', ttlSeconds?: number): 'OK' {
    const expiresAt =
      mode === 'EX' && typeof ttlSeconds === 'number'
        ? Date.now() + ttlSeconds * 1000
        : null;
    this.store.set(key, { value, expiresAt });
    return 'OK';
  }

  incr(key: string, ttlSeconds: number): number {
    const existing = this.get(key);
    const entry = this.store.get(key);
    const nextVal = existing ? Number(existing) + 1 : 1;
    const expiresAt = entry?.expiresAt ?? Date.now() + ttlSeconds * 1000;
    this.store.set(key, { value: String(nextVal), expiresAt });
    return nextVal;
  }

  del(...keys: string[]): number {
    let deleted = 0;
    for (const key of keys) {
      if (this.store.delete(key)) deleted++;
    }
    return deleted;
  }
}

const memoryStore = new InMemoryTTLStore();
let redisClient: Redis | null = null;
let redisReady = false;

export const shouldUseRedis =
  Boolean(env.REDIS_URL) &&
  env.USE_MEMORY_CACHE !== 'true';

export function isRedisReady(): boolean {
  return redisReady;
}

/** Create a dedicated Redis connection (used by Pub/Sub listeners and cache). */
export function createRedisClient(): Redis | null {
  if (!shouldUseRedis) return null;
  const client = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: 1,
    connectTimeout: 1500,
    retryStrategy: (times) => (times > 3 ? null : 500),
    lazyConnect: true,
  });
  client.on('error', () => {
    // Suppress unhandled socket crash logs when Redis is not running locally
  });
  return client;
}

const isProductionCluster =
  env.NODE_ENV === 'production' &&
  typeof process.env.NODE_APP_INSTANCE === 'string' &&
  process.env.exec_mode === 'cluster_mode';

if (shouldUseRedis) {
  redisClient = createRedisClient();

  if (redisClient) {
    redisClient.on('ready', () => {
      redisReady = true;
      console.log('[Cache] Redis client connected successfully');
    });

    redisClient.on('error', () => {
      redisReady = false;
    });

    redisClient.on('close', () => {
      redisReady = false;
    });

    redisClient.connect().catch(() => {
      redisReady = false;
      if (isProductionCluster) {
        console.error(
          '[Cache] FATAL: Redis unavailable in PM2 production cluster mode — refusing split-brain boot.'
        );
        process.exit(1);
      }
      console.warn('[Cache] Redis unavailable — using zero-cost in-memory TTL cache');
    });
  }
} else {
  if (isProductionCluster) {
    console.error('[Cache] FATAL: PM2 production cluster mode requires Redis.');
    process.exit(1);
  }
  console.log('[Cache] Using zero-cost in-memory TTL cache');
}

export const redis = {
  // Ticket issuance and consumption deliberately use the same configured store.
  // Falling back mid-operation can revive a ticket after Redis reconnects.
  async issueOneShot(key: string, value: string, ttlSeconds: number): Promise<'OK'> {
    if (!Number.isSafeInteger(ttlSeconds) || ttlSeconds <= 0) {
      throw new Error('One-shot ticket TTL must be a positive integer');
    }
    if (!shouldUseRedis) return memoryStore.set(key, value, 'EX', ttlSeconds);
    if (!redisClient || !redisReady) throw new Error('One-shot ticket store unavailable');
    return redisClient.set(key, value, 'EX', ttlSeconds);
  },

  async consumeOneShot(key: string): Promise<string | null> {
    if (!shouldUseRedis) return memoryStore.consume(key);
    if (!redisClient || !redisReady) throw new Error('One-shot ticket store unavailable');
    // Lua works on Redis versions before GETDEL (6.2); execution is atomic.
    const result = await redisClient.eval(
      "local value = redis.call('GET', KEYS[1]); if value then redis.call('DEL', KEYS[1]); end; return value",
      1,
      key
    );
    if (result !== null && typeof result !== 'string') throw new Error('Invalid one-shot ticket response');
    return result;
  },

  async get(key: string): Promise<string | null> {
    if (redisClient && redisReady) {
      try {
        return await redisClient.get(key);
      } catch {
        redisReady = false;
      }
    }
    return memoryStore.get(key);
  },

  async set(key: string, value: string, mode?: 'EX', ttlSeconds?: number): Promise<'OK'> {
    if (redisClient && redisReady) {
      try {
        if (mode === 'EX' && typeof ttlSeconds === 'number') {
          return await redisClient.set(key, value, 'EX', ttlSeconds);
        }
        return await redisClient.set(key, value);
      } catch {
        redisReady = false;
      }
    }
    return memoryStore.set(key, value, mode, ttlSeconds);
  },

  async incr(key: string, ttlSeconds: number): Promise<number> {
    if (redisClient && redisReady) {
      try {
        const count = await redisClient.incr(key);
        if (count === 1 && ttlSeconds > 0) {
          await redisClient.expire(key, ttlSeconds);
        }
        return count;
      } catch {
        redisReady = false;
      }
    }
    return memoryStore.incr(key, ttlSeconds);
  },

  async del(...keys: string[]): Promise<number> {
    if (redisClient && redisReady) {
      try {
        return await redisClient.del(...keys);
      } catch {
        redisReady = false;
      }
    }
    return memoryStore.del(...keys);
  },
};
