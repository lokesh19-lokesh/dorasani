/// <reference path="../deno.d.ts" />
import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { getCorsHeaders } from '../_shared/cors.ts';
import { getSupabaseAdmin } from '../_shared/supabaseClient.ts';

const PUBLIC_PRODUCT_SELECT = `
  id, title, slug, sku, category_id, price_inr, mrp_inr, discount_percentage,
  description, short_description, fabric, weave_type, color,
  blouse_included, blouse_details, length_meters, wash_care,
  stock_quantity, in_stock, status, is_featured, is_bestseller, is_new,
  rating_avg, review_count, sold_count, specifications, tags,
  created_at, updated_at,
  product_media (*), product_variants (*)
`;

const PUBLIC_SETTINGS_KEYS = new Set([
  'store_name',
  'store_tagline',
  'announcement_bar',
  'announcement_items',
  'promo_banner',
  'hero_section',
  'hero_slides',
  'founder_section',
  'category_heroes',
  'explore_categories',
  'shop_filters',
  'kids_size_chart',
  'support_email',
  'support_phone',
  'whatsapp_number',
  'store_address',
  'instagram_url',
  'facebook_url',
  'youtube_url',
  'pinterest_url',
  'cod_enabled',
  'free_shipping_threshold',
  'standard_shipping_fee',
  'express_shipping_fee',
  'return_window_days',
  'razorpay_enabled',
  'delhivery_enabled',
]);

serve(async (req: Request) => {
  const cors = getCorsHeaders(req);
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: cors });
  }
  if (req.method !== 'GET' && req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });
  }

  try {
    const admin = getSupabaseAdmin();

    // Query high-speed consolidated public payload in parallel (excluding cost_price_inr and private settings)
    const [
      bannersRes,
      categoriesRes,
      featuredProductsRes,
      bestsellersRes,
      newArrivalsRes,
      settingsRes,
    ] = await Promise.all([
      admin.from('banners').select('*').eq('is_active', true).order('display_order'),
      admin.from('categories').select('*').eq('is_active', true).is('parent_id', null).order('display_order'),
      admin.from('products').select(PUBLIC_PRODUCT_SELECT).eq('is_featured', true).eq('status', 'active').limit(8),
      admin.from('products').select(PUBLIC_PRODUCT_SELECT).eq('is_bestseller', true).eq('status', 'active').limit(8),
      admin.from('products').select(PUBLIC_PRODUCT_SELECT).eq('is_new', true).eq('status', 'active').limit(8),
      admin.from('site_settings').select('key, value'),
    ]);

    const settingsMap = (settingsRes.data || []).reduce((acc: any, s: any) => {
      if (PUBLIC_SETTINGS_KEYS.has(String(s.key || ''))) {
        acc[s.key] = s.value;
      }
      return acc;
    }, {});

    const responsePayload = {
      banners: bannersRes.data || [],
      categories: categoriesRes.data || [],
      featuredProducts: featuredProductsRes.data || [],
      bestsellers: bestsellersRes.data || [],
      newArrivals: newArrivalsRes.data || [],
      settings: settingsMap,
      generatedAt: new Date().toISOString(),
    };

    return new Response(JSON.stringify(responsePayload), {
      status: 200,
      headers: {
        ...cors,
        'Content-Type': 'application/json',
        'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=300',
      },
    });
  } catch (err) {
    console.error('[get-homepage] Error:', err);
    return new Response(
      JSON.stringify({ error: 'Failed to fetch homepage data' }),
      { status: 500, headers: { ...cors, 'Content-Type': 'application/json' } }
    );
  }
});

