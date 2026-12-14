// Fixed-port front for Nico's static server (tests/pwa/static-server.mjs picks a random port).
import net from 'node:net';
import { startStaticServer } from '../pwa/static-server.mjs';

const port = Number(process.env.E2E_PORT || 4173);
const inner = await startStaticServer({ build: 'e2e' });
const target = new URL(inner.base).port;
net.createServer((client) => {
  const up = net.connect(Number(target), '127.0.0.1');
  client.pipe(up); up.pipe(client);
  client.on('error', () => up.destroy()); up.on('error', () => client.destroy());
}).listen(port, '127.0.0.1', () => console.log(`e2e static server on http://localhost:${port}`));
