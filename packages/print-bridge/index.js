const http = require('http');
const net = require('net');
const fs = require('fs');

const PORT = Number(process.env.PRINT_BRIDGE_PORT || 9191);
const ALLOWED_ORIGINS = (process.env.PRINT_BRIDGE_ORIGINS || '*').split(',');

function sendCors(res, origin) {
  const allow = ALLOWED_ORIGINS.includes('*')
    ? '*'
    : ALLOWED_ORIGINS.includes(origin)
      ? origin
      : ALLOWED_ORIGINS[0];
  res.setHeader('Access-Control-Allow-Origin', allow);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function writeTcpPrinter(host, port, buffer) {
  return new Promise((resolve, reject) => {
    const client = new net.Socket();
    client.setTimeout(3000);
    client.connect(port, host, () => {
      client.write(buffer, () => {
        client.end();
        resolve();
      });
    });
    client.on('error', (err) => {
      client.destroy();
      reject(err);
    });
    client.on('timeout', () => {
      client.destroy();
      reject(new Error('Printer TCP timeout'));
    });
  });
}

const server = http.createServer((req, res) => {
  sendCors(res, req.headers.origin || '*');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, service: 'postikk-aaharr-print-bridge', port: PORT }));
  }

  if (req.method === 'POST' && req.url === '/print/raw') {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 512) req.destroy();
    });
    req.on('end', async () => {
      try {
        const { target, escposBase64 } = JSON.parse(raw);
        if (!target || !escposBase64) throw new Error('target and escposBase64 are required');
        const buf = Buffer.from(escposBase64, 'base64');

        if (target.startsWith('tcp://')) {
          const [host, portStr] = target.slice(6).split(':');
          await writeTcpPrinter(host, Number(portStr || 9100), buf);
        } else {
          // Local OS printer queue/device path (e.g. \\.\COM3 or \\localhost\ThermalPrinter)
          fs.writeFileSync(target, buf);
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return;
  }

  res.writeHead(404);
  res.end('Not Found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[PostiKK Aaharr Print Bridge] Listening on http://127.0.0.1:${PORT}`);
});
