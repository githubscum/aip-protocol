// SPDX-License-Identifier: Apache-2.0

/**
 * @file openclawStub.js
 * @description Minimal WebSocket server that responds to the subset of
 * the OpenClaw JSON-RPC surface the example exercises.
 *
 * This is documented as a stub. A real deployment talks to a real
 * OpenClaw instance over the same JSON-RPC surface. The point of
 * the stub is to keep the example runnable without an OpenClaw install.
 *
 * Methods supported:
 *   - agent          : echo a synthetic chat observation
 *   - agent.identity.get : return the bot's DID document
 *   - agents.list    : return the bot's manifest
 *
 * The stub is plain Node `ws` (already a transitive dep of AIP via
 * snarkjs). For the example we use the Node `http` upgrade API to
 * avoid an extra package install.
 */

import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Start a stub OpenClaw server. Returns { port, close() }.
 *
 * @param {object} options
 * @param {number} options.port
 * @param {object} options.didDocument
 * @param {object} options.manifest
 */
export function startStub({ port, didDocument, manifest }) {
  const server = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('openclaw stub\n');
  });
  const wss = new WebSocketServer({ server });

  wss.on('connection', (ws) => {
    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      const { id, method, params } = msg;
      let result;
      switch (method) {
        case 'agent':
          result = { reply: `(stub echo: ${params?.text ?? ''})` };
          break;
        case 'agent.identity.get':
          result = { did: didDocument.id, document: didDocument };
          break;
        case 'agents.list':
          result = { agents: [manifest] };
          break;
        default:
          ws.send(JSON.stringify({ id, error: { code: -32601, message: 'method not found' } }));
          return;
      }
      ws.send(JSON.stringify({ id, result }));
    });
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      resolve({
        port,
        close: () => new Promise((res) => {
          wss.close();
          server.close(() => res());
        }),
      });
    });
  });
}

/**
 * Load the example manifest from disk.
 */
export function loadExampleManifest() {
  const p = path.join(__dirname, '..', 'manifest.example.json');
  return JSON.parse(readFileSync(p, 'utf8'));
}

export default { startStub, loadExampleManifest };
