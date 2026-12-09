import { createRedisClient, shouldUseRedis } from '../config/redis';

export interface SSEStreamingApi {
  writeSSE(message: { event?: string; data: string; id?: string; retry?: number }): Promise<void>;
}

const connections = new Map<string, Set<SSEStreamingApi>>();

const deliverLocal = (key: string, event: string, payload: string) => {
  const clients = connections.get(key);
  if (!clients || clients.size === 0) return;
  clients.forEach((stream) => {
    stream.writeSSE({ event, data: payload }).catch((err) => {
      console.error(`[SSE] Failed to write SSE to client on key: ${key}`, err);
    });
  });
};

// Optional multi-worker Redis Pub/Sub bridge (falls back to single-node memory map)
let pubClient = shouldUseRedis ? createRedisClient() : null;
let subClient = shouldUseRedis ? createRedisClient() : null;
let pubReady = false;
let subReady = false;

if (pubClient && subClient) {
  pubClient.on('ready', () => {
    pubReady = true;
  });
  pubClient.on('error', () => {
    pubReady = false;
  });
  pubClient.on('close', () => {
    pubReady = false;
  });

  subClient.on('ready', () => {
    subClient?.psubscribe('sse:*').then(() => {
      subReady = true;
      console.log('[SSE] Redis Pub/Sub channel sse:* subscribed');
    }).catch(() => {
      subReady = false;
    });
  });
  subClient.on('error', () => {
    subReady = false;
  });
  subClient.on('close', () => {
    subReady = false;
  });
  subClient.on('pmessage', (_pattern, channel, rawMessage) => {
    try {
      const key = channel.startsWith('sse:') ? channel.slice(4) : channel;
      const parsed = JSON.parse(rawMessage) as { event: string; payload: string };
      deliverLocal(key, parsed.event, parsed.payload);
    } catch {
      // Ignore malformed pubsub packet
    }
  });

  pubClient.connect().catch(() => {
    pubReady = false;
  });
  subClient.connect().catch(() => {
    subReady = false;
  });
}

export const addConnection = (key: string, stream: SSEStreamingApi) => {
  if (!connections.has(key)) {
    connections.set(key, new Set());
  }
  connections.get(key)!.add(stream);
  console.log(`[SSE] Added connection for key: ${key}. Total clients: ${connections.get(key)!.size}`);
};

export const removeConnection = (key: string, stream: SSEStreamingApi) => {
  const clients = connections.get(key);
  if (clients) {
    clients.delete(stream);
    if (clients.size === 0) {
      connections.delete(key);
    }
    console.log(`[SSE] Removed connection for key: ${key}. Remaining clients: ${clients.size}`);
  }
};

export const publish = (key: string, event: string, data: unknown) => {
  const payload = JSON.stringify(data);
  if (pubClient && pubReady && subReady) {
    pubClient.publish(`sse:${key}`, JSON.stringify({ event, payload })).catch(() => {
      deliverLocal(key, event, payload);
    });
    return;
  }
  deliverLocal(key, event, payload);
};
