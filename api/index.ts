import 'dotenv/config';
import express from 'express';
import { createApiRouter } from '../server/apiRouter.js';

const app = express();
app.set('trust proxy', 1);

// Allow clean preflight handling if accessed across preview/custom domains
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept');
    res.status(204).end();
    return;
  }
  next();
});

// Normalize Vercel rewritten URLs safely (e.g. /api/index?path=... or /api/practice/challenge)
app.use((req, _res, next) => {
  if (req.url.startsWith('/api/index')) {
    const rest = req.url.slice('/api/index'.length);
    req.url = rest.startsWith('/') ? `/api${rest}` : `/api/${rest}`;
  }
  next();
});

app.use(express.json({ limit: '15mb' }));

// Return consistent JSON for malformed JSON bodies (4-arg Express error middleware)
app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    if (err) {
      res.status(400).json({
        error: 'Invalid JSON request payload.',
        code: 'INVALID_BODY',
      });
      return;
    }
    next();
  }
);

const apiRouter = createApiRouter('vercel');
app.use('/api', apiRouter);
app.use('/', apiRouter);

export default app;
