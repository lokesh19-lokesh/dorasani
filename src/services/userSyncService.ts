import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { PUBLIC_PRODUCT_COLUMNS, mapDatabaseToProduct } from './productService';
import type { CartItem, WishlistItem } from '../types';
import type { Json, TablesInsert, TablesUpdate } from '../types/supabase';

const CART_SIZE_MAP_KEY = 'dorasani_cart_sizes_v1';

function readCartSizeMap(userId: string): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(`${CART_SIZE_MAP_KEY}:${userId}`);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeCartSizeMap(userId: string, map: Record<string, string>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${CART_SIZE_MAP_KEY}:${userId}`, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

const cartSyncChains = new Map<string, Promise<void>>();

async function getOrCreateUserCartId(userId: string): Promise<string | null> {
  if (!isSupabaseConfigured || !isUuid(userId)) return null;

  const { data: existing, error: fetchErr } = await supabase
    .from('carts')
    .select('id')
    .eq('user_id', userId)
    .maybeSingle();

  if (!fetchErr && existing?.id) {
    return existing.id;
  }

  const { data: created, error: insertErr } = await supabase
    .from('carts')
    .insert({ user_id: userId })
    .select('id')
    .single();

  if (!insertErr && created?.id) {
    return created.id;
  }

  // Handle race if concurrent tab inserted simultaneously
  const { data: retry } = await supabase
    .from('carts')
    .select('id')
    .eq('user_id', userId)
    .maybeSingle();

  return retry?.id || null;
}

async function getOrCreateUserWishlistId(userId: string): Promise<string | null> {
  if (!isSupabaseConfigured || !isUuid(userId)) return null;

  const { data: existing, error: fetchErr } = await supabase
    .from('wishlists')
    .select('id')
    .eq('user_id', userId)
    .maybeSingle();

  if (!fetchErr && existing?.id) {
    return existing.id;
  }

  const { data: created, error: insertErr } = await supabase
    .from('wishlists')
    .insert({ user_id: userId })
    .select('id')
    .single();

  if (!insertErr && created?.id) {
    return created.id;
  }

  const { data: retry } = await supabase
    .from('wishlists')
    .select('id')
    .eq('user_id', userId)
    .maybeSingle();

  return retry?.id || null;
}

export const userSyncService = {
  async fetchUserCart(userId: string): Promise<CartItem[]> {
    if (!isSupabaseConfigured || !isUuid(userId)) return [];

    try {
      const { data: cartRow } = await supabase
        .from('carts')
        .select('id')
        .eq('user_id', userId)
        .maybeSingle();

      if (!cartRow?.id) return [];

      const selectWithSize = `
        id,
        product_id,
        variant_id,
        quantity,
        selected,
        selected_size,
        products (
          ${PUBLIC_PRODUCT_COLUMNS},
          categories:category_id (id, name, slug),
          product_media (id, url, alt_text, title, display_order, is_primary, variant_id),
          product_variants (id, variant_name, color_name, color_hex, size, sku, stock_quantity, price_adjustment_inr, is_active)
        )
      `;
      const selectWithoutSize = `
        id,
        product_id,
        variant_id,
        quantity,
        selected,
        products (
          ${PUBLIC_PRODUCT_COLUMNS},
          categories:category_id (id, name, slug),
          product_media (id, url, alt_text, title, display_order, is_primary, variant_id),
          product_variants (id, variant_name, color_name, color_hex, size, sku, stock_quantity, price_adjustment_inr, is_active)
        )
      `;

      let itemRows: any[] | null = null;
      let error: any = null;
      const firstRes = await supabase
        .from('cart_items')
        .select(selectWithSize)
        .eq('cart_id', cartRow.id)
        .order('created_at', { ascending: true });
      itemRows = firstRes.data as any[] | null;
      error = firstRes.error;

      if (error) {
        const fbRes = await supabase
          .from('cart_items')
          .select(selectWithoutSize)
          .eq('cart_id', cartRow.id)
          .order('created_at', { ascending: true });
        itemRows = fbRes.data as any[] | null;
        error = fbRes.error;
      }

      if (error || !itemRows) return [];

      const sizeMap = readCartSizeMap(userId);
      const mapped: CartItem[] = [];
      for (const row of itemRows) {
        if (!row.products) continue;
        const variants = row.products.product_variants || [];
        const product = mapDatabaseToProduct(
          row.products,
          row.products.product_media || [],
          variants
        );
        const matchedVariant = row.variant_id
          ? variants.find((v: any) => v.id === row.variant_id)
          : null;
        const selectedColor =
          matchedVariant?.color_name ||
          matchedVariant?.variant_name ||
          product.colors[0]?.name ||
          'Classic';
        const compositeSizeKey = `${product.id}::${row.variant_id || ''}::${selectedColor}`;
        const rawSize =
          (typeof row.selected_size === 'string' && row.selected_size.trim()) ||
          sizeMap[compositeSizeKey] ||
          sizeMap[`${product.id}::${row.variant_id || ''}`] ||
          product.sizes?.[0] ||
          'Free Size';

        mapped.push({
          id: `${product.id}-${selectedColor}-${rawSize}`,
          product,
          selectedColor,
          selectedSize: rawSize,
          quantity: Math.max(1, Number(row.quantity || 1)),
          selected: row.selected !== false,
        });
      }

      return mapped;
    } catch (err) {
      console.error('Failed to fetch user cart from Supabase:', err);
      return [];
    }
  },

  syncUserCart(userId: string, items: CartItem[]): Promise<void> {
    if (!isSupabaseConfigured || !isUuid(userId)) return Promise.resolve();

    const prev = cartSyncChains.get(userId) || Promise.resolve();
    const next = prev
      .catch(() => undefined)
      .then(async () => {
        try {
          const cartId = await getOrCreateUserCartId(userId);
          if (!cartId) return;

          const validItems = items.filter((item) => isUuid(item.product.id));
          const productIds = Array.from(new Set(validItems.map((i) => i.product.id)));

          const variantLookup = new Map<string, { id: string; color_name: string | null; variant_name: string | null }[]>();
          if (productIds.length > 0) {
            const { data: variantRows } = await supabase
              .from('product_variants')
              .select('id, product_id, color_name, variant_name')
              .in('product_id', productIds);

            for (const v of variantRows || []) {
              const list = variantLookup.get(v.product_id) || [];
              list.push(v);
              variantLookup.set(v.product_id, list);
            }
          }

          const sizeMap: Record<string, string> = {};
          const desiredMap = new Map<
            string,
            {
              product_id: string;
              variant_id: string | null;
              selected_size: string;
              quantity: number;
              selected: boolean;
            }
          >();

          for (const item of validItems) {
            const variants = variantLookup.get(item.product.id) || [];
            const targetColor = (item.selectedColor || '').trim().toLowerCase();
            const matchedVar = variants.find(
              (v) =>
                (v.color_name && v.color_name.trim().toLowerCase() === targetColor) ||
                (v.variant_name && v.variant_name.trim().toLowerCase() === targetColor)
            );
            const variantId = matchedVar?.id || null;
            const selectedSize = (item.selectedSize || 'Free Size').trim() || 'Free Size';
            sizeMap[`${item.product.id}::${variantId || ''}::${item.selectedColor || ''}`] = selectedSize;
            sizeMap[`${item.product.id}::${variantId || ''}`] = selectedSize;
            const compositeKey = `${item.product.id}::${variantId || ''}::${selectedSize.toLowerCase()}`;
            const qty = Math.max(1, Math.round(item.quantity || 1));

            const existing = desiredMap.get(compositeKey);
            if (existing) {
              existing.quantity += qty;
              existing.selected = existing.selected || item.selected;
            } else {
              desiredMap.set(compositeKey, {
                product_id: item.product.id,
                variant_id: variantId,
                selected_size: selectedSize,
                quantity: qty,
                selected: item.selected !== false,
              });
            }
          }
          writeCartSizeMap(userId, sizeMap);

          let hasSelectedSizeColumn = true;
          let existingRows: any[] | null = null;
          let fetchErr: any = null;

          const firstExisting = await supabase
            .from('cart_items')
            .select('id, product_id, variant_id, quantity, selected, selected_size')
            .eq('cart_id', cartId);
          existingRows = firstExisting.data as any[] | null;
          fetchErr = firstExisting.error;

          if (fetchErr) {
            hasSelectedSizeColumn = false;
            const fallbackExisting = await supabase
              .from('cart_items')
              .select('id, product_id, variant_id, quantity, selected')
              .eq('cart_id', cartId);
            existingRows = fallbackExisting.data as any[] | null;
            fetchErr = fallbackExisting.error;
          }

          if (fetchErr) return;

          const effectiveDesiredMap = new Map<
            string,
            {
              product_id: string;
              variant_id: string | null;
              selected_size: string;
              quantity: number;
              selected: boolean;
            }
          >();

          if (hasSelectedSizeColumn) {
            for (const [k, v] of desiredMap.entries()) {
              effectiveDesiredMap.set(k, v);
            }
          } else {
            for (const v of desiredMap.values()) {
              const k = `${v.product_id}::${v.variant_id || ''}`;
              const prevEntry = effectiveDesiredMap.get(k);
              if (prevEntry) {
                prevEntry.quantity += v.quantity;
                prevEntry.selected = prevEntry.selected || v.selected;
              } else {
                effectiveDesiredMap.set(k, { ...v });
              }
            }
          }

          const existingByKey = new Map<
            string,
            { id: string; quantity: number; selected: boolean | null; selected_size?: string | null }
          >();
          const idsToDelete: string[] = [];

          for (const row of existingRows || []) {
            const key = hasSelectedSizeColumn
              ? `${row.product_id}::${row.variant_id || ''}::${String(row.selected_size || 'Free Size').trim().toLowerCase()}`
              : `${row.product_id}::${row.variant_id || ''}`;
            if (existingByKey.has(key) || !effectiveDesiredMap.has(key)) {
              idsToDelete.push(row.id);
            } else {
              existingByKey.set(key, {
                id: row.id,
                quantity: row.quantity,
                selected: row.selected,
                selected_size: row.selected_size,
              });
            }
          }

          if (idsToDelete.length > 0) {
            await supabase.from('cart_items').delete().in('id', idsToDelete);
          }

          const rowsToInsert: TablesInsert<'cart_items'>[] = [];

          for (const [key, desired] of effectiveDesiredMap.entries()) {
            const current = existingByKey.get(key);
            if (current) {
              const sizeChanged =
                hasSelectedSizeColumn &&
                String(current.selected_size || 'Free Size').trim().toLowerCase() !==
                  desired.selected_size.toLowerCase();
              if (
                current.quantity !== desired.quantity ||
                Boolean(current.selected) !== desired.selected ||
                sizeChanged
              ) {
                const patch: TablesUpdate<'cart_items'> = {
                  quantity: desired.quantity,
                  selected: desired.selected,
                  updated_at: new Date().toISOString(),
                };
                if (hasSelectedSizeColumn) {
                  patch.selected_size = desired.selected_size;
                }
                await supabase.from('cart_items').update(patch).eq('id', current.id);
              }
            } else {
              const rowPayload: TablesInsert<'cart_items'> = {
                cart_id: cartId,
                product_id: desired.product_id,
                variant_id: desired.variant_id,
                quantity: desired.quantity,
                selected: desired.selected,
              };
              if (hasSelectedSizeColumn) {
                rowPayload.selected_size = desired.selected_size;
              }
              rowsToInsert.push(rowPayload);
            }
          }

          if (rowsToInsert.length > 0) {
            await supabase.from('cart_items').insert(rowsToInsert);
          }

          await supabase
            .from('carts')
            .update({ updated_at: new Date().toISOString() })
            .eq('id', cartId);
        } catch (err) {
          console.error('Failed to sync user cart to Supabase:', err);
        }
      });

    cartSyncChains.set(userId, next);
    return next;
  },

  async fetchUserWishlist(userId: string): Promise<WishlistItem[]> {
    if (!isSupabaseConfigured || !isUuid(userId)) return [];

    try {
      const { data: wishlistRow } = await supabase
        .from('wishlists')
        .select('id')
        .eq('user_id', userId)
        .maybeSingle();

      if (!wishlistRow?.id) return [];

      const { data: rows, error } = await supabase
        .from('wishlist_items')
        .select(
          `
          id,
          product_id,
          created_at,
          products (
            ${PUBLIC_PRODUCT_COLUMNS},
            categories:category_id (id, name, slug),
            product_media (id, url, alt_text, title, display_order, is_primary, variant_id),
            product_variants (id, variant_name, color_name, color_hex, size, sku, stock_quantity, price_adjustment_inr, is_active)
          )
        `
        )
        .eq('wishlist_id', wishlistRow.id)
        .order('created_at', { ascending: false });

      if (error || !rows) return [];

      const mapped: WishlistItem[] = [];
      for (const row of rows as any[]) {
        if (!row.products) continue;
        const product = mapDatabaseToProduct(
          row.products,
          row.products.product_media || [],
          row.products.product_variants || []
        );
        mapped.push({
          id: product.id,
          product,
          addedAt: row.created_at || new Date().toISOString(),
        });
      }

      return mapped;
    } catch (err) {
      console.error('Failed to fetch user wishlist from Supabase:', err);
      return [];
    }
  },

  async syncUserWishlistItem(
    userId: string,
    productId: string,
    action: 'add' | 'remove'
  ): Promise<void> {
    if (!isSupabaseConfigured || !isUuid(userId) || !isUuid(productId)) return;

    try {
      const wishlistId = await getOrCreateUserWishlistId(userId);
      if (!wishlistId) return;

      if (action === 'add') {
        await supabase
          .from('wishlist_items')
          .upsert(
            { wishlist_id: wishlistId, product_id: productId },
            { onConflict: 'wishlist_id,product_id' }
          );
      } else {
        await supabase
          .from('wishlist_items')
          .delete()
          .eq('wishlist_id', wishlistId)
          .eq('product_id', productId);
      }
    } catch (err) {
      console.error(`Failed to ${action} wishlist item in Supabase:`, err);
    }
  },

  async logCustomerActivity(
    userId: string | null | undefined,
    activityType: string,
    metadata?: Record<string, unknown>
  ): Promise<void> {
    if (!isSupabaseConfigured || !isUuid(userId) || !activityType.trim()) return;

    try {
      await supabase.from('customer_activity_logs').insert({
        user_id: userId,
        activity_type: activityType.trim(),
        metadata: (metadata || {}) as Json,
        user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
      });
    } catch {
      // Never block user interactions on analytics telemetry
    }
  },
};

