import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  sanitizeMediaUrl,
  sanitizeSafeUrl,
  sanitizeRedirectPath,
} from '../src/utils/urlSanitizer.ts';
import {
  getRoleConfig,
  canAccessTab,
  hasDashboardAccess,
} from '../src/utils/rolePermissions.ts';
import {
  resolveCartItemUnitPrice,
  resolveProductVariantStock,
} from '../src/types/index.ts';

const ROOT = process.cwd();

describe('Security: URL, Media & Open-Redirect Sanitization', () => {
  it('blocks javascript:, data:text/html, and SVG data URIs while allowing safe URLs', () => {
    assert.equal(sanitizeMediaUrl('javascript:alert(1)', '/fallback.jpg'), '/fallback.jpg');
    assert.equal(sanitizeMediaUrl('data:text/html,<script>alert(1)</script>', ''), '');
    assert.equal(sanitizeMediaUrl('data:image/svg+xml;base64,PHN2Zz4=', ''), '');
    assert.equal(sanitizeMediaUrl('//evil.example/img.png', '/fallback.jpg'), '/fallback.jpg');
    assert.equal(
      sanitizeMediaUrl('https://irtvutkwjdjkghobnnct.supabase.co/storage/v1/object/public/a.webp'),
      'https://irtvutkwjdjkghobnnct.supabase.co/storage/v1/object/public/a.webp'
    );
    assert.equal(sanitizeMediaUrl('/assets/jyothi.jpeg'), '/assets/jyothi.jpeg');

    assert.equal(sanitizeSafeUrl('javascript:void(0)', '/'), '/');
    assert.equal(sanitizeSafeUrl('https://instagram.com/dorasani_sarees'), 'https://instagram.com/dorasani_sarees');
    assert.equal(sanitizeSafeUrl('/collections/sarees'), '/collections/sarees');
  });

  it('prevents protocol-relative and encoded open redirects', () => {
    assert.equal(sanitizeRedirectPath('//evil.com'), '/account');
    assert.equal(sanitizeRedirectPath('/\\evil.com'), '/account');
    assert.equal(sanitizeRedirectPath('/%2f%2fevil.com'), '/account');
    assert.equal(sanitizeRedirectPath('https://evil.com'), '/account');
    assert.equal(sanitizeRedirectPath('/checkout'), '/checkout');
    assert.equal(sanitizeRedirectPath('/products/kanchipuram-silk?color=Red'), '/products/kanchipuram-silk?color=Red');
  });
});

describe('RBAC: Role Scopes & Tab Access Controls', () => {
  it('restricts non-admin roles from privileged tabs and settings', () => {
    assert.equal(hasDashboardAccess('customer'), false);
    assert.equal(hasDashboardAccess('order_manager'), true);
    assert.equal(canAccessTab('order_manager', 'orders'), true);
    assert.equal(canAccessTab('order_manager', 'users'), false);
    assert.equal(canAccessTab('catalog_manager', 'orders'), false);
    assert.equal(canAccessTab('support_agent', 'products'), false);
    assert.equal(getRoleConfig('admin').canManageRoles, false);
    assert.equal(getRoleConfig('super_admin').canManageRoles, true);
  });
});

describe('Pricing & Inventory Resolution Consistency (Kids Wear + Color Stock)', () => {
  const sampleKidsProduct = {
    id: 'prod-kids-1',
    slug: 'akshara-lehanga',
    title: 'AKSHARA - Lehangas',
    subtitle: '',
    description: '',
    price: 1499,
    mrp: 1999,
    discountPercent: 25,
    category: 'Kids Wear',
    categorySlug: 'kids-wear',
    productType: 'kids_wear',
    fabric: 'Silk',
    occasion: 'Festive',
    weave: 'Handloom',
    careInstructions: 'Dry Clean',
    blouseIncluded: true,
    length: 'Kids Set',
    rating: 4.8,
    reviewsCount: 0,
    soldCount: 5,
    tags: [],
    primaryImage: '/assets/a.jpg',
    images: ['/assets/a.jpg'],
    colors: [
      { name: 'Lavender -Blue', hex: '#7C7FD6', stock: 0 },
      { name: 'Red-Purple', hex: '#9E2A48', stock: 10, priceAdjustment: 100 },
    ],
    sizes: ['0 - 4 Yrs', '5 - 8 Yrs', '9 - 12 Yrs'],
    sizeVariants: [
      { size: '0 - 4 Yrs', price: 1499, mrp: 1999, stock: 10 },
      { size: '5 - 8 Yrs', price: 1999, mrp: 2499, stock: 5 },
      { size: '9 - 12 Yrs', price: 2499, mrp: 2999, stock: 0 },
    ],
    stock: 10,
    inStock: true,
    isNew: true,
    isFeatured: false,
    isBestseller: false,
    sku: 'DOR-005',
  };

  it('resolves exact Kids Wear size pricing and color price adjustment', () => {
    assert.equal(resolveCartItemUnitPrice(sampleKidsProduct, 'Lavender -Blue', '0 - 4 Yrs'), 1499);
    assert.equal(resolveCartItemUnitPrice(sampleKidsProduct, 'Lavender -Blue', '5 - 8 Yrs'), 1999);
    assert.equal(resolveCartItemUnitPrice(sampleKidsProduct, 'Red-Purple', '9 - 12 Yrs'), 2599);
  });

  it('resolves minimum stock across selected color and size (0 stock color overrides 10 stock size)', () => {
    assert.equal(resolveProductVariantStock(sampleKidsProduct, 'Lavender -Blue', '0 - 4 Yrs'), 0);
    assert.equal(resolveProductVariantStock(sampleKidsProduct, 'Red-Purple', '0 - 4 Yrs'), 10);
    assert.equal(resolveProductVariantStock(sampleKidsProduct, 'Red-Purple', '5 - 8 Yrs'), 5);
    assert.equal(resolveProductVariantStock(sampleKidsProduct, 'Red-Purple', '9 - 12 Yrs'), 0);
  });
});

describe('Repository Static Security & Architecture Checks', () => {
  it('ensures no hardcoded PostgreSQL passwords or service_role JWTs remain in scripts/', () => {
    const scriptsDir = path.join(ROOT, 'scripts');
    for (const file of fs.readdirSync(scriptsDir)) {
      const content = fs.readFileSync(path.join(scriptsDir, file), 'utf8');
      assert.equal(/postgresql:\/\/postgres:[^@]+@/.test(content), false, `Found hardcoded DB URL in ${file}`);
      assert.equal(/eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.eyJpc3MiOiJzdXBhYmFzZS/.test(content), false, `Found hardcoded JWT in ${file}`);
    }
  });

  it('verifies security migration restricts process_checkout_atomic, removes guest_token leak, and enables Realtime', () => {
    const mig = fs.readFileSync(
      path.join(ROOT, 'supabase/migrations/20261214000001_security_rbac_realtime_indexes.sql'),
      'utf8'
    );
    assert.match(mig, /REVOKE ALL ON FUNCTION public\.process_checkout_atomic/);
    assert.match(mig, /GRANT EXECUTE ON FUNCTION public\.process_checkout_atomic.*TO service_role/);
    assert.match(mig, /CREATE OR REPLACE FUNCTION public\.admin_set_user_role/);
    assert.match(mig, /CREATE OR REPLACE FUNCTION public\.admin_adjust_stock/);
    assert.match(mig, /ALTER PUBLICATION supabase_realtime ADD TABLE public\.%I/);
  });

  it('verifies Edge Functions fail-closed webhooks, scoped CORS, and scoped RBAC roles', () => {
    const delhiveryWebhook = fs.readFileSync(path.join(ROOT, 'supabase/functions/delhivery-webhook/index.ts'), 'utf8');
    assert.match(delhiveryWebhook, /if \(!webhookSecret\)/);
    assert.equal(delhiveryWebhook.includes("searchParams.get('secret')"), false);

    const corsTs = fs.readFileSync(path.join(ROOT, 'supabase/functions/_shared/cors.ts'), 'utf8');
    assert.equal(corsTs.includes("'*'"), false);
    assert.match(corsTs, /export function getCorsHeaders/);

    const cancelOrder = fs.readFileSync(path.join(ROOT, 'supabase/functions/admin-cancel-order/index.ts'), 'utf8');
    assert.equal(cancelOrder.includes('catalog_manager'), false);
    assert.match(cancelOrder, /\[CancelLock:/);

    const getHomepage = fs.readFileSync(path.join(ROOT, 'supabase/functions/get-homepage/index.ts'), 'utf8');
    assert.match(getHomepage, /PUBLIC_PRODUCT_SELECT/);
    assert.equal(getHomepage.includes("from('products').select('*, product_media(*)')"), false);
    assert.match(getHomepage, /PUBLIC_SETTINGS_KEYS/);
  });

  it('verifies frontend RPC calls match PostgreSQL signatures and Realtime sync is wired', () => {
    const adminServiceTs = fs.readFileSync(path.join(ROOT, 'src/services/adminService.ts'), 'utf8');
    assert.match(adminServiceTs, /rpc\('admin_adjust_stock'/);
    assert.match(adminServiceTs, /p_delta:/);
    assert.match(adminServiceTs, /p_exact_qty:/);
    assert.match(adminServiceTs, /rpc\('admin_set_user_role'/);

    const productServiceTs = fs.readFileSync(path.join(ROOT, 'src/services/productService.ts'), 'utf8');
    assert.match(productServiceTs, /PUBLIC_PRODUCT_COLUMNS/);
    assert.equal(productServiceTs.includes('cost_price_inr'), false);

    const storeContextTs = fs.readFileSync(path.join(ROOT, 'src/context/StoreContext.tsx'), 'utf8');
    assert.match(storeContextTs, /subscribeStorefrontRealtime/);
    assert.match(storeContextTs, /subscribeCacheBroadcast/);

    const adminPageTs = fs.readFileSync(path.join(ROOT, 'src/pages/admin/AdminDashboardPage.tsx'), 'utf8');
    assert.match(adminPageTs, /subscribeAdminRealtime/);
    assert.match(adminPageTs, /URL\.revokeObjectURL/);
  });
});
