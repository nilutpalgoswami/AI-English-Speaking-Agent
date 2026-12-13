import 'dotenv/config';
import express from 'express';
import { createApiRouter } from '../server/apiRouter.js';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '15mb' }));

app.use(
  (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err) {
      res.status(400).json({ error: 'Invalid JSON request payload.', code: 'INVALID_BODY' });
      return;
    }
  }
);

app.use('/api', createApiRouter('vercel'));
app.use('/', createApiRouter('vercel'));

export default app;
