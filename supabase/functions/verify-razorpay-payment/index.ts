/// <reference path="../deno.d.ts" />
import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { getCorsHeaders } from '../_shared/cors.ts';
import { getSupabaseAdmin } from '../_shared/supabaseClient.ts';
import {
  captureRazorpayPayment,
  fetchFullOrderWithRelations,
  fetchRazorpayPayment,
  finalizePaidOrderFromSession,
  getRazorpayConfig,
  jsonResponse,
  verifyRazorpayPaymentSignature,
} from '../_shared/razorpay.ts';

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: getCorsHeaders(req) });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405, req);
  }

  try {
    const admin = getSupabaseAdmin();
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return jsonResponse({ error: 'Invalid verification request payload.' }, 400, req);
    }

    const action = String(body.action || 'verify').trim().toLowerCase();
    const checkoutSessionId = body.checkoutSessionId ? String(body.checkoutSessionId).trim() : null;
    const razorpayOrderId = body.razorpayOrderId
      ? String(body.razorpayOrderId).trim()
      : body.razorpay_order_id
      ? String(body.razorpay_order_id).trim()
      : null;
    const razorpayPaymentId = body.razorpayPaymentId
      ? String(body.razorpayPaymentId).trim()
      : body.razorpay_payment_id
      ? String(body.razorpay_payment_id).trim()
      : null;
    const razorpaySignature = body.razorpaySignature
      ? String(body.razorpaySignature).trim()
      : body.razorpay_signature
      ? String(body.razorpay_signature).trim()
      : null;

    // Look up session by razorpay_order_id or checkoutSessionId
    let session: any = null;
    if (razorpayOrderId) {
      const { data } = await admin
        .from('checkout_sessions')
        .select('*')
        .eq('razorpay_order_id', razorpayOrderId)
        .maybeSingle();
      session = data;
    }
    if (!session && checkoutSessionId) {
      const { data } = await admin
        .from('checkout_sessions')
        .select('*')
        .eq('id', checkoutSessionId)
        .maybeSingle();
      session = data;
    }

    // Resolve optional signed-in user once from Authorization Bearer JWT
    let jwtUser: any = null;
    try {
      const authHeader = req.headers.get('Authorization') || '';
      const bearerJwt = authHeader.replace(/^Bearer\s+/i, '').trim();
      if (bearerJwt && bearerJwt.split('.').length === 3) {
        const { data } = await admin.auth.getUser(bearerJwt);
        if (data?.user?.id) {
          jwtUser = data.user;
        }
      }
    } catch {
      jwtUser = null;
    }

    // Handle cancellation or payment failure telemetry without exposing order PII
    if (action === 'mark_cancelled' || action === 'mark_failed') {
      if (!session) {
        return jsonResponse({ success: true, status: action }, 200, req);
      }

      // Verify ownership: signed-in sessions require matching JWT; guest sessions require both IDs to match
      if (session.user_id) {
        if (!jwtUser || jwtUser.id !== session.user_id) {
          return jsonResponse({ error: 'Unauthorized session update.' }, 403, req);
        }
      } else if (!checkoutSessionId || !razorpayOrderId || session.id !== checkoutSessionId || session.razorpay_order_id !== razorpayOrderId) {
        return jsonResponse({ error: 'Invalid session reference.' }, 403, req);
      }

      // If webhook already finalized this payment, acknowledge without leaking full customer PII
      if (session.status === 'paid' && session.order_id) {
        return jsonResponse(
          {
            success: true,
            alreadyPaid: true,
            orderId: session.order_id,
            total: session.total_inr,
          },
          200,
          req
        );
      }

      const nextStatus = action === 'mark_cancelled' ? 'cancelled' : 'failed';
      await admin
        .from('checkout_sessions')
        .update({
          status: nextStatus,
          razorpay_payment_id: razorpayPaymentId || session.razorpay_payment_id,
          error_code: body.errorCode ? String(body.errorCode).slice(0, 64) : null,
          error_description: body.errorDescription
            ? String(body.errorDescription).slice(0, 500)
            : action === 'mark_cancelled'
            ? 'Customer closed payment window before completing payment.'
            : 'Payment failed in Razorpay checkout.',
          updated_at: new Date().toISOString(),
        })
        .eq('id', session.id);

      return jsonResponse(
        {
          success: true,
          status: nextStatus,
          checkoutSessionId: session.id,
        },
        200,
        req
      );
    }

    // Verification flow
    const { keyId, keySecret } = getRazorpayConfig();
    if (!keyId || !keySecret) {
      return jsonResponse(
        {
          error: 'Payment verification is temporarily unavailable.',
          code: 'RAZORPAY_NOT_CONFIGURED',
        },
        503,
        req
      );
    }

    if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      return jsonResponse(
        { error: 'Missing razorpay_order_id, razorpay_payment_id, or razorpay_signature.' },
        400,
        req
      );
    }

    if (!session) {
      return jsonResponse({ error: 'Checkout session not found for this Razorpay order.' }, 404, req);
    }

    if (checkoutSessionId && session.id !== checkoutSessionId) {
      return jsonResponse({ error: 'Checkout session mismatch.' }, 400, req);
    }

    const signatureValid = await verifyRazorpayPaymentSignature({
      orderId: razorpayOrderId,
      paymentId: razorpayPaymentId,
      signature: razorpaySignature,
      keySecret,
    });

    if (!signatureValid) {
      return jsonResponse({ error: 'Razorpay payment signature verification failed.' }, 400, req);
    }

    // Fast idempotent return if already fulfilled (e.g. webhook landed first)
    if (session.status === 'paid' && session.order_id) {
      const existingOrder = await fetchFullOrderWithRelations(admin, session.order_id);
      return jsonResponse(
        {
          success: true,
          alreadyPaid: true,
          orderId: session.order_id,
          orderNumber: existingOrder?.order_number,
          total: existingOrder?.total_inr ?? session.total_inr,
          order: existingOrder,
        },
        200,
        req
      );
    }

    // Fetch authoritative payment state directly from Razorpay REST API
    let rzpPayment = await fetchRazorpayPayment({
      keyId,
      keySecret,
      paymentId: razorpayPaymentId,
    });

    if (rzpPayment.order_id && rzpPayment.order_id !== razorpayOrderId) {
      return jsonResponse({ error: 'Razorpay payment does not match this order.' }, 400, req);
    }

    if (Number(rzpPayment.amount) !== Number(session.expected_amount_paise)) {
      return jsonResponse(
        {
          error: `Payment amount mismatch (expected ₹${session.total_inr}, got ₹${Number(rzpPayment.amount || 0) / 100}).`,
        },
        400,
        req
      );
    }

    if (
      rzpPayment.currency &&
      String(rzpPayment.currency).toUpperCase() !== String(session.currency || 'INR').toUpperCase()
    ) {
      return jsonResponse({ error: 'Payment currency mismatch.' }, 400, req);
    }

    if (rzpPayment.status === 'authorized') {
      rzpPayment = await captureRazorpayPayment({
        keyId,
        keySecret,
        paymentId: razorpayPaymentId,
        amountInPaise: Number(session.expected_amount_paise),
        currency: session.currency || 'INR',
      });
    }

    if (rzpPayment.status !== 'captured') {
      await admin
        .from('checkout_sessions')
        .update({
          status: 'failed',
          razorpay_payment_id: razorpayPaymentId,
          error_code: rzpPayment.error_code || 'PAYMENT_NOT_CAPTURED',
          error_description:
            rzpPayment.error_description ||
            `Payment status is "${rzpPayment.status}" instead of captured.`,
          updated_at: new Date().toISOString(),
        })
        .eq('id', session.id);

      return jsonResponse(
        {
          error:
            rzpPayment.error_description ||
            `Payment has not been captured (current status: ${rzpPayment.status}).`,
        },
        400,
        req
      );
    }

    // Only backfill user_id if the authenticated caller's confirmed email matches the session email
    if (
      !session.user_id &&
      jwtUser?.id &&
      jwtUser?.email_confirmed_at &&
      String(jwtUser.email || '').trim().toLowerCase() ===
        String(session.customer_email || '').trim().toLowerCase()
    ) {
      session = { ...session, user_id: jwtUser.id };
      await admin
        .from('checkout_sessions')
        .update({ user_id: jwtUser.id, updated_at: new Date().toISOString() })
        .eq('id', session.id);
    }

    const result = await finalizePaidOrderFromSession({
      admin,
      session,
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature,
      rzpPayment,
      sourceEvent: 'client.verify',
      rawEventPayload: {
        verified_by: 'verify-razorpay-payment',
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: razorpayPaymentId,
        payment: rzpPayment,
      },
    });

    return jsonResponse(
      {
        success: true,
        orderId: result.orderId,
        orderNumber: result.orderNumber,
        total: Number(result.order?.total_inr ?? session.total_inr),
        order: result.order,
      },
      200,
      req
    );
  } catch (err: any) {
    console.error('[verify-razorpay-payment] Error:', err);
    return jsonResponse({ error: 'Payment verification failed. Please contact support.' }, 500, req);
  }
});
