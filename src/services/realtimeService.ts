import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { RealtimeChannel } from '@supabase/supabase-js';

export type RealtimeConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected';

const CACHE_CHANNEL_NAME = 'dorasani_cache_sync_v1';

export function broadcastCacheInvalidation(prefix?: string): void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
  try {
    const ch = new BroadcastChannel(CACHE_CHANNEL_NAME);
    ch.postMessage({ type: 'invalidate', prefix: prefix || '' });
    ch.close();
  } catch {
    // Ignore unsupported / private mode BroadcastChannel errors
  }
}

export function subscribeCacheBroadcast(onInvalidate: (prefix: string) => void): () => void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return () => {};
  }
  try {
    const ch = new BroadcastChannel(CACHE_CHANNEL_NAME);
    const listener = (event: MessageEvent) => {
      if (event?.data?.type === 'invalidate') {
        onInvalidate(typeof event.data.prefix === 'string' ? event.data.prefix : '');
      }
    };
    ch.addEventListener('message', listener);
    return () => {
      ch.removeEventListener('message', listener);
      ch.close();
    };
  } catch {
    return () => {};
  }
}

function createDebouncer(ms: number) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return {
    trigger(fn: () => void) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        fn();
      }, ms);
    },
    cancel() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    },
  };
}

export interface StorefrontRealtimeHandlers {
  userId?: string | null;
  onCatalogChange?: () => void;
  onSettingsChange?: () => void;
  onReviewsChange?: () => void;
  onUserCartChange?: () => void;
  onUserWishlistChange?: () => void;
  onUserOrdersChange?: () => void;
  onStatusChange?: (status: RealtimeConnectionStatus) => void;
}

export function subscribeStorefrontRealtime(handlers: StorefrontRealtimeHandlers): () => void {
  if (!isSupabaseConfigured) {
    handlers.onStatusChange?.('idle');
    return () => {};
  }

  const catalogDebounce = createDebouncer(300);
  const settingsDebounce = createDebouncer(300);
  const reviewsDebounce = createDebouncer(300);
  const cartDebounce = createDebouncer(250);
  const wishlistDebounce = createDebouncer(250);
  const ordersDebounce = createDebouncer(250);

  let wasConnectedBefore = false;
  handlers.onStatusChange?.('connecting');

  const publicChannel: RealtimeChannel = supabase.channel('dorasani-storefront-live');

  const notifyCatalog = () => {
    if (handlers.onCatalogChange) catalogDebounce.trigger(handlers.onCatalogChange);
  };

  publicChannel
    .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, notifyCatalog)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'product_variants' }, notifyCatalog)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'product_media' }, notifyCatalog)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'categories' }, notifyCatalog)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'banners' }, notifyCatalog)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'service_benefits' }, notifyCatalog)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'site_settings' }, () => {
      if (handlers.onSettingsChange) settingsDebounce.trigger(handlers.onSettingsChange);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'product_reviews' }, () => {
      if (handlers.onReviewsChange) reviewsDebounce.trigger(handlers.onReviewsChange);
    })
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        if (wasConnectedBefore) {
          // Resync after reconnect so missed changes during offline window are recovered
          handlers.onCatalogChange?.();
          handlers.onSettingsChange?.();
          if (handlers.userId) {
            handlers.onUserCartChange?.();
            handlers.onUserWishlistChange?.();
            handlers.onUserOrdersChange?.();
          }
        }
        wasConnectedBefore = true;
        handlers.onStatusChange?.('connected');
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        handlers.onStatusChange?.('reconnecting');
      } else if (status === 'CLOSED') {
        handlers.onStatusChange?.('disconnected');
      }
    });

  let userChannel: RealtimeChannel | null = null;
  if (handlers.userId) {
    const uid = handlers.userId;
    userChannel = supabase
      .channel(`dorasani-user-live:${uid}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'carts', filter: `user_id=eq.${uid}` },
        () => {
          if (handlers.onUserCartChange) cartDebounce.trigger(handlers.onUserCartChange);
        }
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cart_items' }, () => {
        if (handlers.onUserCartChange) cartDebounce.trigger(handlers.onUserCartChange);
      })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'wishlists', filter: `user_id=eq.${uid}` },
        () => {
          if (handlers.onUserWishlistChange) wishlistDebounce.trigger(handlers.onUserWishlistChange);
        }
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wishlist_items' }, () => {
        if (handlers.onUserWishlistChange) wishlistDebounce.trigger(handlers.onUserWishlistChange);
      })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders', filter: `user_id=eq.${uid}` },
        () => {
          if (handlers.onUserOrdersChange) ordersDebounce.trigger(handlers.onUserOrdersChange);
        }
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shipments' }, () => {
        if (handlers.onUserOrdersChange) ordersDebounce.trigger(handlers.onUserOrdersChange);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'refunds' }, () => {
        if (handlers.onUserOrdersChange) ordersDebounce.trigger(handlers.onUserOrdersChange);
      })
      .subscribe();
  }

  return () => {
    catalogDebounce.cancel();
    settingsDebounce.cancel();
    reviewsDebounce.cancel();
    cartDebounce.cancel();
    wishlistDebounce.cancel();
    ordersDebounce.cancel();
    void supabase.removeChannel(publicChannel);
    if (userChannel) {
      void supabase.removeChannel(userChannel);
    }
  };
}

export interface AdminRealtimeHandlers {
  onProductsChange?: () => void;
  onOrdersChange?: () => void;
  onCouponsChange?: () => void;
  onSettingsChange?: () => void;
  onUsersChange?: () => void;
  onInboxChange?: () => void;
  onStatusChange?: (status: RealtimeConnectionStatus) => void;
}

export function subscribeAdminRealtime(handlers: AdminRealtimeHandlers): () => void {
  if (!isSupabaseConfigured) {
    handlers.onStatusChange?.('idle');
    return () => {};
  }

  const dProducts = createDebouncer(300);
  const dOrders = createDebouncer(300);
  const dCoupons = createDebouncer(300);
  const dSettings = createDebouncer(300);
  const dUsers = createDebouncer(300);
  const dInbox = createDebouncer(300);

  let wasConnectedBefore = false;
  handlers.onStatusChange?.('connecting');

  const channel: RealtimeChannel = supabase
    .channel('dorasani-admin-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, () => {
      if (handlers.onProductsChange) dProducts.trigger(handlers.onProductsChange);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'product_variants' }, () => {
      if (handlers.onProductsChange) dProducts.trigger(handlers.onProductsChange);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'inventory_movements' }, () => {
      if (handlers.onProductsChange) dProducts.trigger(handlers.onProductsChange);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
      if (handlers.onOrdersChange) dOrders.trigger(handlers.onOrdersChange);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'shipments' }, () => {
      if (handlers.onOrdersChange) dOrders.trigger(handlers.onOrdersChange);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'refunds' }, () => {
      if (handlers.onOrdersChange) dOrders.trigger(handlers.onOrdersChange);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'coupons' }, () => {
      if (handlers.onCouponsChange) dCoupons.trigger(handlers.onCouponsChange);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'site_settings' }, () => {
      if (handlers.onSettingsChange) dSettings.trigger(handlers.onSettingsChange);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'categories' }, () => {
      if (handlers.onSettingsChange) dSettings.trigger(handlers.onSettingsChange);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'banners' }, () => {
      if (handlers.onSettingsChange) dSettings.trigger(handlers.onSettingsChange);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'user_roles' }, () => {
      if (handlers.onUsersChange) dUsers.trigger(handlers.onUsersChange);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'admin_emails' }, () => {
      if (handlers.onUsersChange) dUsers.trigger(handlers.onUsersChange);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'contact_messages' }, () => {
      if (handlers.onInboxChange) dInbox.trigger(handlers.onInboxChange);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'newsletter_subscribers' }, () => {
      if (handlers.onInboxChange) dInbox.trigger(handlers.onInboxChange);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'product_reviews' }, () => {
      if (handlers.onInboxChange) dInbox.trigger(handlers.onInboxChange);
    })
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        if (wasConnectedBefore) {
          handlers.onOrdersChange?.();
          handlers.onProductsChange?.();
        }
        wasConnectedBefore = true;
        handlers.onStatusChange?.('connected');
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        handlers.onStatusChange?.('reconnecting');
      } else if (status === 'CLOSED') {
        handlers.onStatusChange?.('disconnected');
      }
    });

  return () => {
    dProducts.cancel();
    dOrders.cancel();
    dCoupons.cancel();
    dSettings.cancel();
    dUsers.cancel();
    dInbox.cancel();
    void supabase.removeChannel(channel);
  };
}
