-- ==============================================================================
-- DORASANI: Comprehensive Security Hardening, Scoped RBAC, Atomic Checkout,
--           Performance Indexes & Supabase Realtime Publication
-- Version: 20261214000001
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Lock down has_role() & upgrade email-verified admin promotion + atomic role RPC
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'has_role'
      AND pg_get_function_identity_arguments(p.oid) = 'required_role user_role_type'
  ) THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.has_role(public.user_role_type) FROM PUBLIC';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.has_role(public.user_role_type) TO authenticated, service_role';
  ELSIF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'has_role'
      AND pg_get_function_identity_arguments(p.oid) LIKE '%text%'
  ) THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.has_role(TEXT) FROM PUBLIC';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.has_role(TEXT) TO authenticated, service_role';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.has_any_role(p_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = auth.uid()
      AND role::TEXT = ANY(p_roles)
  );
$$;

REVOKE ALL ON FUNCTION public.has_any_role(TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_any_role(TEXT[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_normalized_email TEXT;
  v_admin_role user_role_type;
BEGIN
  v_normalized_email := LOWER(TRIM(COALESCE(NEW.email, '')));

  INSERT INTO public.profiles (id, full_name, email, phone, avatar_url)
  VALUES (
    NEW.id,
    COALESCE(
      NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''),
      NULLIF(split_part(v_normalized_email, '@', 1), ''),
      'DORASANI Member'
    ),
    v_normalized_email,
    COALESCE(NULLIF(NEW.phone, ''), NULLIF(NEW.raw_user_meta_data->>'phone', '')),
    NEW.raw_user_meta_data->>'avatar_url'
  )
  ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        full_name = COALESCE(NULLIF(public.profiles.full_name, ''), EXCLUDED.full_name),
        phone = COALESCE(public.profiles.phone, EXCLUDED.phone),
        updated_at = TIMEZONE('utc', NOW());

  -- Promote allowlisted emails ONLY when email address is confirmed
  IF NEW.email_confirmed_at IS NOT NULL AND v_normalized_email <> '' THEN
    SELECT ae.role INTO v_admin_role
    FROM public.admin_emails ae
    WHERE ae.email = v_normalized_email
      AND ae.is_active = true
    LIMIT 1;
  END IF;

  IF v_admin_role IS NOT NULL THEN
    INSERT INTO public.user_roles (user_id, role)
    VALUES (NEW.id, v_admin_role)
    ON CONFLICT (user_id, role) DO NOTHING;
  ELSE
    INSERT INTO public.user_roles (user_id, role)
    VALUES (NEW.id, 'customer')
    ON CONFLICT (user_id, role) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_auth_user_email_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_normalized_email TEXT;
  v_admin_role user_role_type;
BEGIN
  v_normalized_email := LOWER(TRIM(COALESCE(NEW.email, '')));

  UPDATE public.profiles
  SET email = v_normalized_email,
      updated_at = TIMEZONE('utc', NOW())
  WHERE id = NEW.id;

  IF NEW.email_confirmed_at IS NOT NULL AND v_normalized_email <> '' THEN
    SELECT ae.role INTO v_admin_role
    FROM public.admin_emails ae
    WHERE ae.email = v_normalized_email
      AND ae.is_active = true
    LIMIT 1;

    IF v_admin_role IS NOT NULL THEN
      INSERT INTO public.user_roles (user_id, role)
      VALUES (NEW.id, v_admin_role)
      ON CONFLICT (user_id, role) DO NOTHING;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_email_updated ON auth.users;
CREATE TRIGGER on_auth_user_email_updated
  AFTER UPDATE OF email, email_confirmed_at ON auth.users
  FOR EACH ROW
  WHEN (OLD.email IS DISTINCT FROM NEW.email OR OLD.email_confirmed_at IS DISTINCT FROM NEW.email_confirmed_at)
  EXECUTE FUNCTION public.handle_auth_user_email_update();

CREATE OR REPLACE FUNCTION public.get_my_role_info()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_auth_email TEXT;
  v_email_confirmed BOOLEAN := false;
  v_full_name TEXT;
  v_phone TEXT;
  v_configured_admin_role public.user_role_type;
  v_effective_role public.user_role_type;
  v_is_staff BOOLEAN := false;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object(
      'authenticated', false,
      'role', 'customer',
      'is_admin', false
    );
  END IF;

  SELECT
    LOWER(TRIM(u.email)),
    (u.email_confirmed_at IS NOT NULL),
    COALESCE(NULLIF(TRIM(u.raw_user_meta_data->>'full_name'), ''), split_part(u.email, '@', 1)),
    NULLIF(TRIM(u.raw_user_meta_data->>'phone'), '')
  INTO v_auth_email, v_email_confirmed, v_full_name, v_phone
  FROM auth.users u
  WHERE u.id = v_uid;

  IF v_auth_email IS NULL THEN
    RETURN jsonb_build_object(
      'authenticated', false,
      'role', 'customer',
      'is_admin', false
    );
  END IF;

  INSERT INTO public.profiles (id, full_name, email, phone)
  VALUES (v_uid, v_full_name, v_auth_email, v_phone)
  ON CONFLICT (id) DO NOTHING;

  IF v_email_confirmed THEN
    SELECT ae.role INTO v_configured_admin_role
    FROM public.admin_emails ae
    WHERE ae.email = v_auth_email
      AND ae.is_active = true
    LIMIT 1;

    IF v_configured_admin_role IS NOT NULL THEN
      INSERT INTO public.user_roles (user_id, role)
      VALUES (v_uid, v_configured_admin_role)
      ON CONFLICT (user_id, role) DO NOTHING;
    END IF;
  END IF;

  SELECT ur.role INTO v_effective_role
  FROM public.user_roles ur
  WHERE ur.user_id = v_uid
  ORDER BY CASE ur.role
    WHEN 'super_admin' THEN 1
    WHEN 'admin' THEN 2
    WHEN 'catalog_manager' THEN 3
    WHEN 'inventory_manager' THEN 4
    WHEN 'order_manager' THEN 5
    WHEN 'support_agent' THEN 6
    ELSE 7
  END
  LIMIT 1;

  IF v_effective_role IS NULL THEN
    INSERT INTO public.user_roles (user_id, role)
    VALUES (v_uid, 'customer')
    ON CONFLICT (user_id, role) DO NOTHING;
    v_effective_role := 'customer';
  END IF;

  v_is_staff := v_effective_role IN (
    'super_admin',
    'admin',
    'catalog_manager',
    'inventory_manager',
    'order_manager',
    'support_agent'
  );

  RETURN jsonb_build_object(
    'authenticated', true,
    'user_id', v_uid,
    'email', v_auth_email,
    'role', v_effective_role::TEXT,
    'is_admin', v_is_staff
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_role_info() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_role_info() TO authenticated, anon;

-- Atomic role update RPC for super_admin (syncs user_roles + admin_emails)
CREATE OR REPLACE FUNCTION public.admin_set_user_role(
  p_target_user_id UUID,
  p_new_role TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_target_email TEXT;
  v_clean_role public.user_role_type;
BEGIN
  IF v_caller_id IS NULL OR NOT public.has_any_role(ARRAY['super_admin']) THEN
    RAISE EXCEPTION 'Only Super Admins can change user roles.';
  END IF;

  v_clean_role := LOWER(TRIM(COALESCE(p_new_role, 'customer')))::public.user_role_type;

  SELECT LOWER(TRIM(email)) INTO v_target_email
  FROM auth.users
  WHERE id = p_target_user_id;

  IF v_target_email IS NULL THEN
    SELECT LOWER(TRIM(email)) INTO v_target_email
    FROM public.profiles
    WHERE id = p_target_user_id;
  END IF;

  DELETE FROM public.user_roles WHERE user_id = p_target_user_id;
  INSERT INTO public.user_roles (user_id, role)
  VALUES (p_target_user_id, v_clean_role);

  IF v_target_email IS NOT NULL AND v_target_email <> '' THEN
    IF v_clean_role IN ('super_admin', 'admin', 'catalog_manager', 'inventory_manager', 'order_manager', 'support_agent') THEN
      INSERT INTO public.admin_emails (email, role, is_active, notes)
      VALUES (v_target_email, v_clean_role, true, 'Synced via Super Admin role update')
      ON CONFLICT (email) DO UPDATE
        SET role = EXCLUDED.role,
            is_active = true,
            updated_at = TIMEZONE('utc', NOW());
    ELSE
      UPDATE public.admin_emails
      SET is_active = false,
          updated_at = TIMEZONE('utc', NOW())
      WHERE email = v_target_email;
    END IF;
  END IF;

  INSERT INTO public.admin_audit_logs (admin_id, action, entity_type, entity_id, details)
  VALUES (
    v_caller_id,
    'update_user_role',
    'user_roles',
    p_target_user_id,
    jsonb_build_object('role', v_clean_role::TEXT, 'email', v_target_email)
  );

  RETURN jsonb_build_object('success', true, 'user_id', p_target_user_id, 'role', v_clean_role::TEXT);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_user_role(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_set_user_role(UUID, TEXT) TO authenticated;

-- Atomic inventory adjustment RPC using FOR UPDATE lock
CREATE OR REPLACE FUNCTION public.admin_adjust_stock(
  p_product_id UUID,
  p_delta INT DEFAULT NULL,
  p_exact_qty INT DEFAULT NULL,
  p_reason TEXT DEFAULT 'manual_adjustment',
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_prev_qty INT;
  v_next_qty INT;
  v_cur_status TEXT;
  v_next_status TEXT;
BEGIN
  IF v_caller_id IS NULL OR NOT public.has_any_role(ARRAY['super_admin', 'admin', 'inventory_manager']) THEN
    RAISE EXCEPTION 'Forbidden: Inventory permissions required.';
  END IF;

  SELECT stock_quantity, status INTO v_prev_qty, v_cur_status
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found.';
  END IF;

  v_prev_qty := COALESCE(v_prev_qty, 0);
  IF p_exact_qty IS NOT NULL THEN
    v_next_qty := GREATEST(0, p_exact_qty);
  ELSE
    v_next_qty := GREATEST(0, v_prev_qty + COALESCE(p_delta, 0));
  END IF;

  v_next_status := CASE
    WHEN v_next_qty <= 0 AND v_cur_status = 'active' THEN 'out_of_stock'
    WHEN v_next_qty > 0 AND v_cur_status = 'out_of_stock' THEN 'active'
    ELSE v_cur_status
  END;

  UPDATE public.products
  SET stock_quantity = v_next_qty,
      in_stock = (v_next_qty > 0),
      status = v_next_status,
      updated_at = TIMEZONE('utc', NOW())
  WHERE id = p_product_id;

  INSERT INTO public.inventory_movements (
    product_id, previous_quantity, quantity_changed, new_quantity, reason, notes, created_by
  ) VALUES (
    p_product_id,
    v_prev_qty,
    v_next_qty - v_prev_qty,
    v_next_qty,
    COALESCE(NULLIF(TRIM(p_reason), ''), 'manual_adjustment'),
    NULLIF(TRIM(COALESCE(p_notes, '')), ''),
    v_caller_id
  );

  RETURN jsonb_build_object(
    'success', true,
    'previous_quantity', v_prev_qty,
    'new_quantity', v_next_qty,
    'status', v_next_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_adjust_stock(UUID, INT, INT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_adjust_stock(UUID, INT, INT, TEXT, TEXT) TO authenticated;

-- ------------------------------------------------------------------------------
-- 2. Harden process_checkout_atomic & REVOKE EXECUTE from anon/authenticated
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.process_checkout_atomic(
  p_user_id UUID,
  p_customer_name TEXT,
  p_customer_email TEXT,
  p_customer_phone TEXT,
  p_billing_address JSONB,
  p_shipping_address JSONB,
  p_cart_items JSONB, -- Array of { product_id, variant_id, quantity, size }
  p_coupon_code TEXT,
  p_payment_method TEXT,
  p_delivery_option TEXT,
  p_idempotency_key TEXT,
  p_customer_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order_id UUID;
  v_order_number TEXT;
  v_existing_total INT;
  v_cod_enabled BOOLEAN := false;
  v_subtotal INT := 0;
  v_discount INT := 0;
  v_shipping_fee INT := 0;
  v_free_shipping_threshold INT := 1999;
  v_standard_shipping_fee INT := 99;
  v_express_shipping_fee INT := 199;
  v_tax_amount INT := 0;
  v_total INT := 0;
  v_item RECORD;
  v_prod public.products%ROWTYPE;
  v_var public.product_variants%ROWTYPE;
  v_unit_price INT;
  v_size_price INT;
  v_size_stock INT;
  v_item_total INT;
  v_coupon public.coupons%ROWTYPE;
  v_coupon_id UUID := NULL;
  v_coupon_code TEXT := NULL;
  v_clean_coupon TEXT;
  v_customer_redemptions INT := 0;
  v_primary_image_url TEXT;
  v_clean_size TEXT;
  v_size_entry JSONB;
  v_variant_note TEXT;
BEGIN
  IF NULLIF(TRIM(p_idempotency_key), '') IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext(TRIM(p_idempotency_key))::bigint);

    SELECT id, order_number, total_inr INTO v_order_id, v_order_number, v_existing_total
    FROM public.orders
    WHERE idempotency_key = TRIM(p_idempotency_key);

    IF v_order_id IS NOT NULL THEN
      RETURN jsonb_build_object(
        'success', true,
        'order_id', v_order_id,
        'order_number', v_order_number,
        'total_inr', v_existing_total,
        'is_duplicate', true
      );
    END IF;
  END IF;

  IF LOWER(TRIM(COALESCE(p_payment_method, ''))) IN ('cod', 'cash_on_delivery', 'pay_on_delivery') THEN
    SELECT COALESCE(LOWER(TRIM(BOTH '"' FROM value::TEXT)) = 'true', false)
    INTO v_cod_enabled
    FROM public.site_settings
    WHERE key = 'cod_enabled'
    LIMIT 1;

    IF NOT COALESCE(v_cod_enabled, false) THEN
      RAISE EXCEPTION 'Cash on Delivery (COD) is not available at present. Please complete your order online via Razorpay.';
    END IF;
  END IF;

  IF p_cart_items IS NULL OR jsonb_typeof(p_cart_items) != 'array' OR jsonb_array_length(p_cart_items) = 0 THEN
    RAISE EXCEPTION 'Cart cannot be empty.';
  END IF;

  SELECT CASE
    WHEN TRIM(BOTH '"' FROM value::TEXT) ~ '^\d+(\.\d+)?$'
    THEN TRIM(BOTH '"' FROM value::TEXT)::NUMERIC::INT
    ELSE NULL
  END INTO v_free_shipping_threshold
  FROM public.site_settings
  WHERE key = 'free_shipping_threshold'
  LIMIT 1;
  v_free_shipping_threshold := COALESCE(v_free_shipping_threshold, 0);

  SELECT CASE
    WHEN TRIM(BOTH '"' FROM value::TEXT) ~ '^\d+(\.\d+)?$'
    THEN TRIM(BOTH '"' FROM value::TEXT)::NUMERIC::INT
    ELSE NULL
  END INTO v_standard_shipping_fee
  FROM public.site_settings
  WHERE key = 'standard_shipping_fee'
  LIMIT 1;
  v_standard_shipping_fee := COALESCE(v_standard_shipping_fee, 0);

  SELECT CASE
    WHEN TRIM(BOTH '"' FROM value::TEXT) ~ '^\d+(\.\d+)?$'
    THEN TRIM(BOTH '"' FROM value::TEXT)::NUMERIC::INT
    ELSE NULL
  END INTO v_express_shipping_fee
  FROM public.site_settings
  WHERE key = 'express_shipping_fee'
  LIMIT 1;
  v_express_shipping_fee := COALESCE(v_express_shipping_fee, 0);

  v_order_number := 'DOR-' || TO_CHAR(NOW(), 'YYYYMMDD') || '-' || LPAD(FLOOR(RANDOM() * 100000)::TEXT, 5, '0');

  -- Lock & validate aggregated quantities per product to prevent duplicate-line overselling
  FOR v_item IN
    SELECT
      product_id,
      SUM(GREATEST(1, COALESCE(quantity, 1)))::INT AS total_qty
    FROM jsonb_to_recordset(p_cart_items) AS x(product_id UUID, variant_id UUID, quantity INT, size TEXT)
    GROUP BY product_id
  LOOP
    SELECT * INTO v_prod FROM public.products WHERE id = v_item.product_id FOR UPDATE;
    IF NOT FOUND OR v_prod.status != 'active' OR NOT COALESCE(v_prod.in_stock, true) OR COALESCE(v_prod.stock_quantity, 0) < v_item.total_qty THEN
      RAISE EXCEPTION 'Insufficient stock or unavailable product: %.', COALESCE(v_prod.title, v_item.product_id::TEXT);
    END IF;
  END LOOP;

  -- Lock & validate aggregated quantities per variant
  FOR v_item IN
    SELECT
      product_id,
      variant_id,
      SUM(GREATEST(1, COALESCE(quantity, 1)))::INT AS total_qty
    FROM jsonb_to_recordset(p_cart_items) AS x(product_id UUID, variant_id UUID, quantity INT, size TEXT)
    WHERE variant_id IS NOT NULL
    GROUP BY product_id, variant_id
  LOOP
    SELECT * INTO v_var
    FROM public.product_variants
    WHERE id = v_item.variant_id AND product_id = v_item.product_id
    FOR UPDATE;

    IF NOT FOUND OR COALESCE(v_var.is_active, true) = false OR COALESCE(v_var.stock_quantity, 0) < v_item.total_qty THEN
      RAISE EXCEPTION 'Insufficient stock or inactive variant for selected item.';
    END IF;
  END LOOP;

  -- Compute authoritative line-item prices (including Kids Wear sizeVariants + variant price_adjustment_inr)
  FOR v_item IN
    SELECT
      product_id,
      variant_id,
      GREATEST(1, COALESCE(quantity, 1)) AS quantity,
      NULLIF(TRIM(COALESCE(size, '')), '') AS size_label
    FROM jsonb_to_recordset(p_cart_items) AS x(product_id UUID, variant_id UUID, quantity INT, size TEXT)
  LOOP
    SELECT * INTO v_prod FROM public.products WHERE id = v_item.product_id;
    v_unit_price := v_prod.price_inr;

    IF v_item.size_label IS NOT NULL AND LOWER(v_item.size_label) <> 'free size' AND jsonb_typeof(v_prod.specifications->'sizeVariants') = 'array' THEN
      v_size_entry := NULL;
      SELECT elem INTO v_size_entry
      FROM jsonb_array_elements(v_prod.specifications->'sizeVariants') AS elem
      WHERE LOWER(TRIM(COALESCE(elem->>'size', elem->>'name', ''))) = LOWER(v_item.size_label)
      LIMIT 1;

      IF v_size_entry IS NOT NULL THEN
        v_size_price := NULLIF(TRIM(COALESCE(v_size_entry->>'price', '')), '')::NUMERIC::INT;
        IF v_size_price IS NOT NULL AND v_size_price > 0 THEN
          v_unit_price := v_size_price;
        END IF;
        IF NULLIF(TRIM(COALESCE(v_size_entry->>'stock', '')), '') IS NOT NULL THEN
          v_size_stock := (v_size_entry->>'stock')::NUMERIC::INT;
          IF v_size_stock < v_item.quantity THEN
            RAISE EXCEPTION 'Insufficient stock for % (size %).', v_prod.title, v_item.size_label;
          END IF;
        END IF;
      END IF;
    END IF;

    IF v_item.variant_id IS NOT NULL THEN
      SELECT * INTO v_var FROM public.product_variants WHERE id = v_item.variant_id;
      v_unit_price := GREATEST(0, v_unit_price + COALESCE(v_var.price_adjustment_inr, 0));
    END IF;

    v_item_total := v_unit_price * v_item.quantity;
    v_subtotal := v_subtotal + v_item_total;
  END LOOP;

  -- Validate and lock coupon if supplied
  v_clean_coupon := UPPER(TRIM(COALESCE(p_coupon_code, '')));
  IF v_clean_coupon <> '' THEN
    SELECT * INTO v_coupon
    FROM public.coupons
    WHERE code = v_clean_coupon
      AND is_active = true
      AND (start_date IS NULL OR start_date <= NOW())
      AND (end_date IS NULL OR end_date > NOW())
      AND (usage_limit IS NULL OR COALESCE(used_count, 0) < usage_limit)
    FOR UPDATE;

    IF FOUND AND v_subtotal >= COALESCE(v_coupon.min_order_amount_inr, 0) THEN
      IF v_coupon.per_customer_limit IS NOT NULL AND v_coupon.per_customer_limit > 0 THEN
        IF p_user_id IS NOT NULL THEN
          SELECT COUNT(*)::INT INTO v_customer_redemptions
          FROM public.coupon_redemptions
          WHERE coupon_id = v_coupon.id AND user_id = p_user_id;
        ELSE
          SELECT COUNT(*)::INT INTO v_customer_redemptions
          FROM public.coupon_redemptions cr
          JOIN public.orders o ON o.id = cr.order_id
          WHERE cr.coupon_id = v_coupon.id
            AND LOWER(TRIM(o.customer_email)) = LOWER(TRIM(p_customer_email));
        END IF;
        IF v_customer_redemptions >= v_coupon.per_customer_limit THEN
          RAISE EXCEPTION 'Coupon % per-customer usage limit reached.', v_clean_coupon;
        END IF;
      END IF;

      IF LOWER(COALESCE(v_coupon.discount_type, 'percentage')) IN ('percentage', 'percent') THEN
        v_discount := ROUND((v_subtotal::NUMERIC * v_coupon.discount_value) / 100)::INT;
        IF v_coupon.max_discount_inr IS NOT NULL AND v_discount > v_coupon.max_discount_inr THEN
          v_discount := v_coupon.max_discount_inr;
        END IF;
      ELSE
        v_discount := v_coupon.discount_value;
      END IF;

      v_discount := LEAST(v_subtotal, GREATEST(0, v_discount));
      v_coupon_id := v_coupon.id;
      v_coupon_code := v_coupon.code;

      UPDATE public.coupons
      SET used_count = COALESCE(used_count, 0) + 1
      WHERE id = v_coupon_id;
    END IF;
  END IF;

  IF COALESCE(NULLIF(TRIM(p_delivery_option), ''), 'standard') = 'express' THEN
    v_shipping_fee := v_express_shipping_fee;
  ELSE
    IF v_subtotal = 0 OR v_subtotal >= v_free_shipping_threshold THEN
      v_shipping_fee := 0;
    ELSE
      v_shipping_fee := v_standard_shipping_fee;
    END IF;
  END IF;

  v_total := GREATEST(0, (v_subtotal - v_discount) + v_shipping_fee);

  INSERT INTO public.orders (
    order_number, user_id, customer_email, customer_phone, customer_name,
    billing_address, shipping_address, delivery_option, subtotal_inr,
    discount_inr, coupon_code, shipping_fee_inr, tax_amount_inr, total_inr,
    payment_method, payment_status, order_status, customer_notes, idempotency_key
  ) VALUES (
    v_order_number,
    p_user_id,
    TRIM(p_customer_email),
    TRIM(p_customer_phone),
    TRIM(p_customer_name),
    p_billing_address,
    p_shipping_address,
    COALESCE(NULLIF(TRIM(p_delivery_option), ''), 'standard'),
    v_subtotal,
    v_discount,
    v_coupon_code,
    v_shipping_fee,
    v_tax_amount,
    v_total,
    COALESCE(NULLIF(TRIM(p_payment_method), ''), 'razorpay'),
    'pending'::payment_status_type,
    'confirmed'::order_status_type,
    NULLIF(TRIM(COALESCE(p_customer_notes, '')), ''),
    NULLIF(TRIM(COALESCE(p_idempotency_key, '')), '')
  ) RETURNING id INTO v_order_id;

  IF v_coupon_id IS NOT NULL AND v_discount > 0 THEN
    INSERT INTO public.coupon_redemptions (coupon_id, user_id, order_id, discount_applied_inr)
    VALUES (v_coupon_id, p_user_id, v_order_id, v_discount);
  END IF;

  FOR v_item IN
    SELECT
      product_id,
      variant_id,
      GREATEST(1, COALESCE(quantity, 1)) AS quantity,
      NULLIF(TRIM(COALESCE(size, '')), '') AS size_label
    FROM jsonb_to_recordset(p_cart_items) AS x(product_id UUID, variant_id UUID, quantity INT, size TEXT)
  LOOP
    SELECT * INTO v_prod FROM public.products WHERE id = v_item.product_id;
    v_unit_price := v_prod.price_inr;

    IF v_item.size_label IS NOT NULL AND LOWER(v_item.size_label) <> 'free size' AND jsonb_typeof(v_prod.specifications->'sizeVariants') = 'array' THEN
      SELECT elem INTO v_size_entry
      FROM jsonb_array_elements(v_prod.specifications->'sizeVariants') AS elem
      WHERE LOWER(TRIM(COALESCE(elem->>'size', elem->>'name', ''))) = LOWER(v_item.size_label)
      LIMIT 1;
      IF v_size_entry IS NOT NULL THEN
        v_size_price := NULLIF(TRIM(COALESCE(v_size_entry->>'price', '')), '')::NUMERIC::INT;
        IF v_size_price IS NOT NULL AND v_size_price > 0 THEN
          v_unit_price := v_size_price;
        END IF;
      END IF;
    END IF;

    SELECT pm.url INTO v_primary_image_url
    FROM public.product_media pm
    WHERE pm.product_id = v_item.product_id
      AND (v_item.variant_id IS NULL OR pm.variant_id = v_item.variant_id OR pm.variant_id IS NULL)
    ORDER BY (CASE WHEN pm.variant_id = v_item.variant_id THEN 0 ELSE 1 END), pm.is_primary DESC NULLS LAST, pm.display_order ASC NULLS LAST
    LIMIT 1;

    v_variant_note := NULL;
    IF v_item.variant_id IS NOT NULL THEN
      SELECT * INTO v_var FROM public.product_variants WHERE id = v_item.variant_id;
      v_unit_price := GREATEST(0, v_unit_price + COALESCE(v_var.price_adjustment_inr, 0));
      v_variant_note := COALESCE(v_var.color_name, v_var.variant_name);

      UPDATE public.product_variants
      SET stock_quantity = GREATEST(0, COALESCE(stock_quantity, 0) - v_item.quantity)
      WHERE id = v_item.variant_id;

      INSERT INTO public.inventory_movements (
        product_id, variant_id, previous_quantity, quantity_changed, new_quantity, reason, reference_id
      ) VALUES (
        v_item.product_id,
        v_item.variant_id,
        COALESCE(v_var.stock_quantity, 0),
        -v_item.quantity,
        GREATEST(0, COALESCE(v_var.stock_quantity, 0) - v_item.quantity),
        'sale',
        v_order_id::TEXT
      );
    END IF;

    IF v_item.size_label IS NOT NULL AND LOWER(v_item.size_label) <> 'free size' THEN
      v_variant_note := COALESCE(v_variant_note || ' • ' || v_item.size_label, v_item.size_label);
    END IF;

    UPDATE public.products
    SET stock_quantity = GREATEST(0, COALESCE(stock_quantity, 0) - v_item.quantity),
        sold_count = COALESCE(sold_count, 0) + v_item.quantity,
        in_stock = (COALESCE(stock_quantity, 0) - v_item.quantity > 0),
        status = CASE
          WHEN COALESCE(stock_quantity, 0) - v_item.quantity <= 0 AND status = 'active'
          THEN 'out_of_stock'
          ELSE status
        END,
        updated_at = NOW()
    WHERE id = v_item.product_id;

    INSERT INTO public.inventory_movements (
      product_id, variant_id, previous_quantity, quantity_changed, new_quantity, reason, reference_id
    ) VALUES (
      v_item.product_id,
      v_item.variant_id,
      COALESCE(v_prod.stock_quantity, 0),
      -v_item.quantity,
      GREATEST(0, COALESCE(v_prod.stock_quantity, 0) - v_item.quantity),
      'sale',
      v_order_id::TEXT
    );

    INSERT INTO public.order_items (
      order_id, product_id, variant_id, product_title, variant_name, product_sku,
      unit_price_inr, quantity, total_price_inr, image_url
    ) VALUES (
      v_order_id,
      v_item.product_id,
      v_item.variant_id,
      v_prod.title,
      v_variant_note,
      COALESCE(v_var.sku, v_prod.sku),
      v_unit_price,
      v_item.quantity,
      v_unit_price * v_item.quantity,
      v_primary_image_url
    );
  END LOOP;

  INSERT INTO public.order_status_history (order_id, new_status, note)
  VALUES (v_order_id, 'confirmed', 'Order created successfully via checkout');

  RETURN jsonb_build_object(
    'success', true,
    'order_id', v_order_id,
    'order_number', v_order_number,
    'subtotal_inr', v_subtotal,
    'discount_inr', v_discount,
    'shipping_fee_inr', v_shipping_fee,
    'total_inr', v_total
  );
END;
$$;

-- CRITICAL SECURITY FIX: Never allow anon or authenticated direct RPC calls to bypass Edge Function checkout validation
REVOKE ALL ON FUNCTION public.process_checkout_atomic(uuid,text,text,text,jsonb,jsonb,jsonb,text,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_checkout_atomic(uuid,text,text,text,jsonb,jsonb,jsonb,text,text,text,text,text) TO service_role;

-- ------------------------------------------------------------------------------
-- 3. Fix Cart/Wishlist guest_token RLS loophole & Scope RBAC Policies
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Users manage own carts" ON public.carts;
CREATE POLICY "Users manage own carts"
  ON public.carts FOR ALL
  TO authenticated
  USING (auth.uid() = user_id OR public.has_any_role(ARRAY['super_admin', 'admin']))
  WITH CHECK (auth.uid() = user_id OR public.has_any_role(ARRAY['super_admin', 'admin']));

DROP POLICY IF EXISTS "Users manage own cart items" ON public.cart_items;
CREATE POLICY "Users manage own cart items"
  ON public.cart_items FOR ALL
  TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.carts c WHERE c.id = cart_id AND c.user_id = auth.uid())
    OR public.has_any_role(ARRAY['super_admin', 'admin'])
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.carts c WHERE c.id = cart_id AND c.user_id = auth.uid())
    OR public.has_any_role(ARRAY['super_admin', 'admin'])
  );

DROP POLICY IF EXISTS "Users manage own wishlists" ON public.wishlists;
CREATE POLICY "Users manage own wishlists"
  ON public.wishlists FOR ALL
  TO authenticated
  USING (auth.uid() = user_id OR public.has_any_role(ARRAY['super_admin', 'admin']))
  WITH CHECK (auth.uid() = user_id OR public.has_any_role(ARRAY['super_admin', 'admin']));

DROP POLICY IF EXISTS "Users manage own wishlist items" ON public.wishlist_items;
CREATE POLICY "Users manage own wishlist items"
  ON public.wishlist_items FOR ALL
  TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.wishlists w WHERE w.id = wishlist_id AND w.user_id = auth.uid())
    OR public.has_any_role(ARRAY['super_admin', 'admin'])
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.wishlists w WHERE w.id = wishlist_id AND w.user_id = auth.uid())
    OR public.has_any_role(ARRAY['super_admin', 'admin'])
  );

-- Orders, order_items, shipments, refunds, return_requests: scoped to super_admin, admin, order_manager
DROP POLICY IF EXISTS "Users can view their own orders" ON public.orders;
CREATE POLICY "Users can view their own orders"
  ON public.orders FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR public.has_any_role(ARRAY['super_admin', 'admin', 'order_manager']));

DROP POLICY IF EXISTS "Admins manage orders" ON public.orders;
CREATE POLICY "Admins manage orders"
  ON public.orders FOR ALL
  TO authenticated
  USING (public.has_any_role(ARRAY['super_admin', 'admin', 'order_manager']))
  WITH CHECK (public.has_any_role(ARRAY['super_admin', 'admin', 'order_manager']));

DROP POLICY IF EXISTS "Users can view their own order items" ON public.order_items;
CREATE POLICY "Users can view their own order items"
  ON public.order_items FOR SELECT
  TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.user_id = auth.uid())
    OR public.has_any_role(ARRAY['super_admin', 'admin', 'order_manager'])
  );

DROP POLICY IF EXISTS "Admins manage order items" ON public.order_items;
CREATE POLICY "Admins manage order items"
  ON public.order_items FOR ALL
  TO authenticated
  USING (public.has_any_role(ARRAY['super_admin', 'admin', 'order_manager']))
  WITH CHECK (public.has_any_role(ARRAY['super_admin', 'admin', 'order_manager']));

DROP POLICY IF EXISTS "Users can view their own order status history" ON public.order_status_history;
DROP POLICY IF EXISTS "Admins manage order status history" ON public.order_status_history;
DROP POLICY IF EXISTS "Admins view status history" ON public.order_status_history;
CREATE POLICY "Admins view status history"
  ON public.order_status_history FOR SELECT
  TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.user_id = auth.uid())
    OR public.has_any_role(ARRAY['super_admin', 'admin', 'order_manager'])
  );

DROP POLICY IF EXISTS "Order managers write status history" ON public.order_status_history;
CREATE POLICY "Order managers write status history"
  ON public.order_status_history FOR INSERT
  TO authenticated
  WITH CHECK (public.has_any_role(ARRAY['super_admin', 'admin', 'order_manager']));

DROP POLICY IF EXISTS "Admins manage shipments" ON public.shipments;
CREATE POLICY "Admins manage shipments"
  ON public.shipments FOR ALL
  TO authenticated
  USING (
    public.has_any_role(ARRAY['super_admin', 'admin', 'order_manager'])
  )
  WITH CHECK (public.has_any_role(ARRAY['super_admin', 'admin', 'order_manager']));

DROP POLICY IF EXISTS "Users view own shipments" ON public.shipments;
CREATE POLICY "Users view own shipments"
  ON public.shipments FOR SELECT
  TO authenticated
  USING (EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.user_id = auth.uid()));

DROP POLICY IF EXISTS "Admins manage refunds" ON public.refunds;
CREATE POLICY "Admins manage refunds"
  ON public.refunds FOR ALL
  TO authenticated
  USING (public.has_any_role(ARRAY['super_admin', 'admin', 'order_manager']))
  WITH CHECK (public.has_any_role(ARRAY['super_admin', 'admin', 'order_manager']));

DROP POLICY IF EXISTS "Users can view their own refunds" ON public.refunds;
DROP POLICY IF EXISTS "Users view own refunds" ON public.refunds;
CREATE POLICY "Users view own refunds"
  ON public.refunds FOR SELECT
  TO authenticated
  USING (EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.user_id = auth.uid()));

DROP POLICY IF EXISTS "Admins manage returns and refunds" ON public.return_requests;
CREATE POLICY "Admins manage returns and refunds"
  ON public.return_requests FOR ALL
  TO authenticated
  USING (public.has_any_role(ARRAY['super_admin', 'admin', 'order_manager']))
  WITH CHECK (public.has_any_role(ARRAY['super_admin', 'admin', 'order_manager']));

DROP POLICY IF EXISTS "Users view and request own returns" ON public.return_requests;
CREATE POLICY "Users view and request own returns"
  ON public.return_requests FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users insert own return requests" ON public.return_requests;
CREATE POLICY "Users insert own return requests"
  ON public.return_requests FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id AND COALESCE(status, 'requested') = 'requested');

-- Coupons & site_settings: strictly super_admin & admin for mutations
DROP POLICY IF EXISTS "Admins manage coupons" ON public.coupons;
CREATE POLICY "Admins manage coupons"
  ON public.coupons FOR ALL
  TO authenticated
  USING (public.has_any_role(ARRAY['super_admin', 'admin']))
  WITH CHECK (public.has_any_role(ARRAY['super_admin', 'admin']));

DROP POLICY IF EXISTS "Admins view site settings" ON public.site_settings;
CREATE POLICY "Admins view site settings"
  ON public.site_settings FOR ALL
  TO authenticated
  USING (public.has_any_role(ARRAY['super_admin', 'admin']))
  WITH CHECK (public.has_any_role(ARRAY['super_admin', 'admin']));

-- Catalog tables: super_admin, admin, catalog_manager (+ inventory_manager read/stock update)
DROP POLICY IF EXISTS "Admins can manage categories" ON public.categories;
CREATE POLICY "Admins can manage categories"
  ON public.categories FOR ALL
  TO authenticated
  USING (public.has_any_role(ARRAY['super_admin', 'admin', 'catalog_manager']))
  WITH CHECK (public.has_any_role(ARRAY['super_admin', 'admin', 'catalog_manager']));

DROP POLICY IF EXISTS "Admins can manage products" ON public.products;
CREATE POLICY "Admins can manage products"
  ON public.products FOR ALL
  TO authenticated
  USING (public.has_any_role(ARRAY['super_admin', 'admin', 'catalog_manager', 'inventory_manager']))
  WITH CHECK (public.has_any_role(ARRAY['super_admin', 'admin', 'catalog_manager', 'inventory_manager']));

DROP POLICY IF EXISTS "Admins can manage product variants" ON public.product_variants;
CREATE POLICY "Admins can manage product variants"
  ON public.product_variants FOR ALL
  TO authenticated
  USING (public.has_any_role(ARRAY['super_admin', 'admin', 'catalog_manager', 'inventory_manager']))
  WITH CHECK (public.has_any_role(ARRAY['super_admin', 'admin', 'catalog_manager', 'inventory_manager']));

DROP POLICY IF EXISTS "Admins can manage product media" ON public.product_media;
CREATE POLICY "Admins can manage product media"
  ON public.product_media FOR ALL
  TO authenticated
  USING (public.has_any_role(ARRAY['super_admin', 'admin', 'catalog_manager']))
  WITH CHECK (public.has_any_role(ARRAY['super_admin', 'admin', 'catalog_manager']));

DROP POLICY IF EXISTS "Admins manage banners" ON public.banners;
CREATE POLICY "Admins manage banners"
  ON public.banners FOR ALL
  TO authenticated
  USING (public.has_any_role(ARRAY['super_admin', 'admin', 'catalog_manager']))
  WITH CHECK (public.has_any_role(ARRAY['super_admin', 'admin', 'catalog_manager']));

DROP POLICY IF EXISTS "Admins manage service benefits" ON public.service_benefits;
CREATE POLICY "Admins manage service benefits"
  ON public.service_benefits FOR ALL
  TO authenticated
  USING (public.has_any_role(ARRAY['super_admin', 'admin', 'catalog_manager']))
  WITH CHECK (public.has_any_role(ARRAY['super_admin', 'admin', 'catalog_manager']));

DROP POLICY IF EXISTS "Admins manage inventory movements" ON public.inventory_movements;
CREATE POLICY "Admins manage inventory movements"
  ON public.inventory_movements FOR ALL
  TO authenticated
  USING (public.has_any_role(ARRAY['super_admin', 'admin', 'inventory_manager']))
  WITH CHECK (public.has_any_role(ARRAY['super_admin', 'admin', 'inventory_manager']));

-- Profiles & Customer addresses: remove catalog/inventory access to personal customer data
DROP POLICY IF EXISTS "Public profiles are visible to self and admins" ON public.profiles;
CREATE POLICY "Public profiles are visible to self and admins"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (auth.uid() = id OR public.has_any_role(ARRAY['super_admin', 'admin', 'order_manager', 'support_agent']));

DROP POLICY IF EXISTS "Users can manage their own addresses" ON public.customer_addresses;
CREATE POLICY "Users can manage their own addresses"
  ON public.customer_addresses FOR ALL
  TO authenticated
  USING (auth.uid() = user_id OR public.has_any_role(ARRAY['super_admin', 'admin', 'order_manager']))
  WITH CHECK (auth.uid() = user_id OR public.has_any_role(ARRAY['super_admin', 'admin', 'order_manager']));

-- Audit logs: append-only (SELECT + INSERT only; prevent tampering/deletion)
DROP POLICY IF EXISTS "Admins view audit logs" ON public.admin_audit_logs;
CREATE POLICY "Admins view audit logs"
  ON public.admin_audit_logs FOR SELECT
  TO authenticated
  USING (public.has_any_role(ARRAY['super_admin', 'admin']));

DROP POLICY IF EXISTS "Staff insert audit logs" ON public.admin_audit_logs;
CREATE POLICY "Staff insert audit logs"
  ON public.admin_audit_logs FOR INSERT
  TO authenticated
  WITH CHECK (
    public.has_any_role(ARRAY['super_admin', 'admin', 'catalog_manager', 'inventory_manager', 'order_manager', 'support_agent'])
  );

-- Product reviews: force pending moderation & prevent user spoofing / fake verified_purchase
ALTER TABLE public.product_reviews ALTER COLUMN status SET DEFAULT 'pending';
DROP POLICY IF EXISTS "Authenticated users submit reviews" ON public.product_reviews;
CREATE POLICY "Authenticated users submit reviews"
  ON public.product_reviews FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND COALESCE(status, 'pending') = 'pending'
    AND COALESCE(verified_purchase, false) = false
  );

-- Contact messages: enforce status = 'new' on anonymous submissions
DROP POLICY IF EXISTS "Anyone can submit contact message" ON public.contact_messages;
CREATE POLICY "Anyone can submit contact message"
  ON public.contact_messages FOR INSERT
  WITH CHECK (COALESCE(status, 'new') = 'new');

-- Support tickets: customer own + support staff
DROP POLICY IF EXISTS "Users view own support tickets" ON public.support_tickets;
CREATE POLICY "Users view own support tickets"
  ON public.support_tickets FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR public.has_any_role(ARRAY['super_admin', 'admin', 'support_agent']));

DROP POLICY IF EXISTS "Users create support tickets" ON public.support_tickets;
CREATE POLICY "Users create support tickets"
  ON public.support_tickets FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Staff manage support tickets" ON public.support_tickets;
CREATE POLICY "Staff manage support tickets"
  ON public.support_tickets FOR ALL
  TO authenticated
  USING (public.has_any_role(ARRAY['super_admin', 'admin', 'support_agent']))
  WITH CHECK (public.has_any_role(ARRAY['super_admin', 'admin', 'support_agent']));

-- Legacy newsletter_subscriptions table (if present): enable RLS safely
DO $$
BEGIN
  IF to_regclass('public.newsletter_subscriptions') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.newsletter_subscriptions ENABLE ROW LEVEL SECURITY';
    EXECUTE 'DROP POLICY IF EXISTS "Admins manage legacy newsletter" ON public.newsletter_subscriptions';
    EXECUTE 'CREATE POLICY "Admins manage legacy newsletter" ON public.newsletter_subscriptions FOR ALL TO authenticated USING (public.has_any_role(ARRAY[''super_admin'', ''admin'', ''support_agent'']))';
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 4. Performance Indexes & Integrity Constraints
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_orders_tracking_id ON public.orders(tracking_id) WHERE tracking_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_customer_email ON public.orders(LOWER(customer_email));
CREATE INDEX IF NOT EXISTS idx_checkout_sessions_order_id ON public.checkout_sessions(order_id) WHERE order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_inventory_movements_product_id ON public.inventory_movements(product_id);
CREATE INDEX IF NOT EXISTS idx_inventory_movements_ref_reason ON public.inventory_movements(reference_id, reason);
CREATE INDEX IF NOT EXISTS idx_order_items_product_id ON public.order_items(product_id);
CREATE INDEX IF NOT EXISTS idx_order_items_variant_id ON public.order_items(variant_id) WHERE variant_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_coupon_id ON public.coupon_redemptions(coupon_id);
CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_user_id ON public.coupon_redemptions(user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_order_id ON public.coupon_redemptions(order_id) WHERE order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_categories_parent_id ON public.categories(parent_id) WHERE parent_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_products_featured_active ON public.products(is_featured) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_products_bestseller_active ON public.products(is_bestseller) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_products_new_active ON public.products(is_new) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_reviews_product_status ON public.product_reviews(product_id, status);
CREATE INDEX IF NOT EXISTS idx_reviews_user_id ON public.product_reviews(user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_customer_addresses_user_id ON public.customer_addresses(user_id);
CREATE INDEX IF NOT EXISTS idx_activity_logs_user_created ON public.customer_activity_logs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created ON public.admin_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_return_requests_order ON public.return_requests(order_id);

DO $$
BEGIN
  BEGIN
    ALTER TABLE public.products ADD CONSTRAINT chk_products_nonneg CHECK (price_inr >= 0 AND mrp_inr >= 0 AND COALESCE(stock_quantity, 0) >= 0) NOT VALID;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER TABLE public.product_variants ADD CONSTRAINT chk_variants_nonneg_stock CHECK (stock_quantity >= 0) NOT VALID;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER TABLE public.orders ADD CONSTRAINT chk_orders_nonneg_totals CHECK (subtotal_inr >= 0 AND total_inr >= 0 AND shipping_fee_inr >= 0 AND discount_inr >= 0) NOT VALID;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;

-- Add selected_size column on cart_items so Kids Wear sizes sync independently in DB
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'cart_items' AND column_name = 'selected_size'
  ) THEN
    ALTER TABLE public.cart_items ADD COLUMN selected_size TEXT DEFAULT 'Free Size';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'cart_items_cart_id_product_id_variant_id_key'
  ) THEN
    ALTER TABLE public.cart_items DROP CONSTRAINT cart_items_cart_id_product_id_variant_id_key;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_cart_items_unique_variant_size
  ON public.cart_items (
    cart_id,
    product_id,
    COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(selected_size, 'Free Size')
  );

-- ------------------------------------------------------------------------------
-- 5. Enable Supabase Realtime on Key Storefront & Admin Tables
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_table TEXT;
  v_tables TEXT[] := ARRAY[
    'products',
    'product_variants',
    'product_media',
    'orders',
    'shipments',
    'refunds',
    'site_settings',
    'coupons',
    'banners',
    'categories',
    'service_benefits',
    'contact_messages',
    'newsletter_subscribers',
    'product_reviews',
    'carts',
    'cart_items',
    'wishlists',
    'wishlist_items',
    'user_roles',
    'admin_emails',
    'inventory_movements'
  ];
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_table IN ARRAY v_tables LOOP
      IF to_regclass('public.' || v_table) IS NOT NULL THEN
        BEGIN
          EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
        EXCEPTION WHEN duplicate_object THEN
          NULL;
        END;
      END IF;
    END LOOP;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
