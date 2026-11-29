import {
  getSigningSecret,
  hashPassword,
  randomApiKey,
  randomFileId,
  randomSlug,
  sha256Hex,
  signToken,
  verifyPassword,
  verifyPlaintextConstantTime,
  verifyToken,
} from './crypto.ts';
import {
  buildPicLinkUrl,
  errorResponse,
  extractDomain,
  jsonResponse,
  loadSettings,
  publicSettingsView,
  sanitizeSlug,
  validateHttpUrl,
  validateImageUrl,
} from './helpers.ts';
import type {
  AppSettingsMap,
  D1Database,
  Env,
  LinkRow,
  UserRow,
} from './types.ts';

const WORKSPACE_OWNER_ID = '100000001';
const ADMIN_API_OWNER_ID = '900000002';

const ALLOWED_SETTING_KEYS = new Set(['site_name', 'site_logo_url']);

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

function getOrigin(request: Request, env: Env): string {
  if (env.APP_URL && env.APP_URL.trim().startsWith('http')) {
    return env.APP_URL.trim().replace(/\/+$/, '');
  }
  return new URL(request.url).origin;
}

async function ensureWorkspaceUser(
  db: D1Database,
  ownerId: string,
  username: string
): Promise<UserRow> {
  const existing = await db
    .prepare('SELECT * FROM users WHERE telegram_id = ? LIMIT 1')
    .bind(ownerId)
    .first<UserRow>();
  if (existing) return existing;

  const apiKey = randomApiKey();
  const now = Date.now();
  await db
    .prepare(
      'INSERT OR IGNORE INTO users (telegram_id, username, api_key, balance_micros, total_earned_micros, is_banned, created_at) VALUES (?, ?, ?, 0, 0, 0, ?)'
    )
    .bind(ownerId, username, apiKey, now)
    .run();

  const created = await db
    .prepare('SELECT * FROM users WHERE telegram_id = ? LIMIT 1')
    .bind(ownerId)
    .first<UserRow>();
  if (!created) {
    throw new Error('Failed to initialize workspace profile');
  }
  return created;
}

function formatLinkForClient(link: LinkRow, origin: string) {
  return {
    id: link.id,
    slug: link.slug,
    destination_url: link.destination_url,
    title: link.title,
    description: link.description,
    image_url: link.image_url,
    verified_clicks: link.verified_clicks,
    expires_at: link.expires_at,
    is_disabled: link.is_disabled,
    created_at: link.created_at,
    is_piclink: Boolean(link.title || link.image_url || link.description),
    domain: extractDomain(link.destination_url),
    piclink_url: buildPicLinkUrl(origin, link.slug),
    preview_url: `${buildPicLinkUrl(origin, link.slug)}?preview=1`,
  };
}

function computeExpiryTimestamp(expiry: unknown): number | null {
  if (expiry === '24h') return Date.now() + 24 * 60 * 60 * 1000;
  if (expiry === '7d') return Date.now() + 7 * 24 * 60 * 60 * 1000;
  return null;
}

async function resolveSigningSecret(env: Env, settings: AppSettingsMap): Promise<string> {
  const envKey = (env.CLICK_HMAC_SECRET || '').trim();
  if (envKey.length > 0) {
    return sha256Hex(`lv_hmac_v1:${envKey}`);
  }
  const existing = (settings.signing_secret || '').trim();
  if (existing.length >= 32) {
    return existing;
  }
  const generated = getSigningSecret();
  await env.DB.prepare(
    "INSERT OR IGNORE INTO app_settings (key, value) VALUES ('signing_secret', ?)"
  )
    .bind(generated)
    .run();
  const persisted = await env.DB.prepare(
    "SELECT value FROM app_settings WHERE key = 'signing_secret' LIMIT 1"
  ).first<{ value: string }>();
  const finalSecret = (persisted?.value || generated).trim();
  settings.signing_secret = finalSecret;
  return finalSecret;
}

async function requireAdmin(
  request: Request,
  env: Env,
  settings: AppSettingsMap
): Promise<{ ok: boolean }> {
  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return { ok: false };
  const token = authHeader.slice(7).trim();
  if (!token) return { ok: false };

  const secret = await resolveSigningSecret(env, settings);
  const payload = await verifyToken<{ role?: string; exp?: number }>(token, secret);
  if (!payload || payload.role !== 'admin') return { ok: false };
  return { ok: true };
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function handleImageProxy(
  fileId: string,
  env: Env,
  method = 'GET'
): Promise<Response> {
  const cleanId = (fileId || '').trim();
  if (!/^[A-Za-z0-9_-]{4,160}$/.test(cleanId)) {
    return errorResponse('Invalid image identifier', 400);
  }

  const localImg = await env.DB.prepare(
    'SELECT mime_type, data_base64 FROM uploaded_images WHERE file_id = ? LIMIT 1'
  )
    .bind(cleanId)
    .first<{ mime_type: string; data_base64: string }>();

  if (!localImg) {
    return errorResponse('Image not found', 404);
  }

  const bytes = base64ToUint8Array(localImg.data_base64);
  const contentType = ALLOWED_IMAGE_MIMES.has(localImg.mime_type)
    ? localImg.mime_type
    : 'image/jpeg';

  return new Response(
    method === 'HEAD'
      ? null
      : (bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer),
    {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(bytes.byteLength),
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Access-Control-Allow-Origin': '*',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    }
  );
}

export async function handlePublicShortenApi(
  request: Request,
  env: Env
): Promise<Response> {
  const settings = await loadSettings(env.DB);
  const origin = getOrigin(request, env);
  const urlObj = new URL(request.url);

  let apiKey = '';
  let destUrl = '';
  let customSlug = '';
  let title = '';
  let description = '';
  let imageUrl = '';
  let expiry: unknown = 'never';

  if (request.method === 'GET') {
    apiKey = (urlObj.searchParams.get('api') || request.headers.get('X-API-Key') || '').trim();
    destUrl = (urlObj.searchParams.get('url') || '').trim();
    customSlug = (urlObj.searchParams.get('slug') || '').trim();
    title = (urlObj.searchParams.get('title') || '').trim().slice(0, 120);
    description = (urlObj.searchParams.get('description') || '').trim().slice(0, 280);
    imageUrl = (urlObj.searchParams.get('image_url') || '').trim();
    expiry = urlObj.searchParams.get('expiry') || 'never';
  } else if (request.method === 'POST') {
    let body: Record<string, unknown> = {};
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return errorResponse('Invalid JSON payload', 400);
    }
    apiKey = String(body.api || body.api_key || request.headers.get('X-API-Key') || '').trim();
    destUrl = String(body.url || body.destination_url || '').trim();
    customSlug = String(body.slug || '').trim();
    title = String(body.title || '').trim().slice(0, 120);
    description = String(body.description || '').trim().slice(0, 280);
    imageUrl = String(body.image_url || '').trim();
    expiry = body.expiry || 'never';
  } else {
    return errorResponse('Method not allowed', 405);
  }

  if (!apiKey) {
    return errorResponse('Missing Admin API key (provide api query param or X-API-Key header)', 401);
  }

  const storedAdminKey = (settings.admin_api_key || '').trim();
  if (!storedAdminKey) {
    return errorResponse(
      'Admin Developer API key is not initialized yet. Open /admin to generate it.',
      403
    );
  }

  const keyValid = await verifyPlaintextConstantTime(apiKey, storedAdminKey);
  if (!keyValid) {
    return errorResponse('Invalid Admin API key', 401);
  }

  const owner = await ensureWorkspaceUser(env.DB, ADMIN_API_OWNER_ID, 'piclinks_api');

  const validatedDest = validateHttpUrl(destUrl);
  if (!validatedDest) {
    return errorResponse('Invalid destination URL. Must start with http:// or https://', 400);
  }

  const validatedImg = validateImageUrl(imageUrl);
  if (validatedImg === null) {
    return errorResponse('Invalid image_url format', 400);
  }

  let slug = '';
  if (customSlug) {
    const clean = sanitizeSlug(customSlug);
    if (!clean) {
      return errorResponse(
        'Custom slug must be 3-40 alphanumeric, dash, or underscore characters',
        400
      );
    }
    const taken = await env.DB.prepare('SELECT id FROM links WHERE slug = ? LIMIT 1')
      .bind(clean)
      .first();
    if (taken) {
      return errorResponse('Custom slug is already taken', 409);
    }
    slug = clean;
  } else {
    for (let attempt = 0; attempt < 6; attempt++) {
      const candidate = randomSlug(6);
      const exists = await env.DB.prepare('SELECT id FROM links WHERE slug = ? LIMIT 1')
        .bind(candidate)
        .first();
      if (!exists) {
        slug = candidate;
        break;
      }
    }
    if (!slug) {
      return errorResponse('Could not allocate unique slug, please retry', 500);
    }
  }

  const now = Date.now();
  const expiresAt = computeExpiryTimestamp(expiry);

  await env.DB.prepare(
    `INSERT INTO links (slug, owner_telegram_id, destination_url, title, description, image_url, verified_clicks, earned_micros, expires_at, is_disabled, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, 0, ?)`
  )
    .bind(slug, owner.telegram_id, validatedDest, title, description, validatedImg, expiresAt, now)
    .run();

  return jsonResponse({
    status: 'success',
    slug,
    piclink_url: buildPicLinkUrl(origin, slug),
    destination_url: validatedDest,
    expires_at: expiresAt,
  });
}

async function parseUploadedImage(
  request: Request,
  maxBytes: number
): Promise<{ mimeType: string; imageBytes: Uint8Array } | Response> {
  let mimeType = '';
  let imageBytes: Uint8Array | null = null;

  const contentType = request.headers.get('Content-Type') || '';
  if (contentType.includes('multipart/form-data')) {
    const formData = await request.formData();
    const file = formData.get('file');
    if (!file || typeof file === 'string') {
      return errorResponse('No image file uploaded', 400);
    }
    mimeType = file.type || 'image/jpeg';
    const buf = await file.arrayBuffer();
    if (buf.byteLength === 0 || buf.byteLength > maxBytes) {
      return errorResponse(
        `Image must be smaller than ${Math.round(maxBytes / (1024 * 1024))} MB`,
        400
      );
    }
    imageBytes = new Uint8Array(buf);
  } else {
    let body: { mime_type?: string; data_base64?: string } = {};
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return errorResponse('Invalid upload body', 400);
    }
    mimeType = String(body.mime_type || 'image/jpeg');
    const b64 = String(body.data_base64 || '').replace(/^data:image\/[a-z+]+;base64,/, '');
    if (!b64) return errorResponse('Missing image data', 400);
    imageBytes = base64ToUint8Array(b64);
    if (imageBytes.byteLength === 0 || imageBytes.byteLength > maxBytes) {
      return errorResponse(
        `Image must be smaller than ${Math.round(maxBytes / (1024 * 1024))} MB`,
        400
      );
    }
  }

  if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
    return errorResponse('Supported image formats: JPG, PNG, WebP, GIF', 400);
  }

  return { mimeType, imageBytes };
}

export async function handleApiRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  const origin = getOrigin(request, env);

  // Public REST v1 & Image Serving
  if (path === '/api/v1/shorten') {
    return handlePublicShortenApi(request, env);
  }
  if (path.startsWith('/api/img/')) {
    const fileId = decodeURIComponent(path.slice('/api/img/'.length));
    return handleImageProxy(fileId, env, method);
  }

  const settings = await loadSettings(env.DB);

  // ─── PUBLIC SETTINGS ─────────────────────────────────────────────────────
  if (path === '/api/settings' && method === 'GET') {
    return jsonResponse({
      status: 'success',
      settings: publicSettingsView(settings),
    });
  }

  // ─── BOOTSTRAP ───────────────────────────────────────────────────────────
  if (path === '/api/bootstrap' && method === 'GET') {
    const workspace = await ensureWorkspaceUser(env.DB, WORKSPACE_OWNER_ID, 'piclinks_studio');

    const linksCountRow = await env.DB.prepare(
      'SELECT COUNT(*) AS cnt, COALESCE(SUM(verified_clicks), 0) AS total_clicks FROM links WHERE owner_telegram_id = ?'
    )
      .bind(workspace.telegram_id)
      .first<{ cnt: number; total_clicks: number }>();

    return jsonResponse({
      status: 'success',
      stats: {
        total_links: Number(linksCountRow?.cnt || 0),
        total_clicks: Number(linksCountRow?.total_clicks || 0),
      },
      settings: publicSettingsView(settings),
      origin,
    });
  }

  // ─── PICLINKS CRUD ───────────────────────────────────────────────────────
  if (path === '/api/links' && method === 'GET') {
    const workspace = await ensureWorkspaceUser(env.DB, WORKSPACE_OWNER_ID, 'piclinks_studio');
    const { results } = await env.DB.prepare(
      'SELECT * FROM links WHERE owner_telegram_id = ? ORDER BY created_at DESC LIMIT 200'
    )
      .bind(workspace.telegram_id)
      .all<LinkRow>();

    return jsonResponse({
      status: 'success',
      links: results.map((l) => formatLinkForClient(l, origin)),
    });
  }

  if (path === '/api/links' && method === 'POST') {
    const workspace = await ensureWorkspaceUser(env.DB, WORKSPACE_OWNER_ID, 'piclinks_studio');
    if (workspace.is_banned === 1) {
      return errorResponse('Workspace is temporarily restricted from creating links.', 403);
    }

    let body: Record<string, unknown> = {};
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return errorResponse('Invalid request body', 400);
    }

    const validatedDest = validateHttpUrl(String(body.destination_url || ''));
    if (!validatedDest) {
      return errorResponse('Please enter a valid http:// or https:// destination URL.', 400);
    }

    const title = String(body.title || '').trim().slice(0, 120);
    const description = String(body.description || '').trim().slice(0, 280);
    const validatedImg = validateImageUrl(String(body.image_url || ''));
    if (validatedImg === null) {
      return errorResponse(
        'Thumbnail image URL must be a valid https:// URL or uploaded image.',
        400
      );
    }

    const rawSlug = String(body.slug || '').trim();
    let slug = '';
    if (rawSlug) {
      const clean = sanitizeSlug(rawSlug);
      if (!clean) {
        return errorResponse(
          'Custom slug must be 3–40 characters (letters, numbers, -, _).',
          400
        );
      }
      const existing = await env.DB.prepare('SELECT id FROM links WHERE slug = ? LIMIT 1')
        .bind(clean)
        .first();
      if (existing) {
        return errorResponse('That custom slug is already in use. Choose another.', 409);
      }
      slug = clean;
    } else {
      for (let i = 0; i < 6; i++) {
        const candidate = randomSlug(6);
        const exists = await env.DB.prepare('SELECT id FROM links WHERE slug = ? LIMIT 1')
          .bind(candidate)
          .first();
        if (!exists) {
          slug = candidate;
          break;
        }
      }
      if (!slug) return errorResponse('Unable to generate unique slug', 500);
    }

    const now = Date.now();
    const expiresAt = computeExpiryTimestamp(body.expiry);

    await env.DB.prepare(
      `INSERT INTO links (slug, owner_telegram_id, destination_url, title, description, image_url, verified_clicks, earned_micros, expires_at, is_disabled, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, 0, ?)`
    )
      .bind(
        slug,
        workspace.telegram_id,
        validatedDest,
        title,
        description,
        validatedImg,
        expiresAt,
        now
      )
      .run();

    const created = await env.DB.prepare('SELECT * FROM links WHERE slug = ? LIMIT 1')
      .bind(slug)
      .first<LinkRow>();
    if (!created) return errorResponse('Failed to save PicLink', 500);

    return jsonResponse(
      {
        status: 'success',
        link: formatLinkForClient(created, origin),
      },
      201
    );
  }

  const linkIdMatch = path.match(/^\/api\/links\/(\d+)$/);
  if (linkIdMatch && method === 'PATCH') {
    const workspace = await ensureWorkspaceUser(env.DB, WORKSPACE_OWNER_ID, 'piclinks_studio');
    const linkId = Number(linkIdMatch[1]);
    const existing = await env.DB.prepare(
      'SELECT * FROM links WHERE id = ? AND owner_telegram_id = ? LIMIT 1'
    )
      .bind(linkId, workspace.telegram_id)
      .first<LinkRow>();
    if (!existing) return errorResponse('PicLink not found', 404);

    let body: Record<string, unknown> = {};
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return errorResponse('Invalid JSON payload', 400);
    }

    const nextDest =
      body.destination_url !== undefined
        ? validateHttpUrl(String(body.destination_url))
        : existing.destination_url;
    if (!nextDest) {
      return errorResponse('Destination URL must be a valid http:// or https:// link.', 400);
    }

    const nextImg =
      body.image_url !== undefined
        ? validateImageUrl(String(body.image_url))
        : existing.image_url;
    if (nextImg === null) {
      return errorResponse('Invalid thumbnail image URL', 400);
    }

    const nextTitle =
      body.title !== undefined ? String(body.title).trim().slice(0, 120) : existing.title;
    const nextDesc =
      body.description !== undefined
        ? String(body.description).trim().slice(0, 280)
        : existing.description;
    const nextExpiry =
      body.expiry !== undefined ? computeExpiryTimestamp(body.expiry) : existing.expires_at;

    await env.DB.prepare(
      `UPDATE links
       SET destination_url = ?, title = ?, description = ?, image_url = ?, expires_at = ?
       WHERE id = ? AND owner_telegram_id = ?`
    )
      .bind(nextDest, nextTitle, nextDesc, nextImg, nextExpiry, linkId, workspace.telegram_id)
      .run();

    const updated = await env.DB.prepare('SELECT * FROM links WHERE id = ? LIMIT 1')
      .bind(linkId)
      .first<LinkRow>();

    return jsonResponse({
      status: 'success',
      link: updated ? formatLinkForClient(updated, origin) : null,
    });
  }

  if (linkIdMatch && method === 'DELETE') {
    const workspace = await ensureWorkspaceUser(env.DB, WORKSPACE_OWNER_ID, 'piclinks_studio');
    const linkId = Number(linkIdMatch[1]);
    const existing = await env.DB.prepare(
      'SELECT id FROM links WHERE id = ? AND owner_telegram_id = ? LIMIT 1'
    )
      .bind(linkId, workspace.telegram_id)
      .first();
    if (!existing) return errorResponse('PicLink not found', 404);

    await env.DB.prepare('DELETE FROM links WHERE id = ? AND owner_telegram_id = ?')
      .bind(linkId, workspace.telegram_id)
      .run();

    return jsonResponse({ status: 'success', deleted_id: linkId });
  }

  // ─── IMAGE UPLOAD (STORED IN D1 & SERVED AT /api/img/:fileId) ────────────
  if (path === '/api/upload' && method === 'POST') {
    const workspace = await ensureWorkspaceUser(env.DB, WORKSPACE_OWNER_ID, 'piclinks_studio');
    if (workspace.is_banned === 1) {
      return errorResponse('Workspace is restricted', 403);
    }

    const parsed = await parseUploadedImage(request, 2 * 1024 * 1024);
    if (parsed instanceof Response) return parsed;

    const fileId = randomFileId();
    const b64 = arrayBufferToBase64(
      parsed.imageBytes.buffer.slice(
        parsed.imageBytes.byteOffset,
        parsed.imageBytes.byteOffset + parsed.imageBytes.byteLength
      ) as ArrayBuffer
    );

    await env.DB.prepare(
      'INSERT INTO uploaded_images (file_id, mime_type, data_base64, created_at) VALUES (?, ?, ?, ?)'
    )
      .bind(fileId, parsed.mimeType, b64, Date.now())
      .run();

    return jsonResponse({
      status: 'success',
      file_id: fileId,
      url: `/api/img/${encodeURIComponent(fileId)}`,
      storage: 'd1',
    });
  }

  // ─── REPORT ABUSE ────────────────────────────────────────────────────────
  if (path === '/api/report' && method === 'POST') {
    let body: { slug?: string; reason?: string } = {};
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return errorResponse('Invalid JSON payload', 400);
    }

    const slug = String(body.slug || '').trim();
    const reason = String(body.reason || '').trim().slice(0, 300);
    if (!slug || !reason) {
      return errorResponse('Please specify a reason for reporting this link.', 400);
    }

    const link = await env.DB.prepare('SELECT id, slug FROM links WHERE slug = ? LIMIT 1')
      .bind(slug)
      .first<{ id: number; slug: string }>();
    if (!link) return errorResponse('Link not found', 404);

    await env.DB.prepare(
      'INSERT INTO abuse_reports (link_id, slug, reporter_id, reason, created_at) VALUES (?, ?, ?, ?, ?)'
    )
      .bind(link.id, link.slug, 'web_visitor', reason, Date.now())
      .run();

    return jsonResponse({
      status: 'success',
      message: 'Report submitted for moderation review.',
    });
  }

  // ─── ADMIN AUTHENTICATION ────────────────────────────────────────────────
  if (path === '/api/admin/status' && method === 'GET') {
    const envPassword = (env.ADMIN_PASSWORD || '').trim();
    const hasHash = Boolean(
      settings.admin_password_hash && settings.admin_password_hash.length > 10
    );
    return jsonResponse({
      status: 'success',
      env_managed: Boolean(envPassword),
      needs_setup: !envPassword && !hasHash,
    });
  }

  if (path === '/api/admin/bootstrap' && method === 'POST') {
    const envPassword = (env.ADMIN_PASSWORD || '').trim();
    const hasHash = Boolean(
      settings.admin_password_hash && settings.admin_password_hash.length > 10
    );
    if (envPassword || hasHash) {
      return errorResponse('Admin password is already configured.', 403);
    }

    let body: { password?: string } = {};
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return errorResponse('Invalid JSON payload', 400);
    }

    const password = String(body.password || '');
    if (password.length < 8 || password.length > 128) {
      return errorResponse('Password must be between 8 and 128 characters.', 400);
    }

    const hashed = await hashPassword(password);
    const insertRes = await env.DB.prepare(
      "INSERT OR IGNORE INTO app_settings (key, value) VALUES ('admin_password_hash', ?)"
    )
      .bind(hashed)
      .run();

    if (insertRes.meta.changes === 0) {
      return errorResponse('Admin password was already claimed.', 403);
    }

    const secret = await resolveSigningSecret(env, settings);
    const token = await signToken(
      { role: 'admin', exp: Date.now() + 12 * 60 * 60 * 1000 },
      secret
    );

    return jsonResponse({ status: 'success', token });
  }

  if (path === '/api/admin/login' && method === 'POST') {
    let body: { password?: string } = {};
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return errorResponse('Invalid JSON payload', 400);
    }

    const password = String(body.password || '');
    if (!password) return errorResponse('Password is required.', 400);

    const envPassword = (env.ADMIN_PASSWORD || '').trim();
    let valid = false;

    if (envPassword) {
      valid = await verifyPlaintextConstantTime(password, envPassword);
    } else if (settings.admin_password_hash) {
      valid = await verifyPassword(password, settings.admin_password_hash);
    } else {
      return errorResponse('Admin password not set up yet.', 400);
    }

    if (!valid) {
      return errorResponse('Invalid admin password.', 401);
    }

    const secret = await resolveSigningSecret(env, settings);
    const token = await signToken(
      { role: 'admin', exp: Date.now() + 12 * 60 * 60 * 1000 },
      secret
    );

    return jsonResponse({ status: 'success', token });
  }

  // ─── PROTECTED ADMIN ROUTES ──────────────────────────────────────────────
  if (path.startsWith('/api/admin/')) {
    const auth = await requireAdmin(request, env, settings);
    if (!auth.ok) {
      return errorResponse('Admin authentication required.', 401);
    }

    if (path === '/api/admin/dashboard' && method === 'GET') {
      const linksStats = await env.DB.prepare(
        'SELECT COUNT(*) AS cnt, COALESCE(SUM(verified_clicks), 0) AS clicks FROM links'
      ).first<{ cnt: number; clicks: number }>();
      const imagesCount = await env.DB.prepare(
        'SELECT COUNT(*) AS cnt FROM uploaded_images'
      ).first<{ cnt: number }>();
      const reportsCount = await env.DB.prepare(
        'SELECT COUNT(*) AS cnt FROM abuse_reports'
      ).first<{ cnt: number }>();

      return jsonResponse({
        status: 'success',
        metrics: {
          total_links: Number(linksStats?.cnt || 0),
          total_clicks: Number(linksStats?.clicks || 0),
          uploaded_images_count: Number(imagesCount?.cnt || 0),
          abuse_reports_count: Number(reportsCount?.cnt || 0),
        },
      });
    }

    if (path === '/api/admin/links' && method === 'GET') {
      const q = (url.searchParams.get('q') || '').trim();
      const like = `%${q}%`;
      const query = q
        ? `SELECT l.*,
             (SELECT COUNT(*) FROM abuse_reports ar WHERE ar.link_id = l.id) AS reports_count
           FROM links l
           WHERE l.slug LIKE ? OR l.destination_url LIKE ? OR l.title LIKE ?
           ORDER BY l.created_at DESC LIMIT 150`
        : `SELECT l.*,
             (SELECT COUNT(*) FROM abuse_reports ar WHERE ar.link_id = l.id) AS reports_count
           FROM links l
           ORDER BY l.created_at DESC LIMIT 150`;

      const stmt = q
        ? env.DB.prepare(query).bind(like, like, like)
        : env.DB.prepare(query);
      const { results } = await stmt.all();

      return jsonResponse({ status: 'success', links: results });
    }

    const adminLinkMatch = path.match(/^\/api\/admin\/links\/(\d+)$/);
    if (adminLinkMatch && method === 'PATCH') {
      const linkId = Number(adminLinkMatch[1]);
      let body: { is_disabled?: boolean } = {};
      try {
        body = (await request.json()) as typeof body;
      } catch {
        return errorResponse('Invalid JSON payload', 400);
      }
      const disabledVal = body.is_disabled ? 1 : 0;
      await env.DB.prepare('UPDATE links SET is_disabled = ? WHERE id = ?')
        .bind(disabledVal, linkId)
        .run();
      return jsonResponse({ status: 'success', id: linkId, is_disabled: disabledVal });
    }

    if (adminLinkMatch && method === 'DELETE') {
      const linkId = Number(adminLinkMatch[1]);
      await env.DB.prepare('DELETE FROM abuse_reports WHERE link_id = ?').bind(linkId).run();
      await env.DB.prepare('DELETE FROM links WHERE id = ?').bind(linkId).run();
      return jsonResponse({ status: 'success', deleted_id: linkId });
    }

    if (path === '/api/admin/api-key' && method === 'GET') {
      let adminKey = (settings.admin_api_key || '').trim();
      if (!adminKey) {
        adminKey = randomApiKey();
        await env.DB.prepare(
          "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('admin_api_key', ?)"
        )
          .bind(adminKey)
          .run();
      }
      return jsonResponse({
        status: 'success',
        api_key: adminKey,
        origin,
      });
    }

    if (path === '/api/admin/api-key/regenerate' && method === 'POST') {
      const nextKey = randomApiKey();
      await env.DB.prepare(
        "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('admin_api_key', ?)"
      )
        .bind(nextKey)
        .run();
      return jsonResponse({
        status: 'success',
        api_key: nextKey,
      });
    }

    if (path === '/api/admin/upload-logo' && method === 'POST') {
      const parsed = await parseUploadedImage(request, 2 * 1024 * 1024);
      if (parsed instanceof Response) return parsed;

      const fileId = randomFileId();
      const b64 = arrayBufferToBase64(
        parsed.imageBytes.buffer.slice(
          parsed.imageBytes.byteOffset,
          parsed.imageBytes.byteOffset + parsed.imageBytes.byteLength
        ) as ArrayBuffer
      );

      await env.DB.prepare(
        'INSERT INTO uploaded_images (file_id, mime_type, data_base64, created_at) VALUES (?, ?, ?, ?)'
      )
        .bind(fileId, parsed.mimeType, b64, Date.now())
        .run();

      const logoUrl = `/api/img/${encodeURIComponent(fileId)}`;
      await env.DB.prepare(
        "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('site_logo_url', ?)"
      )
        .bind(logoUrl)
        .run();

      return jsonResponse({
        status: 'success',
        url: logoUrl,
        storage: 'd1',
      });
    }

    if (path === '/api/admin/change-password' && method === 'POST') {
      if ((env.ADMIN_PASSWORD || '').trim()) {
        return errorResponse(
          'Admin password is managed by the ADMIN_PASSWORD environment secret in Cloudflare Pages.',
          400
        );
      }
      let body: { new_password?: string } = {};
      try {
        body = (await request.json()) as typeof body;
      } catch {
        return errorResponse('Invalid JSON payload', 400);
      }
      const nextPwd = String(body.new_password || '');
      if (nextPwd.length < 8 || nextPwd.length > 128) {
        return errorResponse('New password must be 8–128 characters.', 400);
      }
      const hashed = await hashPassword(nextPwd);
      await env.DB.prepare(
        "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('admin_password_hash', ?)"
      )
        .bind(hashed)
        .run();

      return jsonResponse({ status: 'success', message: 'Admin password updated.' });
    }

    if (path === '/api/admin/settings' && method === 'GET') {
      return jsonResponse({
        status: 'success',
        settings: publicSettingsView(settings),
      });
    }

    if (path === '/api/admin/settings' && method === 'PUT') {
      let body: Record<string, unknown> = {};
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return errorResponse('Invalid JSON payload', 400);
      }

      const statements = [];
      for (const [key, val] of Object.entries(body)) {
        if (!ALLOWED_SETTING_KEYS.has(key)) continue;
        const strVal = String(val ?? '').trim().slice(0, key === 'site_name' ? 60 : 2048);

        if (key === 'site_logo_url' && strVal && validateImageUrl(strVal) === null) {
          return errorResponse(
            'Brand Logo URL must be a valid https:// URL or uploaded image path.',
            400
          );
        }
        statements.push(
          env.DB.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)').bind(
            key,
            strVal
          )
        );
      }

      if (statements.length > 0) {
        await env.DB.batch(statements);
      }

      const updated = await loadSettings(env.DB);
      return jsonResponse({
        status: 'success',
        settings: publicSettingsView(updated),
      });
    }
  }

  return errorResponse('API endpoint not found', 404);
}
