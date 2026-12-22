import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { readFile } from 'node:fs/promises';

const ids = ['bench_empty', 'bench_takeaway', 'bench_dine', 'bench_prepaid', 'bench_invalid_services', 'bench_missing'];
const node = 'http://127.0.0.1:3100';
const rust = 'http://127.0.0.1:3101';
async function get(base, id) {
  const response = await fetch(base + '/readiness/' + encodeURIComponent(id));
  const data = await response.json();
  return { status: response.status, data };
}
async function ready(base) {
  for (let i = 0; i < 100; i++) {
    try { await get(base, 'bench_missing'); return; } catch { await new Promise(r => setTimeout(r, 100)); }
  }
  throw new Error('Local server did not start: ' + base);
}
function percentile(times, p) { return times[Math.ceil(times.length * p) - 1]; }
async function usage(pid) {
  if (!/^\d+$/.test(pid || '')) return null;
  try {
    const status = await readFile('/proc/' + pid + '/status', 'utf8');
    const stat = await readFile('/proc/' + pid + '/stat', 'utf8');
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return { cpuTicks: Number(fields[11]) + Number(fields[12]),
      rssKiB: Number(/^VmRSS:\s+(\d+)/m.exec(status)?.[1] || 0),
      peakRssKiB: Number(/^VmHWM:\s+(\d+)/m.exec(status)?.[1] || 0) };
  } catch { return null; }
}
async function sample(base, pid) {
  const total = 400, concurrency = 8, times = [];
  let next = 0, errors = 0;
  const before = await usage(pid);
  const start = performance.now();
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (true) {
      const i = next++;
      if (i >= total) break;
      const begin = performance.now();
      try {
        const result = await get(base, ids[i % (ids.length - 1)]);
        if (result.status !== 200 || !result.data.success) errors++;
      } catch { errors++; }
      times.push(performance.now() - begin);
    }
  }));
  const elapsed = (performance.now() - start) / 1000;
  const after = await usage(pid);
  const cpuTicks = before && after ? after.cpuTicks - before.cpuTicks : null;
  const ticksPerSecond = Number(process.env.CLOCK_TICKS || 0);
  times.sort((a, b) => a - b);
  return { requests: total, concurrency, errors, elapsedSeconds: elapsed, requestsPerSecond: total / elapsed,
    p50Ms: percentile(times, .5), p95Ms: percentile(times, .95), p99Ms: percentile(times, .99),
    cpuTicks, cpuCorePercent: cpuTicks !== null && ticksPerSecond > 0 ? 100 * cpuTicks / ticksPerSecond / elapsed : null,
    rssKiB: after?.rssKiB ?? null, peakRssKiB: after?.peakRssKiB ?? null };
}
await Promise.all([ready(node), ready(rust)]);
for (const id of ids) {
  const [a, b] = await Promise.all([get(node, id), get(rust, id)]);
  assert.deepEqual(b, a, 'Parity mismatch for ' + id);
  assert.equal(a.status, id === 'bench_missing' ? 404 : 200);
}
for (let i = 0; i < 30; i++) await Promise.all([get(node, ids[i % 5]), get(rust, ids[i % 5])]);
const results = [];
// Alternate execution order to reduce order effects; no cross-service interference.
for (let round = 0; round < 4; round++) {
  const targets = round % 2 ? [['rust', rust, process.env.RUST_PID], ['node', node, process.env.NODE_PID]]
                            : [['node', node, process.env.NODE_PID], ['rust', rust, process.env.RUST_PID]];
  for (const [name, base, pid] of targets) {
    const metrics = await sample(base, pid);
    assert.equal(metrics.errors, 0, name + ' returned errors');
    results.push({ round, name, ...metrics });
  }
}
console.log(JSON.stringify({ parityCases: ids.length, fixture: 'synthetic isolated local PostgreSQL',
  notes: 'Exploratory readiness read model only; not production endpoint, authentication, cold start or full product benchmark. CPU is process tick delta; RSS includes process lifetime.', results }, null, 2));
