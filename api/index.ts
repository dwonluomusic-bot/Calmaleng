import type { Request, Response } from 'express';
import { createServerApp } from '../server.js';

let appPromise: ReturnType<typeof createServerApp> | undefined;

export default async function handler(req: Request, res: Response) {
  try {
    appPromise ??= createServerApp();
    const app = await appPromise;
    app(req, res);
  } catch {
    if (!res.headersSent) {
      res.status(500).json({ error: 'The API service could not be started.' });
    }
  }
}
