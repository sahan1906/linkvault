import 'dotenv/config';
import Database from 'better-sqlite3';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { randomApiKey } from './functions/_lib/crypto.ts';
import { DEFAULT_SETTINGS } from './functions/_lib/helpers.ts';
import { renderPicLinkPage } from './functions/_lib/piclink.ts';
import { handleApiRequest } from './functions/_lib/router.ts';
import type { D1Database, D1PreparedStatement, Env } from './functions/_lib/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function createLocalD1Adapter(sqlite: Database.Database): D1Database {
  const wrapStmt = (query: string, boundValues: unknown[] = []): D1PreparedStatement => ({
    bind(...values: unknown[]) {
      return wrapStmt(query, values);
    },
    async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
      const row = sqlite.prepare(query).get(...boundValues) as Record<string, unknown> | undefined;
      if (!row) return null;
      if (colName) return (row[colName] as T) ?? null;
      return row as T;
    },
    async all<T = Record<string, unknown>>() {
      const results = sqlite.prepare(query).all(...boundValues) as T[];
      return { results, success: true };
    },
    async run() {
      const info = sqlite.prepare(query).run(...boundValues);
      return {
        success: true,
        meta: {
          changes: Number(info.changes || 0),
          last_row_id: Number(info.lastInsertRowid || 0),
        },
      };
    },
  });

  return {
    prepare(query: string) {
      return wrapStmt(query);
    },
    async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<T[]> {
      const results: T[] = [];
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        for (const stmt of statements) {
          results.push((await stmt.run()) as T);
        }
        sqlite.exec('COMMIT');
        return results;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
  };
}

function initDatabase(): Database.Database {
  const dataDir = path.resolve(__dirname, 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const dbPath = path.join(dataDir, 'linkvault.db');
  const sqlite = new Database(dbPath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');

  const schemaSql = fs.readFileSync(path.resolve(__dirname, 'schema.sql'), 'utf-8');
  sqlite.exec(schemaSql);

  const insertSetting = sqlite.prepare(
    'INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)'
  );
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    insertSetting.run(k, v);
  }

  // Ensure any legacy demo image paths migrate cleanly to /assets/demo/*
  sqlite
    .prepare(
      "UPDATE links SET image_url = '/assets/demo/fintech.jpg' WHERE image_url = '/src/assets/images/piclink_demo_fintech_1795612304991.jpg'"
    )
    .run();
  sqlite
    .prepare(
      "UPDATE links SET image_url = '/assets/demo/devguide.jpg' WHERE image_url = '/src/assets/images/piclink_demo_devguide_1795612304148.jpg'"
    )
    .run();

  // Seed initial web PicLinks workspace if database is empty
  const userCount = sqlite.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
  if (userCount.cnt === 0) {
    const now = Date.now();
    const day = 24 * 3600 * 1000;

    sqlite
      .prepare(
        'INSERT INTO users (telegram_id, username, api_key, balance_micros, total_earned_micros, is_banned, created_at) VALUES (?, ?, ?, 0, 0, 0, ?)'
      )
      .run('100000001', 'piclinks_studio', randomApiKey(), now - 14 * day);

    const insertLink = sqlite.prepare(
      `INSERT INTO links (slug, owner_telegram_id, destination_url, title, description, image_url, verified_clicks, earned_micros, expires_at, is_disabled, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, 0, ?)`
    );

    insertLink.run(
      'edge-arch',
      '100000001',
      'https://developers.cloudflare.com/pages/functions/',
      'Cloudflare Pages Edge Architecture Notes',
      'Zero-config social card meta tags and instant 302 redirects at the edge.',
      '/assets/demo/devguide.jpg',
      142,
      now - 4 * day
    );

    insertLink.run(
      'creator-kit',
      '100000001',
      'https://developer.x.com/en/docs/twitter-for-websites/cards/overview/summary-card-with-large-image',
      'X / Twitter Large Image Card Reference',
      'How summary_large_image cards render full-bleed clickable thumbnails in feeds.',
      '/assets/demo/fintech.jpg',
      89,
      now - 2 * day
    );
  }

  return sqlite;
}

function toWebRequest(req: express.Request): Request {
  const protocol = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || 'localhost:3000';
  const fullUrl = `${protocol}://${host}${req.originalUrl}`;

  const headers = new Headers();
  for (const [key, val] of Object.entries(req.headers)) {
    if (Array.isArray(val)) {
      headers.set(key, val.join(', '));
    } else if (typeof val === 'string') {
      headers.set(key, val);
    }
  }

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const rawBody = hasBody && Buffer.isBuffer(req.body) ? req.body : undefined;

  return new Request(fullUrl, {
    method: req.method,
    headers,
    body: rawBody && rawBody.length > 0 ? new Uint8Array(rawBody) : undefined,
  });
}

async function sendWebResponse(res: express.Response, webRes: Response): Promise<void> {
  res.status(webRes.status);
  webRes.headers.forEach((value, key) => {
    res.setHeader(key, value);
  });
  const buf = Buffer.from(await webRes.arrayBuffer());
  if (buf.length === 0) {
    res.end();
  } else {
    res.send(buf);
  }
}

async function startServer() {
  const sqlite = initDatabase();
  const db = createLocalD1Adapter(sqlite);

  const env: Env = {
    DB: db,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || '',
    CLICK_HMAC_SECRET: process.env.CLICK_HMAC_SECRET || '',
    APP_URL: process.env.APP_URL || '',
  };

  const app = express();
  app.set('trust proxy', true);

  app.use('/api', express.raw({ type: '*/*', limit: '6mb' }));

  app.all('/api/*', async (req, res) => {
    try {
      const webReq = toWebRequest(req);
      const webRes = await handleApiRequest(webReq, env);
      await sendWebResponse(res, webRes);
    } catch (err) {
      console.error('API route error:', err);
      res.status(500).json({ status: 'error', error: 'Internal server error' });
    }
  });

  // Dynamic Twitter/OpenGraph PicLink card + instant 302 redirect route
  app.get('/r/:slug', async (req, res) => {
    try {
      const webReq = toWebRequest(req);
      const webRes = await renderPicLinkPage(req.params.slug, webReq, env);
      await sendWebResponse(res, webRes);
    } catch (err) {
      console.error('PicLink route error:', err);
      res.status(500).send('Unable to render PicLink');
    }
  });

  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve(__dirname, 'dist'));

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`LinkVault PicLinks server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start LinkVault server:', err);
  process.exit(1);
});
