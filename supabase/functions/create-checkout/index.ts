/// <reference path="../deno.d.ts" />
import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { getCorsHeaders } from '../_shared/cors.ts';
import { getDelhiveryRuntimeConfig, manifestDelhiveryShipmentForOrder } from '../_shared/delhivery.ts';
import { getSupabaseAdmin, getSupabaseClient } from '../_shared/supabaseClient.ts';
import {
  computeServerCheckoutSummary,
  createRazorpayOrder,
  fetchFullOrderWithRelations,
  getRazorpayConfig,
  jsonResponse,
  normalizePaymentMethod,
  resolveCartItemVariants,
  upsertPaymentRecord,
  type NormalizedCartItem,
} from '../_shared/razorpay.ts';

const ALLOWED_METHODS = new Set(['razorpay', 'upi', 'card', 'netbanking', 'wallet', 'cod']);

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: getCorsHeaders(req) });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405, req);
  }

  try {
    const supabase = getSupabaseClient(req);
    const admin = getSupabaseAdmin();

    // Resolve authenticated user cleanly from JWT if signed in (ignore spoofed client userId)
    let resolvedUserId: string | null = null;
    try {
      const authHeader = req.headers.get('Authorization') || '';
      const bearerJwt = authHeader.replace(/^Bearer\s+/i, '').trim();
      if (bearerJwt && bearerJwt.split('.').length === 3) {
        const {
          data: { user: jwtUser },
        } = await admin.auth.getUser(bearerJwt);
        if (jwtUser?.id) {
          resolvedUserId = jwtUser.id;
        }
      }
      if (!resolvedUserId) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (user?.id) {
          resolvedUserId = user.id;
        }
      }
    } catch {
      resolvedUserId = null;
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return jsonResponse({ error: 'Invalid checkout request payload.' }, 400, req);
    }

    const customerName = String(body.customerName || '').trim().slice(0, 120);
    const customerEmail = String(body.customerEmail || '').trim().toLowerCase().slice(0, 180);
    const customerPhone = String(body.customerPhone || '').trim().slice(0, 24);
    const billingAddress = body.billingAddress || body.shippingAddress;
    const shippingAddress = body.shippingAddress;
    const rawItems = Array.isArray(body.items) ? body.items : [];
    const couponCode = body.couponCode ? String(body.couponCode).trim().slice(0, 64) : null;
    const paymentMethod = normalizePaymentMethod(body.paymentMethod, 'razorpay');
    const deliveryOption = 'standard';
    const customerNotes = body.orderNotes ? String(body.orderNotes).trim().slice(0, 1000) : null;
    const rawIdem =
      String(body.idempotencyKey || req.headers.get('idempotency-key') || '').trim() ||
      `idem-${crypto.randomUUID()}`;

    if (!rawItems.length) {
      return jsonResponse({ error: 'Cart cannot be empty.' }, 400, req);
    }
    if (!customerName) {
      return jsonResponse({ error: 'Customer full name is required.' }, 400, req);
    }
    if (!customerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
      return jsonResponse({ error: 'A valid email address is required.' }, 400, req);
    }
    if (customerPhone.replace(/\D/g, '').length < 10) {
      return jsonResponse({ error: 'A valid 10-digit phone number is required.' }, 400, req);
    }
    if (
      !shippingAddress ||
      !String(shippingAddress.streetAddress || '').trim() ||
      !String(shippingAddress.city || '').trim() ||
      !String(shippingAddress.state || '').trim() ||
      !/^\d{6}$/.test(String(shippingAddress.pincode || '').trim())
    ) {
      return jsonResponse(
        { error: 'Please provide a complete valid shipping address and 6-digit PIN code.' },
        400,
        req
      );
    }
    if (!ALLOWED_METHODS.has(paymentMethod)) {
      return jsonResponse({ error: 'Unsupported payment method selected.' }, 400, req);
    }

    const parsedCartItems: NormalizedCartItem[] = rawItems.map((item: any) => ({
      product_id: String(item.productId || item.product?.id || '').trim(),
      variant_id: item.variantId ? String(item.variantId).trim() : null,
      quantity: Math.min(50, Math.max(1, Math.round(Number(item.quantity) || 1))),
      size: item.selectedSize
        ? String(item.selectedSize).trim().slice(0, 48)
        : item.size
        ? String(item.size).trim().slice(0, 48)
        : null,
      selected_color: item.selectedColor
        ? String(item.selectedColor).trim().slice(0, 64)
        : null,
    }));

    if (parsedCartItems.some((item) => !item.product_id)) {
      return jsonResponse({ error: 'One or more cart items are invalid.' }, 400, req);
    }

    const cartItems = await resolveCartItemVariants(admin, parsedCartItems);

    // Check live site_settings for COD availability before processing order totals
    let codEnabled = false;
    try {
      const { data: codSetting } = await admin
        .from('site_settings')
        .select('value')
        .eq('key', 'cod_enabled')
        .maybeSingle();

      const rawCodVal = codSetting?.value;
      codEnabled =
        rawCodVal === true || String(rawCodVal ?? '').trim().toLowerCase() === 'true';
    } catch {
      codEnabled = false;
    }

    if (paymentMethod === 'cod' && !codEnabled) {
      return jsonResponse(
        {
          error:
            'Cash on Delivery (COD) is not available at present. Please complete your order online via Razorpay (UPI, Cards, Net Banking, or Wallets).',
          code: 'COD_UNAVAILABLE',
        },
        400,
        req
      );
    }

    let summary;
    try {
      summary = await computeServerCheckoutSummary(admin, cartItems, couponCode, deliveryOption, {
        userId: resolvedUserId,
        customerEmail,
      });
    } catch (validationErr: any) {
      return jsonResponse(
        { error: validationErr?.message || 'Unable to validate cart totals.' },
        400,
        req
      );
    }

    // Branch 1: Cash on Delivery (only reachable when cod_enabled = true)
    if (paymentMethod === 'cod') {
      const { data: checkoutResult, error: checkoutError } = await admin.rpc(
        'process_checkout_atomic',
        {
          p_user_id: resolvedUserId,
          p_customer_name: customerName,
          p_customer_email: customerEmail,
          p_customer_phone: customerPhone,
          p_billing_address: billingAddress,
          p_shipping_address: shippingAddress,
          p_cart_items: cartItems,
          p_coupon_code: summary.appliedCouponCode || '',
          p_payment_method: 'cod',
          p_delivery_option: deliveryOption,
          p_idempotency_key: rawIdem,
          p_customer_notes: customerNotes,
        }
      );

      if (checkoutError || !checkoutResult?.success || !checkoutResult?.order_id) {
        return jsonResponse(
          {
            error:
              checkoutError?.message ||
              checkoutResult?.error ||
              'Failed to place Cash on Delivery order.',
          },
          400,
          req
        );
      }

      const orderId = checkoutResult.order_id;
      const orderNumber = checkoutResult.order_number;
      const totalInr = Number(checkoutResult.total_inr ?? summary.totalInr);

      await upsertPaymentRecord(admin, {
        orderId,
        provider: 'cod',
        providerOrderId: orderNumber,
        amountInr: totalInr,
        currency: 'INR',
        status: 'pending',
        paymentMethodDetails: {
          method: 'cod',
          delivery_option: deliveryOption,
        },
      });

      try {
        const delhiveryCfg = await getDelhiveryRuntimeConfig(admin);
        if (delhiveryCfg.enabled && delhiveryCfg.autoManifest && delhiveryCfg.token) {
          await manifestDelhiveryShipmentForOrder(admin, orderId);
        }
      } catch (delhiveryErr) {
        console.warn('[create-checkout] Non-blocking Delhivery auto-manifest failed:', delhiveryErr);
      }

      const fullOrder = await fetchFullOrderWithRelations(admin, orderId);

      return jsonResponse(
        {
          success: true,
          flow: 'cod',
          orderId,
          orderNumber,
          total: totalInr,
          order: fullOrder,
        },
        200,
        req
      );
    }

    // Branch 2: Razorpay Online Payment — verify server config and create a Razorpay Order
    const { keyId, keySecret } = getRazorpayConfig();
    if (!keyId || !keySecret) {
      return jsonResponse(
        {
          error: 'Online payment gateway is temporarily unavailable. Please try again later.',
          code: 'RAZORPAY_NOT_CONFIGURED',
        },
        503,
        req
      );
    }

    if (summary.expectedAmountPaise < 100) {
      return jsonResponse(
        {
          error: codEnabled
            ? 'Online payments require a payable amount of at least ₹1. Please choose Cash on Delivery for zero-value orders.'
            : 'Online payments require a payable amount of at least ₹1.',
        },
        400,
        req
      );
    }

    // Scoped idempotency check: prevent cross-customer session disclosure
    const { data: rawExistingSession } = await admin
      .from('checkout_sessions')
      .select('*')
      .eq('idempotency_key', rawIdem)
      .maybeSingle();

    const sameActor =
      rawExistingSession &&
      ((resolvedUserId && rawExistingSession.user_id === resolvedUserId) ||
        (!resolvedUserId &&
          !rawExistingSession.user_id &&
          String(rawExistingSession.customer_email || '').trim().toLowerCase() === customerEmail));

    const existingSession = sameActor ? rawExistingSession : null;
    const effectiveIdemKey = rawExistingSession && !sameActor ? `${rawIdem}-${crypto.randomUUID()}` : rawIdem;

    if (existingSession) {
      if (existingSession.status === 'paid' && existingSession.order_id) {
        const existingOrder = await fetchFullOrderWithRelations(admin, existingSession.order_id);
        return jsonResponse(
          {
            success: true,
            flow: 'razorpay',
            alreadyPaid: true,
            checkoutSessionId: existingSession.id,
            orderId: existingSession.order_id,
            orderNumber: existingOrder?.order_number,
            total: existingSession.total_inr,
            order: existingOrder,
          },
          200,
          req
        );
      }

      if (
        existingSession.status === 'created' &&
        existingSession.razorpay_order_id &&
        existingSession.expected_amount_paise === summary.expectedAmountPaise
      ) {
        return jsonResponse(
          {
            success: true,
            flow: 'razorpay',
            checkoutSessionId: existingSession.id,
            keyId,
            razorpayOrderId: existingSession.razorpay_order_id,
            amountInPaise: existingSession.expected_amount_paise,
            currency: existingSession.currency || 'INR',
            subtotal: existingSession.subtotal_inr,
            discount: existingSession.discount_inr,
            shippingFee: existingSession.shipping_fee_inr,
            total: existingSession.total_inr,
            paymentGateway: {
              provider: 'razorpay',
              gatewayOrderId: existingSession.razorpay_order_id,
              amountInPaise: existingSession.expected_amount_paise,
              currency: existingSession.currency || 'INR',
              keyId,
            },
          },
          200,
          req
        );
      }
    }

    const sessionId = existingSession?.id || crypto.randomUUID();
    const receipt = `dor_${sessionId.replace(/-/g, '').slice(0, 32)}`;

    const rzpOrder = await createRazorpayOrder({
      keyId,
      keySecret,
      amountInPaise: summary.expectedAmountPaise,
      currency: 'INR',
      receipt,
      notes: {
        checkout_session_id: sessionId,
        customer_name: customerName.slice(0, 120),
        customer_email: customerEmail.slice(0, 120),
        delivery_option: deliveryOption,
      },
    });

    if (!rzpOrder?.id) {
      return jsonResponse({ error: 'Razorpay did not return a valid order ID.' }, 502, req);
    }

    const nowIso = new Date().toISOString();
    const expiresIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    const sessionRecord = {
      id: sessionId,
      user_id: resolvedUserId,
      idempotency_key: effectiveIdemKey,
      customer_name: customerName,
      customer_email: customerEmail,
      customer_phone: customerPhone,
      billing_address: billingAddress,
      shipping_address: shippingAddress,
      cart_items: cartItems,
      coupon_code: summary.appliedCouponCode,
      payment_method: paymentMethod,
      delivery_option: deliveryOption,
      customer_notes: customerNotes,
      subtotal_inr: summary.subtotalInr,
      discount_inr: summary.discountInr,
      shipping_fee_inr: summary.shippingFeeInr,
      total_inr: summary.totalInr,
      expected_amount_paise: summary.expectedAmountPaise,
      currency: 'INR',
      razorpay_order_id: rzpOrder.id,
      razorpay_payment_id: null,
      status: 'created',
      error_code: null,
      error_description: null,
      expires_at: expiresIso,
      updated_at: nowIso,
    };

    const { error: sessionErr } = existingSession
      ? await admin.from('checkout_sessions').update(sessionRecord).eq('id', sessionId)
      : await admin.from('checkout_sessions').insert(sessionRecord);

    if (sessionErr) {
      throw new Error('Failed to store Razorpay checkout session.');
    }

    return jsonResponse(
      {
        success: true,
        flow: 'razorpay',
        checkoutSessionId: sessionId,
        keyId,
        razorpayOrderId: rzpOrder.id,
        amountInPaise: summary.expectedAmountPaise,
        currency: 'INR',
        subtotal: summary.subtotalInr,
        discount: summary.discountInr,
        shippingFee: summary.shippingFeeInr,
        total: summary.totalInr,
        paymentGateway: {
          provider: 'razorpay',
          gatewayOrderId: rzpOrder.id,
          amountInPaise: summary.expectedAmountPaise,
          currency: 'INR',
          keyId,
        },
      },
      200,
      req
    );
  } catch (err: any) {
    console.error('[create-checkout] Error:', err);
    return jsonResponse({ error: 'Unable to initialize checkout. Please try again.' }, 500, req);
  }
});
