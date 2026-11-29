import type { AppSettingsMap, D1Database } from './types.ts';

export const DEFAULT_SETTINGS: AppSettingsMap = {
  site_name: 'LinkVault',
  site_logo_url: '',
};

export function escapeHtml(input: string): string {
  return String(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function validateHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function validateImageUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length > 2048) return null;
  if (
    trimmed.startsWith('/api/img/') ||
    trimmed.startsWith('/assets/')
  ) {
    if (/^\/[a-zA-Z0-9/_\-.]+$/.test(trimmed) && !trimmed.includes('..')) {
      return trimmed;
    }
    return null;
  }
  return validateHttpUrl(trimmed);
}

export function sanitizeSlug(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^[a-zA-Z0-9_-]{3,40}$/.test(trimmed)) return null;
  const reserved = new Set(['admin', 'api', 'r', 'health', 'assets', 'static']);
  if (reserved.has(trimmed.toLowerCase())) return null;
  return trimmed;
}

export function buildPicLinkUrl(origin: string, slug: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}/r/${encodeURIComponent(slug)}`;
}

export function extractDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'external link';
  }
}

export async function loadSettings(db: D1Database): Promise<AppSettingsMap> {
  const { results } = await db
    .prepare('SELECT key, value FROM app_settings')
    .all<{ key: string; value: string }>();
  const map: Record<string, string> = { ...DEFAULT_SETTINGS };
  for (const row of results) {
    map[row.key] = row.value;
  }
  return map as unknown as AppSettingsMap;
}

export function publicSettingsView(settings: AppSettingsMap) {
  return {
    site_name: settings.site_name || 'LinkVault',
    site_logo_url: settings.site_logo_url || '',
  };
}

export function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

export function errorResponse(error: string, status = 400): Response {
  return jsonResponse({ status: 'error', error }, status);
}
