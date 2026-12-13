import 'dotenv/config';
import express from 'express';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import { attachLiveSocketBridge } from '../server/liveSocketBridge.js';

const app = express();
app.get('/api/ws', (_req, res) => {
  res.status(426).json({
    error: 'This endpoint requires a WebSocket connection.',
    code: 'WEBSOCKET_REQUIRED',
  });
});

const server = createServer(app);
const websocketServer = new WebSocketServer({
  server,
  path: '/api/ws',
  maxPayload: 256 * 1024,
});

attachLiveSocketBridge(websocketServer);

// Vercel Functions now support native WebSocket connections.
export default server;
