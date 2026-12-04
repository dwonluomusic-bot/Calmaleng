import 'dotenv/config';
import express, { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.resolve(__dirname, 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use('/uploads', express.static(uploadsDir, { maxAge: '7d' }));

  app.get('/api/media/download/:filename', (req: Request, res: Response) => {
    const filename = String(req.params.filename || '').trim();
    if (!filename || !/^[a-zA-Z0-9._-]+$/.test(filename)) {
      res.status(400).json({ error: 'Invalid media filename.' });
      return;
    }

    const resolvedPath = path.resolve(uploadsDir, filename);
    if (!resolvedPath.startsWith(`${uploadsDir}${path.sep}`) || !fs.existsSync(resolvedPath)) {
      res.status(404).json({ error: 'Media file not found.' });
      return;
    }

    const requestedName = String(req.query.name || filename)
      .replace(/[^a-zA-Z0-9._ -]+/g, '')
      .trim()
      .slice(0, 80);
    const extension = path.extname(filename);
    const downloadName = requestedName
      ? requestedName.endsWith(extension)
        ? requestedName
        : `${requestedName}${extension}`
      : filename;
    res.download(resolvedPath, downloadName);
  });

  const isProduction = process.env.NODE_ENV === 'production' && fs.existsSync(path.join(__dirname, 'dist'));
  if (isProduction) {
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'dist', 'index.html')));
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(Number(process.env.PORT) || 3000, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${Number(process.env.PORT) || 3000}`);
  });
}

void startServer();
