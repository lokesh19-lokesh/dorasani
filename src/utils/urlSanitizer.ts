const SAFE_HTTP_PROTOCOLS = new Set(['https:', 'http:']);

/**
 * Validates and sanitizes image/asset URLs (allows relative paths, http/https, and safe raster data URIs).
 */
export function sanitizeMediaUrl(rawUrl: string | null | undefined, fallback = ''): string {
  const clean = String(rawUrl || '').trim();
  if (!clean) return fallback;

  if (clean.startsWith('//')) {
    return fallback;
  }

  if (clean.startsWith('/')) {
    return clean;
  }

  if (/^data:image\/(png|jpe?g|webp|gif|avif);base64,[a-z0-9+/=]+$/i.test(clean)) {
    return clean;
  }

  try {
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://dorasanicollections.com';
    const parsed = new URL(clean, origin);
    if (SAFE_HTTP_PROTOCOLS.has(parsed.protocol)) {
      return clean;
    }
  } catch {
    return fallback;
  }

  return fallback;
}

/**
 * Validates navigation/social/CTA URLs (allows relative paths or http/https URLs; blocks javascript:/data: URIs).
 */
export function sanitizeSafeUrl(rawUrl: string | null | undefined, fallback = '/'): string {
  const clean = String(rawUrl || '').trim();
  if (!clean) return fallback;

  if (clean.startsWith('/') && !clean.startsWith('//')) {
    return clean;
  }

  try {
    const parsed = new URL(clean);
    if (SAFE_HTTP_PROTOCOLS.has(parsed.protocol)) {
      return parsed.href;
    }
  } catch {
    return fallback;
  }

  return fallback;
}

/**
 * Strictly validates post-auth in-app redirect targets (must be same-origin relative path).
 */
export function sanitizeRedirectPath(rawPath: string | null | undefined, fallback = '/account'): string {
  const clean = String(rawPath || '').trim();
  if (!clean) return fallback;

  // Reject protocol-relative paths, backslashes, control chars, or explicit schemes
  if (
    !clean.startsWith('/') ||
    clean.startsWith('//') ||
    clean.includes('\\') ||
    /[\r\n\t\0]/.test(clean)
  ) {
    return fallback;
  }

  try {
    const decoded = decodeURIComponent(clean);
    if (decoded.startsWith('//') || decoded.includes('\\') || /^[a-z][a-z0-9+.-]*:/i.test(decoded)) {
      return fallback;
    }
  } catch {
    return fallback;
  }

  return clean;
}
