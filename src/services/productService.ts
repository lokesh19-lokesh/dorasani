import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { broadcastCacheInvalidation } from './realtimeService';
import { sanitizeMediaUrl, sanitizeSafeUrl } from '../utils/urlSanitizer';
import {
  DEFAULT_SITE_SETTINGS,
  normalizeExploreCategoriesConfig,
  normalizeCollectionFiltersConfig,
  normalizeFounderSectionConfig,
  normalizeSubpageHeroes,
  normalizeProductTypes,
  type Product,
  type ProductColorVariant,
  type ProductSizeOption,
  type Category,
  type ServiceBenefit,
  type ProductReview,
  type SiteSettings,
} from '../types';

export const PUBLIC_PRODUCT_COLUMNS =
  'id, slug, sku, category_id, title, subtitle, description, short_description, product_type, fabric, occasion, weaving_style, care_instructions, blouse_included, saree_length, color_description, price_inr, mrp_inr, discount_percent, stock_quantity, in_stock, status, is_new, is_featured, is_bestseller, is_festive, rating, reviews_count, sold_count, specifications, created_at, updated_at' as const;

export interface ProductFilters {
  categorySlug?: string;
  subCategorySlug?: string;
  productTypes?: string[];
  fabric?: string[];
  occasion?: string[];
  minPrice?: number;
  maxPrice?: number;
  isNew?: boolean;
  isBestseller?: boolean;
  isFestive?: boolean;
  isFeatured?: boolean;
  search?: string;
  sortBy?: 'featured' | 'price-asc' | 'price-desc' | 'rating' | 'newest';
  limit?: number;
  offset?: number;
}

interface RawCategoryRow {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  parent_id: string | null;
  image_url: string | null;
  filter_keywords?: string | null;
  display_order: number | null;
  is_active: boolean | null;
}

interface CacheEntry<T = unknown> {
  value: T;
  expiresAt: number;
  staleUntil: number;
}

const STOREFRONT_CACHE_TTL_MS = 60_000;
const STOREFRONT_STALE_TTL_MS = 10 * 60_000;
const REVIEWS_CACHE_TTL_MS = 15_000;
const SESSION_CACHE_PREFIX = 'dorasani_swr_v1:';

const responseCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<unknown>>();
let cacheEpoch = 0;

function readSessionCache<T>(key: string): CacheEntry<T> | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = window.sessionStorage.getItem(`${SESSION_CACHE_PREFIX}${key}`);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as CacheEntry<T>;
    if (parsed && typeof parsed.expiresAt === 'number' && typeof parsed.staleUntil === 'number') {
      return parsed;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function writeSessionCache<T>(key: string, entry: CacheEntry<T>): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(`${SESSION_CACHE_PREFIX}${key}`, JSON.stringify(entry));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function invalidateStorefrontCache(prefix?: string, broadcast: boolean = true): void {
  cacheEpoch += 1;
  if (broadcast) {
    broadcastCacheInvalidation(prefix);
  }
  if (!prefix) {
    responseCache.clear();
    inFlightRequests.clear();
    if (typeof window !== 'undefined') {
      try {
        const toRemove: string[] = [];
        for (let i = 0; i < window.sessionStorage.length; i++) {
          const k = window.sessionStorage.key(i);
          if (k && k.startsWith(SESSION_CACHE_PREFIX)) toRemove.push(k);
        }
        toRemove.forEach((k) => window.sessionStorage.removeItem(k));
      } catch {
        // Ignore storage errors
      }
    }
    return;
  }
  for (const key of responseCache.keys()) {
    if (key.startsWith(prefix)) {
      responseCache.delete(key);
    }
  }
  for (const key of inFlightRequests.keys()) {
    if (key.startsWith(prefix)) {
      inFlightRequests.delete(key);
    }
  }
  if (typeof window !== 'undefined') {
    try {
      const targetPrefix = `${SESSION_CACHE_PREFIX}${prefix}`;
      const toRemove: string[] = [];
      for (let i = 0; i < window.sessionStorage.length; i++) {
        const k = window.sessionStorage.key(i);
        if (k && k.startsWith(targetPrefix)) toRemove.push(k);
      }
      toRemove.forEach((k) => window.sessionStorage.removeItem(k));
    } catch {
      // Ignore storage errors
    }
  }
}

function seedProductCacheEntry(product: Product): void {
  if (!product?.slug) return;
  const key = `product:${product.slug}`;
  const now = Date.now();
  const entry: CacheEntry<Product> = {
    value: product,
    expiresAt: now + STOREFRONT_CACHE_TTL_MS,
    staleUntil: now + STOREFRONT_STALE_TTL_MS,
  };
  responseCache.set(key, entry);
  writeSessionCache(key, entry);
}

async function withCache<T>(
  key: string,
  ttlMs: number,
  fetcher: () => Promise<{ value: T; cacheable: boolean }>
): Promise<T> {
  const now = Date.now();
  const memCached = responseCache.get(key) as CacheEntry<T> | undefined;
  const cached = memCached || (ttlMs >= STOREFRONT_CACHE_TTL_MS ? readSessionCache<T>(key) : undefined);
  if (!memCached && cached) {
    responseCache.set(key, cached);
  }

  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  const refreshInBackground = () => {
    if (inFlightRequests.has(key)) return inFlightRequests.get(key) as Promise<T>;
    const startEpoch = cacheEpoch;
    const req = (async () => {
      try {
        const { value, cacheable } = await fetcher();
        if (cacheable && ttlMs > 0 && cacheEpoch === startEpoch) {
          const t = Date.now();
          const entry: CacheEntry<T> = {
            value,
            expiresAt: t + ttlMs,
            staleUntil: t + Math.max(ttlMs, STOREFRONT_STALE_TTL_MS),
          };
          responseCache.set(key, entry);
          if (ttlMs >= STOREFRONT_CACHE_TTL_MS) {
            writeSessionCache(key, entry);
          }
        }
        return value;
      } finally {
        inFlightRequests.delete(key);
      }
    })();
    inFlightRequests.set(key, req);
    return req;
  };

  if (cached && cached.staleUntil > now && ttlMs >= STOREFRONT_CACHE_TTL_MS) {
    void refreshInBackground();
    return cached.value;
  }

  return refreshInBackground();
}

async function fetchActiveCategoriesRaw(): Promise<RawCategoryRow[]> {
  if (!isSupabaseConfigured) return [];
  return withCache('categories:raw', STOREFRONT_CACHE_TTL_MS, async () => {
    try {
      const { data, error } = await supabase
        .from('categories')
        .select('*')
        .eq('is_active', true)
        .order('display_order', { ascending: true });
      if (error || !data) {
        return { value: [], cacheable: false };
      }
      return { value: data as RawCategoryRow[], cacheable: true };
    } catch (err) {
      console.error('Failed to fetch active categories from Supabase:', err);
      return { value: [], cacheable: false };
    }
  });
}

function buildProductsCacheKey(filters: ProductFilters): string {
  const sortedArr = (arr?: string[]) =>
    arr && arr.length > 0 ? [...arr].sort().join(',') : '';
  return JSON.stringify({
    c: filters.categorySlug || '',
    sc: filters.subCategorySlug || '',
    pt: sortedArr(filters.productTypes),
    f: sortedArr(filters.fabric),
    o: sortedArr(filters.occasion),
    min: filters.minPrice ?? '',
    max: filters.maxPrice ?? '',
    n: filters.isNew ? 1 : 0,
    b: filters.isBestseller ? 1 : 0,
    fe: filters.isFestive ? 1 : 0,
    ft: filters.isFeatured ? 1 : 0,
    q: filters.search?.trim().toLowerCase() || '',
    s: filters.sortBy || 'featured',
    l: filters.limit ?? '',
    off: filters.offset ?? 0,
  });
}

function sanitizeFilterTerm(value: string): string {
  return value.trim().replace(/[,%*_()\\]/g, ' ').replace(/\s+/g, ' ').trim();
}

function collectDescendantIds(
  rootId: string,
  allCats: RawCategoryRow[],
  excludeSlugs: Set<string> = new Set()
): string[] {
  const ids = [rootId];
  const children = allCats.filter(
    (c) => c.parent_id === rootId && !excludeSlugs.has(c.slug)
  );
  for (const child of children) {
    ids.push(...collectDescendantIds(child.id, allCats, excludeSlugs));
  }
  return ids;
}

function buildSubcategoryOrParts(subCat: RawCategoryRow, allCats: RawCategoryRow[]): string[] {
  const subIds = collectDescendantIds(subCat.id, allCats);
  const parts = new Set<string>([`category_id.in.(${subIds.join(',')})`]);

  const cleanName = sanitizeFilterTerm(subCat.name);
  if (cleanName) {
    parts.add(`specifications->>subCategory.ilike.%${cleanName}%`);
    parts.add(`title.ilike.%${cleanName}%`);
  }

  const keywordTokens = new Set<string>();
  const explicitKeywords = (subCat.filter_keywords || '')
    .split(',')
    .map((k) => sanitizeFilterTerm(k))
    .filter((k) => k.length >= 3);

  if (explicitKeywords.length > 0) {
    // When admin defines filter_keywords, use them exclusively alongside exact name/subIds
    // so broad adjectives like "Festive" or "Silk" don't override specific targets (e.g. Festive Sarees).
    for (const tok of explicitKeywords) {
      keywordTokens.add(tok);
    }
  } else {
    const cleanRootWord = sanitizeFilterTerm(
      subCat.name.replace(/\b(sarees?|kurthis?|kurtis?|sets?|styles?|collection|wear)\b/gi, '')
    );
    if (cleanRootWord.length >= 3) keywordTokens.add(cleanRootWord);

    const cleanSlugRoot = sanitizeFilterTerm(
      subCat.slug
        .replace(/-/g, ' ')
        .replace(/\b(sarees?|kurthis?|kurtis?|sets?|styles?|collection|wear)\b/gi, '')
    );
    if (cleanSlugRoot.length >= 3) keywordTokens.add(cleanSlugRoot);
  }

  for (const tok of keywordTokens) {
    parts.add(`title.ilike.%${tok}%`);
    parts.add(`fabric.ilike.%${tok}%`);
    parts.add(`occasion.ilike.%${tok}%`);
    parts.add(`weaving_style.ilike.%${tok}%`);
    parts.add(`specifications->>subCategory.ilike.%${tok}%`);
    parts.add(`specifications->>tags.ilike.%${tok}%`);
  }

  if (subCat.slug === 'festive') {
    parts.add('is_festive.eq.true');
  }

  return Array.from(parts);
}

// Convert Supabase database product row + media + variants to Frontend Product model
export function mapDatabaseToProduct(row: any, media: any[] = [], variants: any[] = []): Product {
  const sortedMedia = [...(media || [])]
    .filter((m) => m && typeof m.url === 'string' && m.url.trim())
    .sort((a, b) => {
      const orderDiff = (a.display_order ?? 0) - (b.display_order ?? 0);
      if (orderDiff !== 0) return orderDiff;
      return (b.is_primary ? 1 : 0) - (a.is_primary ? 1 : 0);
    });

  const baseImages = Array.from(new Set(sortedMedia.map((m) => String(m.url).trim())));

  const specs =
    row.specifications && typeof row.specifications === 'object' && !Array.isArray(row.specifications)
      ? row.specifications
      : {};

  const specColors: Array<{
    name: string;
    hex: string;
    image?: string;
    images?: string[];
    swatchImage?: string;
    sku?: string;
    stock?: number;
    priceAdjustment?: number;
  }> = Array.isArray(specs.colors)
    ? specs.colors
        .filter((c: any) => c && typeof c === 'object')
        .map((c: any, idx: number) => {
          const explicitImages: string[] = [];
          if (typeof c.image === 'string' && c.image.trim()) {
            explicitImages.push(c.image.trim());
          }
          if (Array.isArray(c.images)) {
            for (const u of c.images) {
              if (typeof u === 'string' && u.trim()) explicitImages.push(u.trim());
            }
          }
          const uniqueColorImages = Array.from(new Set(explicitImages));
          const rawSwatch =
            typeof c.swatchImage === 'string' && c.swatchImage.trim()
              ? c.swatchImage.trim()
              : undefined;
          const rawName = typeof c.name === 'string' ? c.name.trim() : '';
          return {
            name: rawName || `Color ${idx + 1}`,
            hex: typeof c.hex === 'string' && c.hex.trim() ? c.hex.trim() : '#D2A138',
            image: uniqueColorImages[0],
            images: uniqueColorImages.length > 0 ? uniqueColorImages : undefined,
            swatchImage: rawSwatch,
            sku: typeof c.sku === 'string' && c.sku.trim() ? c.sku.trim() : undefined,
            stock:
              c.stock !== undefined && c.stock !== null && Number.isFinite(Number(c.stock))
                ? Math.max(0, Math.round(Number(c.stock)))
                : undefined,
            priceAdjustment:
              c.priceAdjustment !== undefined &&
              c.priceAdjustment !== null &&
              Number.isFinite(Number(c.priceAdjustment))
                ? Number(c.priceAdjustment)
                : undefined,
          };
        })
    : [];

  const specColorByName = new Map(specColors.map((c) => [c.name.toLowerCase(), c]));
  const activeVariants = (variants || []).filter((v) => v && v.is_active !== false);

  const findMediaMatchingColorName = (colorName: string): string[] => {
    const clean = colorName.trim().toLowerCase();
    if (clean.length < 3) return [];
    return sortedMedia
      .filter((m) => {
        const meta = `${m.alt_text || ''} ${m.title || ''}`.toLowerCase();
        return meta.includes(clean);
      })
      .map((m) => String(m.url).trim());
  };

  const variantColorNames = new Set<string>();
  const variantColors: ProductColorVariant[] =
    activeVariants.length > 0 && activeVariants.some((v) => v.color_name || v.variant_name)
      ? activeVariants.map((v, idx) => {
          const name = String(v.color_name || v.variant_name || `Color ${idx + 1}`).trim();
          variantColorNames.add(name.toLowerCase());
          const specMatch = specColorByName.get(name.toLowerCase());
          const variantMediaUrls = sortedMedia
            .filter((m) => m.variant_id && m.variant_id === v.id)
            .map((m) => String(m.url).trim());
          const altMatchedUrls =
            variantMediaUrls.length === 0 && !(specMatch?.images && specMatch.images.length > 0)
              ? findMediaMatchingColorName(name)
              : [];

          const combinedImages = Array.from(
            new Set([
              ...variantMediaUrls,
              ...(specMatch?.images || []),
              ...(specMatch?.image ? [specMatch.image] : []),
              ...altMatchedUrls,
            ])
          );

          return {
            id: v.id ? String(v.id) : undefined,
            name,
            hex: v.color_hex || specMatch?.hex || '#D2A138',
            image: combinedImages[0] || specMatch?.swatchImage,
            images: combinedImages.length > 0 ? combinedImages : undefined,
            swatchImage: specMatch?.swatchImage || combinedImages[0],
            sku: v.sku || specMatch?.sku || undefined,
            stock:
              v.stock_quantity !== null && v.stock_quantity !== undefined
                ? Math.max(0, Number(v.stock_quantity))
                : specMatch?.stock,
            priceAdjustment:
              v.price_adjustment_inr !== null && v.price_adjustment_inr !== undefined
                ? Number(v.price_adjustment_inr)
                : specMatch?.priceAdjustment,
          };
        })
      : [];

  const remainingSpecColors: ProductColorVariant[] = specColors
    .filter((c) => !variantColorNames.has(c.name.trim().toLowerCase()))
    .map((c, sIdx) => {
      const idx = variantColors.length + sIdx;
      const altMatchedUrls =
        !c.images || c.images.length === 0 ? findMediaMatchingColorName(c.name) : [];
      const combinedImages = Array.from(
        new Set([...(c.images || []), ...(c.image ? [c.image] : []), ...altMatchedUrls])
      );
      const fallbackImg =
        combinedImages[0] ||
        c.swatchImage ||
        (sortedMedia[idx]?.url ? String(sortedMedia[idx].url).trim() : undefined);
      return {
        ...c,
        image: fallbackImg,
        images: combinedImages.length > 0 ? combinedImages : undefined,
        swatchImage: c.swatchImage || fallbackImg,
      };
    });

  let colors: ProductColorVariant[] = [...variantColors, ...remainingSpecColors];

  if (colors.length === 0) {
    colors = [
      {
        name: row.color_description || 'Classic',
        hex: '#D2A138',
        image: baseImages[0],
        images: baseImages[0] ? [baseImages[0]] : undefined,
        swatchImage: baseImages[0],
      },
    ];
  }

  // Deduplicate colors while keeping richer metadata
  const seenColorNames = new Set<string>();
  colors = colors.filter((c, idx) => {
    const raw = (c.name || '').trim().toLowerCase();
    const key = raw || `color-${idx + 1}-${c.hex || ''}`;
    if (seenColorNames.has(key)) return false;
    seenColorNames.add(key);
    return true;
  });

  // Positional fallback: when multiple gallery photos exist without explicit color mapping,
  // associate each color swatch with its corresponding gallery image so shifting works immediately.
  const hasAnyExplicitColorImage = colors.some((c) => Boolean(c.image));
  if (!hasAnyExplicitColorImage && colors.length > 1 && baseImages.length > 1) {
    colors = colors.map((c, idx) => {
      const mappedImg = baseImages[idx];
      return mappedImg ? { ...c, image: mappedImg, images: [mappedImg] } : c;
    });
  }

  const allImages = Array.from(
    new Set([
      ...baseImages,
      ...colors.flatMap((c) => c.images || (c.image ? [c.image] : [])),
    ])
  )
    .map((u) => sanitizeMediaUrl(u))
    .filter(Boolean);
  const safeImages =
    allImages.length > 0 ? allImages : ['/assets/products/kanjivaram_silk_saree.jpg'];

  const mrp = Number(row.mrp_inr ?? row.price_inr ?? 0);
  const price = Number(row.price_inr ?? 0);
  const discountPercent =
    row.discount_percent !== null && row.discount_percent !== undefined
      ? Number(row.discount_percent)
      : mrp > price && mrp > 0
      ? Math.round(((mrp - price) / mrp) * 100)
      : 0;

  const stock = Math.max(0, Number(row.stock_quantity ?? 0));
  const rowStatus = String(row.status || 'active');

  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    subtitle: row.subtitle || '',
    description: row.description || row.short_description || '',
    price,
    mrp,
    discountPercent,
    category: row.categories?.name || (row.product_type === 'lehenga' ? 'Lehengas' : 'Collections'),
    categorySlug: row.categories?.slug || 'all',
    subCategory: typeof specs.subCategory === 'string' ? specs.subCategory : undefined,
    productType: row.product_type || 'saree',
    fabric: row.fabric || '',
    occasion: row.occasion || '',
    weave: row.weaving_style || '',
    careInstructions: row.care_instructions || '',
    blouseIncluded: Boolean(row.blouse_included),
    length: row.saree_length || '',
    rating: Number(row.rating ?? 0),
    reviewsCount: Number(row.reviews_count ?? 0),
    soldCount: Number(row.sold_count ?? 0),
    tags: Array.isArray(specs.tags) ? specs.tags : [],
    kidsSizeChartStyle:
      specs.kidsSizeChartStyle === 'midi_frock' ||
      specs.kidsSizeChartStyle === 'full_frock' ||
      specs.kidsSizeChartStyle === 'crop_top_skirt' ||
      specs.kidsSizeChartStyle === 'normal_top_skirt'
        ? specs.kidsSizeChartStyle
        : undefined,
    primaryImage: safeImages[0],
    images: safeImages,
    colors,
    sizes: (() => {
      if (Array.isArray(specs.sizeVariants) && specs.sizeVariants.length > 0) {
        return specs.sizeVariants.map((s: any) => String(s?.size || s?.name || '').trim()).filter(Boolean);
      }
      if (Array.isArray(specs.sizes) && specs.sizes.length > 0) {
        return specs.sizes.map((s: any) => (typeof s === 'string' ? s.trim() : String(s?.size || s?.name || '').trim())).filter(Boolean);
      }
      return ['Free Size'];
    })(),
    sizeVariants: (() => {
      const raw = Array.isArray(specs.sizeVariants)
        ? specs.sizeVariants
        : Array.isArray(specs.sizes) && specs.sizes.some((s: any) => typeof s === 'object' && s && (s.size || s.price))
        ? specs.sizes
        : [];
      if (raw.length === 0) return undefined;
      return raw
        .filter((s: any) => s && (typeof s.size === 'string' || typeof s.name === 'string'))
        .map((s: any) => {
          const sizeName = String(s.size || s.name).trim();
          const sPrice = Number(s.price);
          const sMrp = Number(s.mrp);
          const finalPrice = Number.isFinite(sPrice) && sPrice > 0 ? sPrice : price;
          const finalMrp = Number.isFinite(sMrp) && sMrp >= finalPrice ? sMrp : (mrp > finalPrice ? mrp : finalPrice);
          return {
            size: sizeName,
            price: finalPrice,
            mrp: finalMrp,
            stock:
              s.stock !== undefined && s.stock !== null && Number.isFinite(Number(s.stock))
                ? Math.max(0, Math.round(Number(s.stock)))
                : undefined,
            sku: s.sku ? String(s.sku).trim() : undefined,
          };
        });
    })(),
    stock,
    inStock: rowStatus !== 'out_of_stock' && Boolean(row.in_stock) && stock > 0,
    isNew: Boolean(row.is_new),
    isFeatured: Boolean(row.is_featured),
    isBestseller: Boolean(row.is_bestseller),
    isFestive: Boolean(row.is_festive),
    sku: row.sku || `DOR-${row.slug}`,
  };
}

export const productService = {
  // Fetch list of products dynamically from Supabase
  async getProducts(filters: ProductFilters = {}): Promise<{ products: Product[]; total: number }> {
    if (!isSupabaseConfigured) {
      return { products: [], total: 0 };
    }

    const cacheKey = `products:${buildProductsCacheKey(filters)}`;
    return withCache(cacheKey, STOREFRONT_CACHE_TTL_MS, async () => {
      try {
        const needsCategoryLookup = Boolean(
          (filters.categorySlug && filters.categorySlug !== 'all') ||
            filters.subCategorySlug ||
            filters.isFestive
        );

        const allCats: RawCategoryRow[] = needsCategoryLookup
          ? await fetchActiveCategoriesRaw()
          : [];

        let query = supabase
          .from('products')
          .select(
            `
          ${PUBLIC_PRODUCT_COLUMNS},
          categories:category_id (id, name, slug, parent_id),
          product_media (id, url, alt_text, title, display_order, is_primary, variant_id),
          product_variants (id, variant_name, color_name, color_hex, size, sku, stock_quantity, price_adjustment_inr, is_active)
        `,
            filters.limit ? undefined : { count: 'exact' }
          )
          .in('status', ['active', 'out_of_stock']);

        // Always scope to the active collection (categorySlug) first when provided
        // so selecting a subcategory (e.g. "Organza Sarees") inside Sarees never leaks
        // Organza Lehengas or Shararas into Sarees.
        if (filters.categorySlug && filters.categorySlug !== 'all' && filters.categorySlug !== 'festive') {
          const cat = allCats.find((c) => c.slug === filters.categorySlug);
          if (cat) {
            const excludeSlugs = cat.slug === 'lehengas' ? new Set(['festive']) : new Set<string>();
            const catIds = collectDescendantIds(cat.id, allCats, excludeSlugs);

            if (cat.slug === 'kurtis') {
              query = query.or(
                [
                  `category_id.in.(${catIds.join(',')})`,
                  'specifications->>subCategory.ilike.%kurti%',
                  'specifications->>subCategory.ilike.%kurthi%',
                ].join(',')
              );
            } else if (cat.slug === 'silk-sarees') {
              query = query.or(
                [
                  `category_id.in.(${catIds.join(',')})`,
                  'specifications->>subCategory.ilike.%Silk Saree%',
                  'and(fabric.ilike.%Silk%,title.ilike.%Saree%)',
                ].join(',')
              );
            } else if (cat.parent_id !== null) {
              const orParts = buildSubcategoryOrParts(cat, allCats);
              query = query.or(orParts.join(','));
            } else {
              query = query.in('category_id', catIds);
            }
          } else {
            return { value: { products: [], total: 0 }, cacheable: false };
          }
        }

        if (filters.subCategorySlug) {
          const subCat = allCats.find((c) => c.slug === filters.subCategorySlug);
          if (subCat) {
            const orParts = buildSubcategoryOrParts(subCat, allCats);
            query = query.or(orParts.join(','));
          } else {
            return { value: { products: [], total: 0 }, cacheable: false };
          }
        }

        if (filters.isFestive || filters.categorySlug === 'festive') {
          const festiveCat = allCats.find((c) => c.slug === 'festive');
          const festiveIds = festiveCat ? collectDescendantIds(festiveCat.id, allCats) : [];
          const festiveParts = ['is_festive.eq.true', 'occasion.ilike.%Festive%'];
          if (festiveIds.length > 0) {
            festiveParts.push(`category_id.in.(${festiveIds.join(',')})`);
          }
          query = query.or(festiveParts.join(','));
        }

        if (filters.isNew) query = query.eq('is_new', true);
        if (filters.isBestseller) query = query.eq('is_bestseller', true);
        if (filters.isFeatured) query = query.eq('is_featured', true);

        if (filters.productTypes && filters.productTypes.length > 0) {
          query = query.in('product_type', filters.productTypes);
        }
        if (filters.fabric && filters.fabric.length > 0) {
          query = query.in('fabric', filters.fabric);
        }
        if (filters.occasion && filters.occasion.length > 0) {
          query = query.in('occasion', filters.occasion);
        }

        if (filters.minPrice !== undefined) query = query.gte('price_inr', filters.minPrice);
        if (filters.maxPrice !== undefined) query = query.lte('price_inr', filters.maxPrice);

        let searchCleanTerm = '';
        if (filters.search) {
          const cleanSearch = sanitizeFilterTerm(filters.search);
          if (cleanSearch) {
            searchCleanTerm = cleanSearch;
            const hyphenCode = sanitizeFilterTerm(cleanSearch.replace(/\s+/g, '-'));
            const compactDorMatch = cleanSearch.match(/^dor[\s-]*([a-z0-9-]+)$/i);
            const normalizedDorCode = compactDorMatch
              ? sanitizeFilterTerm(`DOR-${compactDorMatch[1].replace(/\s+/g, '-')}`)
              : '';

            const skuTerms = Array.from(
              new Set([cleanSearch, hyphenCode, normalizedDorCode].filter(Boolean))
            );

            // Also look up any variant SKUs matching the code query
            let variantMatchedProductIds: string[] = [];
            if (cleanSearch.length >= 2) {
              const skuOr = skuTerms.map((t) => `sku.ilike.%${t}%`).join(',');
              const { data: varMatches } = await supabase
                .from('product_variants')
                .select('product_id')
                .or(skuOr)
                .eq('is_active', true)
                .limit(20);
              variantMatchedProductIds = Array.from(
                new Set(
                  (varMatches || [])
                    .map((v: any) => v?.product_id)
                    .filter((id: any): id is string => typeof id === 'string' && Boolean(id))
                )
              );
            }

            const orParts = [
              ...skuTerms.map((t) => `sku.ilike.%${t}%`),
              ...skuTerms.map((t) => `slug.ilike.%${t}%`),
              `title.ilike.%${cleanSearch}%`,
              `subtitle.ilike.%${cleanSearch}%`,
              `product_type.ilike.%${cleanSearch}%`,
              `fabric.ilike.%${cleanSearch}%`,
              `occasion.ilike.%${cleanSearch}%`,
              `description.ilike.%${cleanSearch}%`,
              `specifications->>subCategory.ilike.%${cleanSearch}%`,
            ];
            if (variantMatchedProductIds.length > 0) {
              orParts.push(`id.in.(${variantMatchedProductIds.join(',')})`);
            }

            query = query.or(orParts.join(','));
          }
        }

        if (filters.sortBy === 'price-asc') query = query.order('price_inr', { ascending: true });
        else if (filters.sortBy === 'price-desc') query = query.order('price_inr', { ascending: false });
        else if (filters.sortBy === 'rating') query = query.order('rating', { ascending: false });
        else if (filters.sortBy === 'newest') query = query.order('created_at', { ascending: false });
        else query = query.order('sold_count', { ascending: false });

        if (filters.limit) {
          const from = filters.offset || 0;
          query = query.range(from, from + filters.limit - 1);
        }

        const { data, count, error } = await query;
        if (error) throw error;

        let products = (data || []).map((row) =>
          mapDatabaseToProduct(row, row.product_media || [], row.product_variants || [])
        );

        if (searchCleanTerm && (!filters.sortBy || filters.sortBy === 'featured')) {
          const qLower = searchCleanTerm.toLowerCase();
          const qCompact = qLower.replace(/[\s-]+/g, '');
          const scoreProductMatch = (p: Product): number => {
            const sku = (p.sku || '').toLowerCase();
            const skuCompact = sku.replace(/[\s-]+/g, '');
            if (sku === qLower || (qCompact && skuCompact === qCompact)) return 0;
            if (sku.startsWith(qLower) || (qCompact && skuCompact.startsWith(qCompact))) return 1;
            if (sku.includes(qLower) || (qCompact && skuCompact.includes(qCompact))) return 2;
            const variantHasCode = (p.colors || []).some((c) => {
              const cs = (c.sku || '').toLowerCase();
              const csCompact = cs.replace(/[\s-]+/g, '');
              return cs.includes(qLower) || (qCompact && csCompact.includes(qCompact));
            });
            if (variantHasCode) return 2;
            if ((p.title || '').toLowerCase().includes(qLower)) return 3;
            return 4;
          };
          products = [...products].sort((a, b) => scoreProductMatch(a) - scoreProductMatch(b));
        }

        for (const prod of products) {
          seedProductCacheEntry(prod);
        }

        return {
          value: { products, total: count ?? products.length },
          cacheable: true,
        };
      } catch (err) {
        console.error('Failed to fetch products from Supabase:', err);
        return { value: { products: [], total: 0 }, cacheable: false };
      }
    });
  },

  // Fetch single product by slug
  async getProductBySlug(slug: string): Promise<Product | null> {
    if (!isSupabaseConfigured || !slug) return null;

    return withCache(`product:${slug}`, STOREFRONT_CACHE_TTL_MS, async () => {
      try {
        const { data, error } = await supabase
          .from('products')
          .select(
            `
          ${PUBLIC_PRODUCT_COLUMNS},
          categories:category_id (id, name, slug),
          product_media (id, url, alt_text, title, display_order, is_primary, variant_id),
          product_variants (id, variant_name, color_name, color_hex, size, sku, stock_quantity, price_adjustment_inr, is_active)
        `
          )
          .eq('slug', slug)
          .maybeSingle();

        if (error || !data) {
          return { value: null, cacheable: false };
        }

        return {
          value: mapDatabaseToProduct(data, data.product_media || [], data.product_variants || []),
          cacheable: true,
        };
      } catch (err) {
        console.error(`Failed to fetch product ${slug} from Supabase:`, err);
        return { value: null, cacheable: false };
      }
    });
  },

  // Fetch latest catalog product records by IDs (for live cart/wishlist price and stock sync)
  async getProductsByIds(productIds: string[]): Promise<Product[]> {
    const cleanIds = Array.from(new Set(productIds.filter((id) => Boolean(id))));
    if (!isSupabaseConfigured || cleanIds.length === 0) return [];
    try {
      const { data, error } = await supabase
        .from('products')
        .select(
          `
          ${PUBLIC_PRODUCT_COLUMNS},
          categories:category_id (id, name, slug),
          product_media (id, url, alt_text, title, display_order, is_primary, variant_id),
          product_variants (id, variant_name, color_name, color_hex, size, sku, stock_quantity, price_adjustment_inr, is_active)
        `
        )
        .in('id', cleanIds);
      if (error || !data) return [];
      const mapped = data.map((row: any) =>
        mapDatabaseToProduct(row, row.product_media || [], row.product_variants || [])
      );
      for (const prod of mapped) {
        seedProductCacheEntry(prod);
      }
      return mapped;
    } catch (err) {
      console.error('Failed to refresh products by IDs:', err);
      return [];
    }
  },

  // Fetch related active products from the database
  async getRelatedProducts(categorySlug: string, excludeProductId: string, limit: number = 4): Promise<Product[]> {
    if (!isSupabaseConfigured) return [];

    return withCache(
      `related:${categorySlug || 'all'}:${excludeProductId}:${limit}`,
      STOREFRONT_CACHE_TTL_MS,
      async () => {
        try {
          const sameCategory =
            categorySlug && categorySlug !== 'all'
              ? await this.getProducts({ categorySlug, limit: limit + 2 })
              : { products: [], total: 0 };

          const picked: Product[] = sameCategory.products
            .filter((p) => p.id !== excludeProductId)
            .slice(0, limit);

          if (picked.length < limit) {
            const fallbackRes = await this.getProducts({ limit: limit + 6 });
            const pickedIds = new Set([excludeProductId, ...picked.map((p) => p.id)]);
            for (const candidate of fallbackRes.products) {
              if (!pickedIds.has(candidate.id)) {
                picked.push(candidate);
                pickedIds.add(candidate.id);
              }
              if (picked.length >= limit) break;
            }
          }

          return { value: picked.slice(0, limit), cacheable: true };
        } catch (err) {
          console.error('Failed to fetch related products:', err);
          return { value: [], cacheable: false };
        }
      }
    );
  },

  // Fetch showcase storefront categories with their child subcategories
  async getCategories(): Promise<Category[]> {
    if (!isSupabaseConfigured) return [];

    return withCache('categories:showcase', STOREFRONT_CACHE_TTL_MS, async () => {
      try {
        const rows = await fetchActiveCategoriesRaw();
        if (rows.length === 0) {
          return { value: [], cacheable: false };
        }

        const showcaseRows = rows
          .filter(
            (cat) =>
              cat.parent_id === null ||
              cat.slug === 'kurtis' ||
              cat.slug === 'festive'
          )
          .sort((a, b) => (a.display_order ?? 99) - (b.display_order ?? 99));

        const mapped = showcaseRows.map((cat) => ({
          id: cat.id,
          name: cat.name,
          slug: cat.slug,
          description: cat.description || undefined,
          parentId: cat.parent_id,
          displayOrder: cat.display_order ?? 99,
          imageUrl: cat.image_url || '',
          filterKeywords: cat.filter_keywords || undefined,
          subcategories: rows
            .filter((s) => s.parent_id === cat.id)
            .sort((a, b) => (a.display_order ?? 99) - (b.display_order ?? 99))
            .map((s) => ({
              id: s.id,
              name: s.name,
              slug: s.slug,
              imageUrl: s.image_url || undefined,
              filterKeywords: s.filter_keywords || undefined,
            })),
        }));
        return { value: mapped, cacheable: true };
      } catch (err) {
        console.error('Failed to fetch categories from Supabase:', err);
        return { value: [], cacheable: false };
      }
    });
  },

  // Fetch single category and its active subcategories by slug
  async getCategoryBySlug(slug: string): Promise<Category | null> {
    if (!isSupabaseConfigured || !slug) return null;

    return withCache(`category:${slug}`, STOREFRONT_CACHE_TTL_MS, async () => {
      try {
        const rows = await fetchActiveCategoriesRaw();
        if (rows.length === 0) return { value: null, cacheable: false };
        const target = rows.find((c) => c.slug === slug);
        if (!target) return { value: null, cacheable: false };

        return {
          value: {
            id: target.id,
            name: target.name,
            slug: target.slug,
            description: target.description || undefined,
            parentId: target.parent_id,
            displayOrder: target.display_order ?? 99,
            imageUrl: target.image_url || '',
            filterKeywords: target.filter_keywords || undefined,
            subcategories: rows
              .filter((s) => s.parent_id === target.id)
              .sort((a, b) => (a.display_order ?? 99) - (b.display_order ?? 99))
              .map((s) => ({
                id: s.id,
                name: s.name,
                slug: s.slug,
                imageUrl: s.image_url || undefined,
                filterKeywords: s.filter_keywords || undefined,
              })),
          },
          cacheable: true,
        };
      } catch (err) {
        console.error(`Failed to fetch category ${slug}:`, err);
        return { value: null, cacheable: false };
      }
    });
  },

  // Fetch active banners dynamically
  async getBanners(type: string = 'hero'): Promise<any[]> {
    if (!isSupabaseConfigured) return [];
    return withCache(`banners:${type}`, STOREFRONT_CACHE_TTL_MS, async () => {
      try {
        const { data, error } = await supabase
          .from('banners')
          .select('*')
          .eq('banner_type', type)
          .eq('is_active', true)
          .order('display_order', { ascending: true });
        if (error) throw error;
        return { value: data || [], cacheable: true };
      } catch (err) {
        console.error('Failed to fetch banners:', err);
        return { value: [], cacheable: false };
      }
    });
  },

  // Fetch homepage/storefront trust & service benefits dynamically
  async getServiceBenefits(): Promise<ServiceBenefit[]> {
    if (!isSupabaseConfigured) return [];
    return withCache('service_benefits', STOREFRONT_CACHE_TTL_MS, async () => {
      try {
        const { data, error } = await supabase
          .from('service_benefits')
          .select('*')
          .eq('is_active', true)
          .order('display_order', { ascending: true });

        if (error || !data) return { value: [], cacheable: false };
        return {
          value: data.map((row) => ({
            id: row.id,
            iconName: row.icon_name,
            title: row.title,
            description: row.description,
            displayOrder: row.display_order ?? 0,
          })),
          cacheable: true,
        };
      } catch (err) {
        console.error('Failed to fetch service benefits:', err);
        return { value: [], cacheable: false };
      }
    });
  },

  // Fetch reviews visible to current viewer via RLS (approved + author's own pending reviews)
  async getProductReviews(productId: string, viewerId?: string | null): Promise<ProductReview[]> {
    if (!isSupabaseConfigured || !productId) return [];
    let resolvedViewerId = viewerId || null;
    if (!resolvedViewerId) {
      try {
        const { data } = await supabase.auth.getSession();
        resolvedViewerId = data?.session?.user?.id || null;
      } catch {
        resolvedViewerId = null;
      }
    }
    return withCache(
      `product_reviews:${productId}:${resolvedViewerId || 'anon'}`,
      REVIEWS_CACHE_TTL_MS,
      async () => {
      try {
        const { data, error } = await supabase
          .from('product_reviews')
          .select('*')
          .eq('product_id', productId)
          .order('created_at', { ascending: false });

        if (error || !data) return { value: [], cacheable: false };
        return {
          value: data.map((r) => ({
            id: r.id,
            productId: r.product_id,
            reviewerName: r.reviewer_name,
            rating: Number(r.rating),
            title: r.title || undefined,
            content: r.content || undefined,
            photos: r.photos || undefined,
            verifiedPurchase: Boolean(r.verified_purchase),
            status: r.status || 'approved',
            createdAt: r.created_at || '',
          })),
          cacheable: true,
        };
      } catch (err) {
        console.error('Failed to fetch product reviews:', err);
        return { value: [], cacheable: false };
      }
    });
  },

  // Submit a customer review (saved as 'pending' for admin moderation; verified if bought)
  async submitProductReview(input: {
    productId: string;
    userId: string;
    reviewerName: string;
    rating: number;
    title?: string;
    content?: string;
  }): Promise<ProductReview> {
    if (!isSupabaseConfigured) {
      throw new Error('Store database is not configured.');
    }

    let verifiedPurchase = false;
    try {
      const { data: userOrders } = await supabase
        .from('orders')
        .select('id, order_items(product_id)')
        .eq('user_id', input.userId)
        .neq('order_status', 'cancelled')
        .limit(50);

      verifiedPurchase = Boolean(
        (userOrders || []).some((ord: any) =>
          (ord.order_items || []).some((oi: any) => oi.product_id === input.productId)
        )
      );
    } catch {
      verifiedPurchase = false;
    }

    const safeRating = Math.min(5, Math.max(1, Math.round(input.rating || 5)));

    const { data, error } = await supabase
      .from('product_reviews')
      .insert({
        product_id: input.productId,
        user_id: input.userId,
        reviewer_name: input.reviewerName.trim(),
        rating: safeRating,
        title: input.title?.trim() || null,
        content: input.content?.trim() || null,
        verified_purchase: verifiedPurchase,
        status: 'pending',
      })
      .select()
      .single();

    if (error || !data) {
      throw new Error(error?.message || 'Unable to submit your review.');
    }

    invalidateStorefrontCache(`product_reviews:${input.productId}`);
    invalidateStorefrontCache('featured_reviews:');

    return {
      id: data.id,
      productId: data.product_id,
      reviewerName: data.reviewer_name,
      rating: Number(data.rating),
      title: data.title || undefined,
      content: data.content || undefined,
      photos: data.photos || undefined,
      verifiedPurchase: Boolean(data.verified_purchase),
      status: data.status || 'pending',
      createdAt: data.created_at || new Date().toISOString(),
    };
  },

  // Fetch public site settings (gracefully falling back to defaults if empty)
  async getSiteSettings(): Promise<SiteSettings> {
    if (!isSupabaseConfigured) return DEFAULT_SITE_SETTINGS;
    return withCache('site_settings', STOREFRONT_CACHE_TTL_MS, async () => {
      try {
        const { data, error } = await supabase
          .from('site_settings')
          .select('key, value');

        if (error || !data || data.length === 0) {
          return { value: DEFAULT_SITE_SETTINGS, cacheable: false };
        }

        const map = new Map<string, unknown>(data.map((row) => [row.key, row.value]));

        const str = (key: string, fallback: string, allowEmpty = false): string => {
          if (!map.has(key)) return fallback;
          const val = map.get(key);
          if (val === null || val === undefined) return fallback;
          const parsed = String(val).trim();
          if (!allowEmpty && parsed.length === 0) return fallback;
          return parsed;
        };

        const num = (key: string, fallback: number): number => {
          if (!map.has(key)) return fallback;
          const raw = map.get(key);
          const parsed = typeof raw === 'number' ? raw : Number(raw);
          return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : fallback;
        };

        const bool = (key: string, fallback: boolean): boolean => {
          if (!map.has(key)) return fallback;
          const raw = map.get(key);
          if (typeof raw === 'boolean') return raw;
          const normalized = String(raw ?? '').trim().toLowerCase();
          if (normalized === 'true') return true;
          if (normalized === 'false') return false;
          return fallback;
        };

        let announcementItems = DEFAULT_SITE_SETTINGS.announcementItems;
        const rawAnn = map.get('announcement_items');
        if (Array.isArray(rawAnn)) {
          const cleaned = rawAnn
            .map((item) => String(item).trim())
            .filter(Boolean);
          if (cleaned.length > 0) announcementItems = cleaned;
        }

        const rawDim = map.get('delhivery_default_dimensions') as any;
        const delhiveryDefaultDimensions =
          rawDim && typeof rawDim === 'object' && !Array.isArray(rawDim)
            ? {
                length: Math.max(1, Math.round(Number(rawDim.length) || 34)),
                breadth: Math.max(1, Math.round(Number(rawDim.breadth) || 26)),
                height: Math.max(1, Math.round(Number(rawDim.height) || 6)),
              }
            : DEFAULT_SITE_SETTINGS.delhiveryDefaultDimensions;

        const rawOriginPin = str('delhivery_origin_pincode', DEFAULT_SITE_SETTINGS.delhiveryOriginPincode);
        const delhiveryOriginPincode = /^\d{6}$/.test(rawOriginPin)
          ? rawOriginPin
          : DEFAULT_SITE_SETTINGS.delhiveryOriginPincode;

        const GENERIC_SOCIAL_PLACEHOLDERS = new Set([
          'https://instagram.com',
          'https://www.instagram.com',
          'https://facebook.com',
          'https://www.facebook.com',
          'https://youtube.com',
          'https://www.youtube.com',
        ]);

        const socialUrl = (key: string, fallback: string): string => {
          const raw = str(key, fallback, true);
          if (!raw) return fallback;
          if (GENERIC_SOCIAL_PLACEHOLDERS.has(raw.replace(/\/+$/, '').toLowerCase())) {
            return fallback;
          }
          return sanitizeSafeUrl(raw, fallback);
        };

        return {
          value: {
            storeName: str('store_name', DEFAULT_SITE_SETTINGS.storeName),
            supportEmail: str('support_email', DEFAULT_SITE_SETTINGS.supportEmail),
            conciergeEmail: str('concierge_email', DEFAULT_SITE_SETTINGS.conciergeEmail),
            supportPhone: str('support_phone', DEFAULT_SITE_SETTINGS.supportPhone, true),
            storeAddress: str('store_address', DEFAULT_SITE_SETTINGS.storeAddress),
            storeCityStatePin: str('store_city_state_pin', DEFAULT_SITE_SETTINGS.storeCityStatePin),
            studioHours: str('studio_hours', DEFAULT_SITE_SETTINGS.studioHours),
            freeShippingThreshold: num('free_shipping_threshold', DEFAULT_SITE_SETTINGS.freeShippingThreshold),
            standardShippingFee: num('standard_shipping_fee', DEFAULT_SITE_SETTINGS.standardShippingFee),
            expressShippingFee: num('express_shipping_fee', DEFAULT_SITE_SETTINGS.expressShippingFee),
            codEnabled: bool('cod_enabled', DEFAULT_SITE_SETTINGS.codEnabled),
            announcementItems,
            instagramUrl: socialUrl('instagram_url', DEFAULT_SITE_SETTINGS.instagramUrl),
            facebookUrl: socialUrl('facebook_url', DEFAULT_SITE_SETTINGS.facebookUrl),
            youtubeUrl: socialUrl('youtube_url', DEFAULT_SITE_SETTINGS.youtubeUrl),
            googleUrl: socialUrl('google_url', DEFAULT_SITE_SETTINGS.googleUrl),
            footerCopyright: str('footer_copyright', DEFAULT_SITE_SETTINGS.footerCopyright),
            productTypes: normalizeProductTypes(map.get('product_types')),
            exploreCategoriesConfig: normalizeExploreCategoriesConfig(map.get('explore_categories_config')),
            collectionFiltersConfig: normalizeCollectionFiltersConfig(map.get('collection_filters_config')),
            founderSectionConfig: normalizeFounderSectionConfig(map.get('founder_section_config')),
            subpageHeroes: normalizeSubpageHeroes(map.get('subpage_heroes_config')),
            delhiveryEnabled: bool('delhivery_enabled', DEFAULT_SITE_SETTINGS.delhiveryEnabled),
            delhiveryPickupLocation: str(
              'delhivery_pickup_location',
              DEFAULT_SITE_SETTINGS.delhiveryPickupLocation
            ),
            delhiveryOriginPincode,
            delhiveryAutoManifest: bool(
              'delhivery_auto_manifest',
              DEFAULT_SITE_SETTINGS.delhiveryAutoManifest
            ),
            delhiveryDefaultWeightGrams: Math.max(
              50,
              num('delhivery_default_weight_grams', DEFAULT_SITE_SETTINGS.delhiveryDefaultWeightGrams)
            ),
            delhiveryDefaultDimensions,
            delhiverySellerGst: str('delhivery_seller_gst', DEFAULT_SITE_SETTINGS.delhiverySellerGst, true),
          },
          cacheable: true,
        };
      } catch (err) {
        console.error('Failed to fetch site settings:', err);
        return { value: DEFAULT_SITE_SETTINGS, cacheable: false };
      }
    });
  },

  // Fetch top approved customer reviews for homepage testimonials
  async getFeaturedReviews(limit: number = 3): Promise<ProductReview[]> {
    if (!isSupabaseConfigured) return [];
    return withCache(`featured_reviews:${limit}`, STOREFRONT_CACHE_TTL_MS, async () => {
      try {
        const { data, error } = await supabase
          .from('product_reviews')
          .select('*')
          .eq('status', 'approved')
          .order('rating', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(limit);

        if (error || !data) return { value: [], cacheable: false };
        return {
          value: data.map((r) => ({
            id: r.id,
            productId: r.product_id,
            reviewerName: r.reviewer_name,
            rating: Number(r.rating),
            title: r.title || undefined,
            content: r.content || undefined,
            photos: r.photos || undefined,
            verifiedPurchase: Boolean(r.verified_purchase),
            status: r.status || 'approved',
            createdAt: r.created_at || '',
          })),
          cacheable: true,
        };
      } catch (err) {
        console.error('Failed to fetch featured reviews:', err);
        return { value: [], cacheable: false };
      }
    });
  },
};
