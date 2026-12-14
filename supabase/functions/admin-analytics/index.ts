/// <reference path="../deno.d.ts" />
import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { getCorsHeaders } from '../_shared/cors.ts';
import { getSupabaseAdmin, getSupabaseClient } from '../_shared/supabaseClient.ts';

serve(async (req: Request) => {
  const headers = { ...getCorsHeaders(req), 'Content-Type': 'application/json' };
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: getCorsHeaders(req) });
  }
  if (req.method !== 'GET' && req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers,
    });
  }

  try {
    const supabase = getSupabaseClient(req);
    const admin = getSupabaseAdmin();

    // Verify user authorization
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized. Sign in required.' }),
        { status: 401, headers }
      );
    }

    // Verify scoped admin role (supports users with multiple role rows and admin_emails allowlist)
    const allowedRoles = ['super_admin', 'admin', 'order_manager'];
    const { data: roleRows, error: roleError } = await admin
      .from('user_roles')
      .select('role')
      .eq('user_id', user.id)
      .in('role', allowedRoles)
      .limit(1);

    let hasAdminAccess = !roleError && Boolean(roleRows && roleRows.length > 0);

    if (!hasAdminAccess && user.email) {
      const { data: adminEmailEntry } = await admin
        .from('admin_emails')
        .select('role')
        .eq('email', user.email.trim().toLowerCase())
        .eq('is_active', true)
        .maybeSingle();

      if (adminEmailEntry && allowedRoles.includes(adminEmailEntry.role)) {
        await admin.from('user_roles').upsert(
          { user_id: user.id, role: adminEmailEntry.role },
          { onConflict: 'user_id,role' }
        );
        hasAdminAccess = true;
      }
    }

    if (!hasAdminAccess) {
      return new Response(
        JSON.stringify({ error: 'Forbidden. Admin privileges required.' }),
        { status: 403, headers }
      );
    }

    // Fetch full analytical aggregates
    const [ordersRes, lowStockRes, topSellersRes, couponsRes] = await Promise.all([
      admin
        .from('orders')
        .select('id, order_number, total_inr, order_status, payment_status, admin_notes, created_at, refunds (id, status, notes), order_status_history (new_status)')
        .order('created_at', { ascending: false })
        .limit(10000),
      admin.from('products').select('id, title, stock_quantity, sku, mrp_inr, price_inr').filter('stock_quantity', 'lte', 5).limit(20),
      admin.from('products').select('id, title, sold_count, price_inr').order('sold_count', { ascending: false }).limit(10),
      admin.from('coupons').select('code, used_count, discount_value, is_active')
    ]);

    if (ordersRes.error) {
      throw new Error('Orders query failed');
    }

    const orders = ordersRes.data || [];
    const isOrderCancelledOrRefunded = (o: any): boolean => {
      const status = String(o?.order_status || '').toLowerCase();
      const payStatus = String(o?.payment_status || '').toLowerCase();
      const refunds = Array.isArray(o?.refunds) ? o.refunds : [];
      const history = Array.isArray(o?.order_status_history) ? o.order_status_history : [];
      return (
        status === 'cancelled' ||
        status === 'refunded' ||
        status === 'returned' ||
        payStatus === 'refunded' ||
        (typeof o?.admin_notes === 'string' && /\[Cancelled by admin/i.test(o.admin_notes)) ||
        history.some((h: any) => String(h?.new_status || '').toLowerCase() === 'cancelled') ||
        refunds.some((r: any) => String(r?.status || '').toLowerCase() !== 'failed')
      );
    };

    const validOrders = orders.filter((o: any) => !isOrderCancelledOrRefunded(o));

    const totalRevenue = validOrders.reduce((sum: number, o: any) => sum + (o.total_inr || 0), 0);
    const averageOrderValue = validOrders.length ? Math.round(totalRevenue / validOrders.length) : 0;

    return new Response(
      JSON.stringify({
        summary: {
          totalRevenue,
          averageOrderValue,
          totalOrdersCount: orders.length,
          deliveredOrders: validOrders.filter((o: any) => o.order_status === 'delivered').length,
          pendingOrders: validOrders.filter((o: any) => o.order_status === 'pending' || o.order_status === 'confirmed').length,
          cancelledOrRefundedOrders: orders.length - validOrders.length,
        },
        lowStockAlerts: lowStockRes.data || [],
        topSellingProducts: topSellersRes.data || [],
        couponPerformance: couponsRes.data || [],
        recentOrders: orders.slice(0, 10),
        generatedAt: new Date().toISOString()
      }),
      { status: 200, headers }
    );
  } catch (err) {
    console.error('[admin-analytics] Error:', err);
    return new Response(
      JSON.stringify({ error: 'Analytics calculation failed' }),
      { status: 500, headers }
    );
  }
});

