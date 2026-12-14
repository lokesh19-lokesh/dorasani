const DEFAULT_ALLOWED_ORIGINS = [
  'https://dorasanicollections.com',
  'https://www.dorasanicollections.com',
  'https://dorasani.com',
  'https://www.dorasani.com',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
];

function resolveAllowedOrigins(): string[] {
  const extraRaw =
    typeof Deno !== 'undefined' ? (Deno.env.get('ALLOWED_ORIGINS') || '').trim() : '';
  if (!extraRaw) return DEFAULT_ALLOWED_ORIGINS;
  const extras = extraRaw
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return Array.from(new Set([...DEFAULT_ALLOWED_ORIGINS, ...extras]));
}

export function resolveCorsOrigin(req?: Request | null): string {
  const allowed = resolveAllowedOrigins();
  const origin = req?.headers?.get('origin')?.trim().replace(/\/+$/, '') || '';
  if (origin && allowed.includes(origin)) {
    return origin;
  }
  return allowed[0];
}

export function getCorsHeaders(req?: Request | null): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': resolveCorsOrigin(req),
    'Access-Control-Allow-Headers':
      'authorization, x-client-info, apikey, content-type, idempotency-key, x-razorpay-signature, x-razorpay-event-id, x-delhivery-secret',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    Vary: 'Origin',
  };
}

export const corsHeaders = getCorsHeaders(null);

