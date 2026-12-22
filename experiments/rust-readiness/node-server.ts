import { createServer } from 'node:http';
import { db } from '@foodmart/database';
import { getOnboardingReadinessSingleQuery } from '../../backend/src/modules/owner/onboarding.read-model';

// Benchmark-only adapter; production authentication is intentionally outside the comparison.
const url = new URL(process.env.DATABASE_URL || '');
if (process.env.ALLOW_RUST_BENCH !== 'true' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
    !/^\/foodmart_rust_bench_[a-z0-9_]+$/.test(url.pathname) || url.search) {
  throw new Error('A local disposable benchmark database is required');
}
const port = Number(process.env.PORT || 3100);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid port');
const server = createServer(async (req, res) => {
  const match = /^\/readiness\/([^/?]+)$/.exec(req.url || '');
  res.setHeader('content-type', 'application/json');
  if (!match || req.method !== 'GET') { res.writeHead(404).end(); return; }
  try {
    const result = await getOnboardingReadinessSingleQuery(decodeURIComponent(match[1]));
    if (!result) { res.writeHead(404).end(JSON.stringify({ success: false, message: 'Restaurant not found' })); return; }
    res.writeHead(200).end(JSON.stringify({ success: true, data: result }));
  } catch {
    res.writeHead(500).end(JSON.stringify({ success: false, message: 'Database query failed' }));
  }
});
server.listen(port, '127.0.0.1', () => console.log('Local Node readiness baseline listening on ' + port));
process.on('SIGTERM', () => server.close(() => { void db.$disconnect().finally(() => process.exit(0)); }));
