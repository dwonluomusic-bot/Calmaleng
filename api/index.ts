import type { Express, Request, Response } from 'express';

let appPromise: Promise<Express> | undefined;

export default async function handler(req: Request, res: Response) {
  try {
    appPromise ??= (async () => {
      const { createServerApp } = await import('../server.ts');
      return createServerApp(false);
    })();
    const app = await appPromise;
    await new Promise<void>((resolve, reject) => {
      const done = () => {
        res.removeListener('finish', done);
        res.removeListener('close', done);
        res.removeListener('error', onError);
        resolve();
      };
      const onError = (err: unknown) => {
        res.removeListener('finish', done);
        res.removeListener('close', done);
        res.removeListener('error', onError);
        reject(err);
      };
      res.once('finish', done);
      res.once('close', done);
      res.once('error', onError);
      app(req, res, (err?: unknown) => {
        if (err) onError(err);
        else done();
      });
    });
  } catch (err) {
    appPromise = undefined;
    console.error('[api] failed to handle request:', err instanceof Error ? err.stack || err.message : err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'The API service could not complete this request.' });
    }
  }
}
