import type { Request, Response } from 'express';
import { createServerApp } from '../server.ts';

let appPromise: ReturnType<typeof createServerApp> | undefined;

export default async function handler(req: Request, res: Response) {
  try {
    appPromise ??= createServerApp();
    const app = await appPromise;
    app(req, res);
  } catch (err) {
    appPromise = undefined;
    console.error('[api] failed to start Express app:', err instanceof Error ? err.message : err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'The API service could not be started.' });
    }
  }
}
