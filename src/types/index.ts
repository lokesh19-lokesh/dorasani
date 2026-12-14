export interface ProductSizeOption {
  size: string;
  price: number;
  mrp: number;
  stock?: number;
  sku?: string;
}

export interface ProductColorVariant {
  id?: string;
  name: string;
  hex: string;
  image?: string;
  images?: string[];
  swatchImage?: string;
  sku?: string;
  stock?: number;
  priceAdjustment?: number;
}

export interface Product {
  id: string;
  slug: string;
  title: string;
  subtitle?: string;
  description: string;
  price: number;
  mrp: number;
  discountPercent?: number;
  category: string;
  categorySlug: string;
  subCategory?: string;
  productType?: string;
  fabric: string;
  occasion: string;
  weave?: string;
  careInstructions?: string;
  blouseIncluded?: boolean;
  length?: string;
  rating: number;
  reviewsCount: number;
  soldCount?: number;
  isNew?: boolean;
  isBestseller?: boolean;
  isFestive?: boolean;
  isFeatured?: boolean;
  inStock: boolean;
  stock?: number;
  sku?: string;
  tags?: string[];
  sizes?: string[];
  sizeVariants?: ProductSizeOption[];
  kidsSizeChartStyle?: 'midi_frock' | 'full_frock' | 'crop_top_skirt' | 'normal_top_skirt';
  primaryImage: string;
  images: string[];
  colors: ProductColorVariant[];
}

export function getColorVariant(
  product: Product | null | undefined,
  selectedColor?: string | null
): ProductColorVariant | undefined {
  if (!product || !Array.isArray(product.colors) || product.colors.length === 0) {
    return undefined;
  }
  const normalized = (selectedColor || '').trim().toLowerCase();
  if (!normalized) return product.colors[0];
  return (
    product.colors.find((c) => c.name.trim().toLowerCase() === normalized) || product.colors[0]
  );
}

export function getColorImage(
  product: Product | null | undefined,
  selectedColor?: string | null
): string {
  if (!product) return '';
  const variant = getColorVariant(product, selectedColor);
  if (variant?.image || variant?.images?.[0] || variant?.swatchImage) {
    return variant.image || variant.images?.[0] || variant.swatchImage!;
  }
  if (variant && Array.isArray(product.colors) && Array.isArray(product.images)) {
    const idx = product.colors.findIndex(
      (c) => c.name.trim().toLowerCase() === variant.name.trim().toLowerCase()
    );
    if (idx >= 0 && product.images[idx]) {
      return product.images[idx];
    }
  }
  return product.primaryImage;
}

export function getColorSwatchImage(
  product: Product | null | undefined,
  colorVariant?: ProductColorVariant | null,
  colorIndex?: number
): string {
  if (colorVariant?.swatchImage) return colorVariant.swatchImage;
  if (colorVariant?.image) return colorVariant.image;
  if (colorVariant?.images?.[0]) return colorVariant.images[0];
  if (!product) return '';
  const idx =
    typeof colorIndex === 'number'
      ? colorIndex
      : colorVariant && Array.isArray(product.colors)
      ? product.colors.findIndex(
          (c) => c.name.trim().toLowerCase() === colorVariant.name.trim().toLowerCase()
        )
      : -1;
  if (idx >= 0 && Array.isArray(product.images) && product.images[idx]) {
    return product.images[idx];
  }
  if ((product.colors?.length || 0) <= 1) {
    return product.primaryImage || '';
  }
  return '';
}

export function getSizeVariant(
  product: Product | null | undefined,
  selectedSize?: string | null
): ProductSizeOption | undefined {
  if (!product || !Array.isArray(product.sizeVariants) || product.sizeVariants.length === 0) {
    return undefined;
  }
  const normalized = (selectedSize || '').trim().toLowerCase();
  if (!normalized) return product.sizeVariants[0];
  return (
    product.sizeVariants.find((s) => s.size.trim().toLowerCase() === normalized) ||
    product.sizeVariants[0]
  );
}

export function resolveCartItemUnitPrice(
  product: Product | null | undefined,
  colorName?: string | null,
  sizeName?: string | null
): number {
  if (!product) return 0;
  let base = Number(product.price || 0);
  const cleanSize = (sizeName || '').trim();
  if (cleanSize && cleanSize.toLowerCase() !== 'free size' && Array.isArray(product.sizeVariants) && product.sizeVariants.length > 0) {
    const sizeVar = product.sizeVariants.find(
      (s) => s.size.trim().toLowerCase() === cleanSize.toLowerCase()
    );
    if (sizeVar && Number.isFinite(sizeVar.price) && sizeVar.price > 0) {
      base = sizeVar.price;
    }
  }
  const colorVar = getColorVariant(product, colorName);
  if (colorVar && Number.isFinite(colorVar.priceAdjustment)) {
    base = Math.max(0, base + Number(colorVar.priceAdjustment || 0));
  }
  return base;
}

export function resolveProductVariantStock(
  product: Product | null | undefined,
  colorName?: string | null,
  sizeName?: string | null
): number | undefined {
  if (!product) return undefined;

  const colorVar = getColorVariant(product, colorName);
  const colorStock =
    colorVar &&
    (!colorName || colorVar.name.trim().toLowerCase() === colorName.trim().toLowerCase())
      ? colorVar.stock
      : undefined;

  const isKidsWear =
    product.categorySlug === 'kids-wear' ||
    product.productType === 'kids_wear' ||
    /kid/i.test(product.categorySlug) ||
    /kids/i.test(product.category) ||
    /pattu\s*pavadai/i.test(product.title);

  let sizeStock: number | undefined;
  if (isKidsWear && sizeName) {
    const sizeVar = getSizeVariant(product, sizeName);
    if (sizeVar && sizeVar.size.trim().toLowerCase() === sizeName.trim().toLowerCase()) {
      sizeStock = sizeVar.stock;
    }
  }

  if (colorStock !== undefined && sizeStock !== undefined) {
    return Math.min(colorStock, sizeStock);
  }
  if (colorStock !== undefined) return colorStock;
  if (sizeStock !== undefined) return sizeStock;
  return product.stock;
}

export function getProductPriceRange(product: Product | null | undefined): {
  minPrice: number;
  maxPrice: number;
  hasPriceRange: boolean;
} {
  if (!product) return { minPrice: 0, maxPrice: 0, hasPriceRange: false };
  if (Array.isArray(product.sizeVariants) && product.sizeVariants.length > 1) {
    const validPrices = product.sizeVariants
      .map((s) => s.price)
      .filter((p) => typeof p === 'number' && Number.isFinite(p) && p > 0);
    if (validPrices.length > 1) {
      const minPrice = Math.min(...validPrices);
      const maxPrice = Math.max(...validPrices);
      return {
        minPrice,
        maxPrice,
        hasPriceRange: minPrice !== maxPrice,
      };
    }
  }
  return { minPrice: product.price, maxPrice: product.price, hasPriceRange: false };
}

export const LOW_STOCK_THRESHOLD = 3;

export interface StockStatusMeta {
  qty: number;
  isOutOfStock: boolean;
  isLowStock: boolean;
  shortageCount: number;
  adminStatusLabel: string;
  adminShortMessage: string;
  storefrontBadge: string | null;
  storefrontDetailMessage: string;
}

export function getStockStatusMeta(
  stock: number | undefined | null,
  status?: string | null
): StockStatusMeta {
  const safeQty = Math.max(0, Math.round(Number(stock ?? 0) || 0));
  const isOut = status === 'out_of_stock' || safeQty <= 0;

  if (isOut) {
    return {
      qty: safeQty,
      isOutOfStock: true,
      isLowStock: false,
      shortageCount: LOW_STOCK_THRESHOLD,
      adminStatusLabel: 'Out of Stock',
      adminShortMessage:
        'Out of Stock (0 quantity) — automatically marked as Out of Stock',
      storefrontBadge: 'OUT OF STOCK',
      storefrontDetailMessage: 'Currently Out of Stock',
    };
  }

  if (safeQty < LOW_STOCK_THRESHOLD) {
    const shortageCount = LOW_STOCK_THRESHOLD - safeQty;
    const unitWord = safeQty === 1 ? 'unit' : 'units';
    return {
      qty: safeQty,
      isOutOfStock: false,
      isLowStock: true,
      shortageCount,
      adminStatusLabel: `Low Stock (${shortageCount} less)`,
      adminShortMessage: `Low Stock: ${safeQty} ${unitWord} available (${shortageCount} quantity less than minimum ${LOW_STOCK_THRESHOLD})`,
      storefrontBadge: `ONLY ${safeQty} LEFT`,
      storefrontDetailMessage: `Low Stock — Only ${safeQty} left (${shortageCount} less than ${LOW_STOCK_THRESHOLD})`,
    };
  }

  return {
    qty: safeQty,
    isOutOfStock: false,
    isLowStock: false,
    shortageCount: 0,
    adminStatusLabel: 'Healthy',
    adminShortMessage: `In Stock (${safeQty} units available)`,
    storefrontBadge: null,
    storefrontDetailMessage: `In Stock (${safeQty} ready to ship)`,
  };
}

export interface ProductTypeOption {
  value: string;
  label: string;
}

export const DEFAULT_PRODUCT_TYPES: ProductTypeOption[] = [
  { value: 'saree', label: 'Saree' },
  { value: 'lehenga', label: 'Lehenga' },
  { value: 'ethnic_wear', label: 'Ethnic Wear / Salwar / Anarkali' },
  { value: 'kurti', label: 'Kurti / Tunic' },
  { value: 'dress', label: 'Ethnic Dress' },
  { value: 'kids_wear', label: 'Kids Wear' },
  { value: 'fabric', label: 'Blouse / Fabric' },
];

export function formatProductTypeValue(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/(^_|_$)/g, '');
}

export function normalizeProductTypes(raw: unknown): ProductTypeOption[] {
  if (!Array.isArray(raw)) {
    return DEFAULT_PRODUCT_TYPES.map((t) => ({ ...t }));
  }

  const out: ProductTypeOption[] = [];
  const seen = new Set<string>();

  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const label = typeof obj.label === 'string' ? obj.label.trim() : '';
    const rawVal = typeof obj.value === 'string' ? obj.value.trim() : '';
    const value = formatProductTypeValue(rawVal || label);
    if (!value || !label || seen.has(value)) continue;
    seen.add(value);
    out.push({ value, label });
  }

  return out.length > 0 ? out : DEFAULT_PRODUCT_TYPES.map((t) => ({ ...t }));
}

export function getProductTypeLabel(
  value?: string | null,
  typesList: ProductTypeOption[] = DEFAULT_PRODUCT_TYPES
): string {
  const clean = String(value || '').trim();
  if (!clean) return 'Saree';
  const hit = typesList.find((t) => t.value.toLowerCase() === clean.toLowerCase());
  if (hit) return hit.label;
  return clean
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description?: string;
  parentId?: string | null;
  displayOrder?: number;
  imageUrl: string;
  filterKeywords?: string;
  productCount?: number;
  subcategories?: {
    id?: string;
    name: string;
    slug: string;
    imageUrl?: string;
    filterKeywords?: string;
  }[];
}

export interface ExploreCategoryOverride {
  enabled?: boolean;
  title?: string;
  showAllPill?: boolean;
  allPillLabel?: string;
}

export interface ExploreCategoriesConfig {
  enabled: boolean;
  title: string;
  showOnShopAll: boolean;
  showOnCollections: boolean;
  showOnNewArrivals: boolean;
  showOnBestsellers: boolean;
  showAllPill: boolean;
  allPillLabel: string;
  categoryOverrides: Record<string, ExploreCategoryOverride>;
}

export const DEFAULT_EXPLORE_CATEGORIES_CONFIG: ExploreCategoriesConfig = {
  enabled: true,
  title: 'Explore Categories',
  showOnShopAll: true,
  showOnCollections: true,
  showOnNewArrivals: true,
  showOnBestsellers: true,
  showAllPill: true,
  allPillLabel: 'All',
  categoryOverrides: {},
};

export type FilterGroupType =
  | 'price_range'
  | 'fabric'
  | 'occasion'
  | 'product_type'
  | 'weave'
  | 'color'
  | 'availability'
  | 'discount'
  | 'tag';

export interface FilterGroupConfig {
  id: string;
  type: FilterGroupType;
  label: string;
  enabled: boolean;
  displayOrder: number;
  optionSource: 'auto' | 'custom';
  customOptions: string[];
  hiddenOptions: string[];
  minPrice?: number;
  maxPrice?: number;
  step?: number;
}

export interface CategoryFilterGroupOverride {
  enabled?: boolean;
  label?: string;
  customOptions?: string[];
  minPrice?: number;
  maxPrice?: number;
}

export interface CategoryFilterOverride {
  enabled?: boolean;
  sidebarTitle?: string;
  disabledGroupIds?: string[];
  groupOverrides?: Record<string, CategoryFilterGroupOverride>;
}

export interface CollectionFiltersConfig {
  enabled: boolean;
  sidebarTitle: string;
  showClearAll: boolean;
  showSortDropdown: boolean;
  groups: FilterGroupConfig[];
  categoryOverrides: Record<string, CategoryFilterOverride>;
}

export const DEFAULT_FILTER_GROUPS: FilterGroupConfig[] = [
  {
    id: 'price',
    type: 'price_range',
    label: 'Price Range',
    enabled: true,
    displayOrder: 1,
    optionSource: 'auto',
    customOptions: [],
    hiddenOptions: [],
    minPrice: 500,
    maxPrice: 5000000,
    step: 500,
  },
  {
    id: 'fabric',
    type: 'fabric',
    label: 'Fabric',
    enabled: true,
    displayOrder: 2,
    optionSource: 'auto',
    customOptions: [],
    hiddenOptions: [],
  },
  {
    id: 'occasion',
    type: 'occasion',
    label: 'Occasion',
    enabled: true,
    displayOrder: 3,
    optionSource: 'auto',
    customOptions: [],
    hiddenOptions: [],
  },
  {
    id: 'product_type',
    type: 'product_type',
    label: 'Product Type',
    enabled: true,
    displayOrder: 4,
    optionSource: 'auto',
    customOptions: [],
    hiddenOptions: [],
  },
  {
    id: 'weave',
    type: 'weave',
    label: 'Weaving Style',
    enabled: false,
    displayOrder: 5,
    optionSource: 'auto',
    customOptions: [],
    hiddenOptions: [],
  },
  {
    id: 'color',
    type: 'color',
    label: 'Color',
    enabled: false,
    displayOrder: 6,
    optionSource: 'auto',
    customOptions: [],
    hiddenOptions: [],
  },
  {
    id: 'availability',
    type: 'availability',
    label: 'Availability',
    enabled: false,
    displayOrder: 7,
    optionSource: 'custom',
    customOptions: ['In Stock Only', 'New Arrivals', 'Bestsellers', 'Festive Edit'],
    hiddenOptions: [],
  },
  {
    id: 'discount',
    type: 'discount',
    label: 'Discount',
    enabled: false,
    displayOrder: 8,
    optionSource: 'custom',
    customOptions: ['10% or more', '20% or more', '30% or more'],
    hiddenOptions: [],
  },
];

export const DEFAULT_COLLECTION_FILTERS_CONFIG: CollectionFiltersConfig = {
  enabled: true,
  sidebarTitle: 'Filters',
  showClearAll: true,
  showSortDropdown: true,
  groups: DEFAULT_FILTER_GROUPS,
  categoryOverrides: {},
};

export interface CartItem {
  id: string;
  product: Product;
  selectedColor: string;
  selectedSize?: string;
  quantity: number;
  selected: boolean;
}

export interface WishlistItem {
  id: string;
  product: Product;
  addedAt: string;
}

export interface Address {
  id: string;
  addressType: 'Home' | 'Work' | 'Other';
  fullName: string;
  phone: string;
  streetAddress: string;
  landmark?: string;
  city: string;
  state: string;
  pincode: string;
  isDefault?: boolean;
}

export interface Coupon {
  id?: string;
  code: string;
  discountType?: 'percentage' | 'fixed';
  discountValue?: number;
  maxDiscountInr?: number | null;
  discountPercent?: number;
  flatDiscount?: number;
  minOrderValue: number;
  usageLimit?: number | null;
  usedCount?: number;
  endDate?: string | null;
  isActive?: boolean;
  description: string;
}

export interface ServiceBenefit {
  id: string;
  iconName: string;
  title: string;
  description: string;
  displayOrder: number;
}

export interface ProductReview {
  id: string;
  productId: string;
  reviewerName: string;
  rating: number;
  title?: string;
  content?: string;
  photos?: string[];
  verifiedPurchase: boolean;
  status?: string;
  createdAt: string;
}

export interface FounderSectionConfig {
  eyebrowTag: string;
  heading: string;
  imageUrl: string;
  imageAlt: string;
  roleLabel: string;
  name: string;
  credentials: string;
  pillar1Title: string;
  pillar1Description: string;
  pillar2Title: string;
  pillar2Description: string;
  storyParagraphs: string[];
  quote: string;
}

export interface SubpageHeroConfig {
  desktopImage: string;
  mobileImage: string;
  tag: string;
  title: string;
  subtitle: string;
  highlights: string[];
  textPosition: 'left' | 'right' | 'center';
}

export type SubpageHeroesMap = Record<string, SubpageHeroConfig>;

export interface SiteSettings {
  storeName: string;
  supportEmail: string;
  conciergeEmail: string;
  supportPhone: string;
  storeAddress: string;
  storeCityStatePin: string;
  studioHours: string;
  freeShippingThreshold: number;
  standardShippingFee: number;
  expressShippingFee: number;
  codEnabled: boolean;
  announcementItems: string[];
  instagramUrl: string;
  facebookUrl: string;
  youtubeUrl: string;
  googleUrl: string;
  footerCopyright: string;
  productTypes: ProductTypeOption[];
  exploreCategoriesConfig: ExploreCategoriesConfig;
  collectionFiltersConfig: CollectionFiltersConfig;
  founderSectionConfig: FounderSectionConfig;
  subpageHeroes: SubpageHeroesMap;
  delhiveryEnabled: boolean;
  delhiveryPickupLocation: string;
  delhiveryOriginPincode: string;
  delhiveryAutoManifest: boolean;
  delhiveryDefaultWeightGrams: number;
  delhiveryDefaultDimensions: DelhiveryPackageDimensions;
  delhiverySellerGst: string;
}

export interface DelhiveryPackageDimensions {
  length: number;
  breadth: number;
  height: number;
}

export interface ShipmentScan {
  scan: string;
  scanType?: string;
  statusCode?: string;
  location: string;
  instructions?: string;
  dateTime: string;
  formattedTime?: string;
}

export interface OrderShipment {
  id: string;
  orderId: string;
  courierPartner: string;
  trackingNumber: string;
  trackingUrl?: string;
  currentStatus: string;
  statusCode?: string;
  statusType?: string;
  currentLocation?: string;
  pickupLocation?: string;
  shippingMode?: 'Express' | 'Surface' | string;
  paymentMode?: 'Prepaid' | 'COD' | string;
  originCity?: string;
  destinationPincode?: string;
  packageWeightGrams?: number;
  packageDimensions?: DelhiveryPackageDimensions;
  pickupRequestId?: string;
  pickupScheduledDate?: string;
  pickupScheduledTime?: string;
  labelUrl?: string;
  estimatedDelivery?: string;
  actualDelivery?: string;
  lastSyncedAt?: string;
  cancelledAt?: string;
  cancellationReason?: string;
  scans: ShipmentScan[];
}

export interface DelhiveryServiceabilityResult {
  configured?: boolean;
  delhiveryEnabled?: boolean;
  fallback?: boolean;
  pincode: string;
  originPincode: string;
  serviceable: boolean;
  prepaid: boolean;
  cod: boolean;
  delhiveryCod?: boolean;
  storeCodEnabled?: boolean;
  pickup: boolean;
  isOda: boolean;
  city: string;
  stateCode: string;
  sortCode: string;
  remarks: string;
  expressTatDays: number;
  standardTatDays: number;
  expressEstimatedWindow: string | null;
  standardEstimatedWindow: string | null;
}

export interface DelhiveryRateQuote {
  zone: string | null;
  chargedWeightGrams: number;
  grossAmountInr: number;
  totalAmountInr: number;
  codChargeInr: number;
  fuelSurchargeInr: number;
  error?: string;
}

export function normalizeExploreCategoriesConfig(raw: unknown): ExploreCategoriesConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ...DEFAULT_EXPLORE_CATEGORIES_CONFIG,
      categoryOverrides: {},
    };
  }
  const obj = raw as Record<string, unknown>;
  const overridesRaw =
    obj.categoryOverrides && typeof obj.categoryOverrides === 'object' && !Array.isArray(obj.categoryOverrides)
      ? (obj.categoryOverrides as Record<string, any>)
      : {};
  const categoryOverrides: Record<string, ExploreCategoryOverride> = {};
  for (const [slug, val] of Object.entries(overridesRaw)) {
    if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
    const item = val as Record<string, unknown>;
    categoryOverrides[slug] = {
      enabled: typeof item.enabled === 'boolean' ? item.enabled : undefined,
      title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : undefined,
      showAllPill: typeof item.showAllPill === 'boolean' ? item.showAllPill : undefined,
      allPillLabel:
        typeof item.allPillLabel === 'string' && item.allPillLabel.trim()
          ? item.allPillLabel.trim()
          : undefined,
    };
  }

  return {
    enabled:
      typeof obj.enabled === 'boolean' ? obj.enabled : DEFAULT_EXPLORE_CATEGORIES_CONFIG.enabled,
    title:
      typeof obj.title === 'string' && obj.title.trim()
        ? obj.title.trim()
        : DEFAULT_EXPLORE_CATEGORIES_CONFIG.title,
    showOnShopAll:
      typeof obj.showOnShopAll === 'boolean'
        ? obj.showOnShopAll
        : DEFAULT_EXPLORE_CATEGORIES_CONFIG.showOnShopAll,
    showOnCollections:
      typeof obj.showOnCollections === 'boolean'
        ? obj.showOnCollections
        : DEFAULT_EXPLORE_CATEGORIES_CONFIG.showOnCollections,
    showOnNewArrivals:
      typeof obj.showOnNewArrivals === 'boolean'
        ? obj.showOnNewArrivals
        : DEFAULT_EXPLORE_CATEGORIES_CONFIG.showOnNewArrivals,
    showOnBestsellers:
      typeof obj.showOnBestsellers === 'boolean'
        ? obj.showOnBestsellers
        : DEFAULT_EXPLORE_CATEGORIES_CONFIG.showOnBestsellers,
    showAllPill:
      typeof obj.showAllPill === 'boolean'
        ? obj.showAllPill
        : DEFAULT_EXPLORE_CATEGORIES_CONFIG.showAllPill,
    allPillLabel:
      typeof obj.allPillLabel === 'string' && obj.allPillLabel.trim()
        ? obj.allPillLabel.trim()
        : DEFAULT_EXPLORE_CATEGORIES_CONFIG.allPillLabel,
    categoryOverrides,
  };
}

export function normalizeCollectionFiltersConfig(raw: unknown): CollectionFiltersConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ...DEFAULT_COLLECTION_FILTERS_CONFIG,
      groups: DEFAULT_FILTER_GROUPS.map((g) => ({
        ...g,
        customOptions: [...g.customOptions],
        hiddenOptions: [...g.hiddenOptions],
      })),
      categoryOverrides: {},
    };
  }
  const obj = raw as Record<string, unknown>;
  const rawGroups = Array.isArray(obj.groups) ? obj.groups : [];
  const validTypes = new Set<FilterGroupType>([
    'price_range',
    'fabric',
    'occasion',
    'product_type',
    'weave',
    'color',
    'availability',
    'discount',
    'tag',
  ]);

  const parsedGroups: FilterGroupConfig[] = [];
  const seenIds = new Set<string>();

  rawGroups.forEach((g, idx) => {
    if (!g || typeof g !== 'object' || Array.isArray(g)) return;
    const item = g as Record<string, unknown>;
    const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `group-${idx + 1}`;
    if (seenIds.has(id)) return;
    seenIds.add(id);

    const type = validTypes.has(item.type as FilterGroupType)
      ? (item.type as FilterGroupType)
      : 'tag';

    parsedGroups.push({
      id,
      type,
      label:
        typeof item.label === 'string' && item.label.trim()
          ? item.label.trim()
          : id.replace(/[-_]+/g, ' '),
      enabled: typeof item.enabled === 'boolean' ? item.enabled : true,
      displayOrder: Number.isFinite(Number(item.displayOrder))
        ? Number(item.displayOrder)
        : idx + 1,
      optionSource: item.optionSource === 'custom' ? 'custom' : 'auto',
      customOptions: Array.isArray(item.customOptions)
        ? item.customOptions.map((x) => String(x).trim()).filter(Boolean)
        : [],
      hiddenOptions: Array.isArray(item.hiddenOptions)
        ? item.hiddenOptions.map((x) => String(x).trim()).filter(Boolean)
        : [],
      ...(type === 'price_range'
        ? {
            minPrice:
              Number.isFinite(Number(item.minPrice)) && Number(item.minPrice) >= 0
                ? Math.round(Number(item.minPrice))
                : 500,
            maxPrice:
              Number.isFinite(Number(item.maxPrice)) && Number(item.maxPrice) >= 0
                ? Math.round(Number(item.maxPrice))
                : 0,
            step:
              Number.isFinite(Number(item.step)) && Number(item.step) > 0
                ? Math.round(Number(item.step))
                : 500,
          }
        : {}),
    });
  });

  // Backfill core default groups if missing (never remove custom tag groups)
  for (const def of DEFAULT_FILTER_GROUPS) {
    if (!seenIds.has(def.id)) {
      parsedGroups.push({
        ...def,
        customOptions: [...def.customOptions],
        hiddenOptions: [...def.hiddenOptions],
      });
    }
  }

  parsedGroups.sort((a, b) => a.displayOrder - b.displayOrder);

  const overridesRaw =
    obj.categoryOverrides && typeof obj.categoryOverrides === 'object' && !Array.isArray(obj.categoryOverrides)
      ? (obj.categoryOverrides as Record<string, any>)
      : {};
  const categoryOverrides: Record<string, CategoryFilterOverride> = {};
  for (const [slug, val] of Object.entries(overridesRaw)) {
    if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
    const item = val as Record<string, unknown>;
    const groupOverridesRaw =
      item.groupOverrides && typeof item.groupOverrides === 'object' && !Array.isArray(item.groupOverrides)
        ? (item.groupOverrides as Record<string, any>)
        : {};
    const groupOverrides: Record<string, CategoryFilterGroupOverride> = {};
    for (const [gid, gVal] of Object.entries(groupOverridesRaw)) {
      if (!gVal || typeof gVal !== 'object' || Array.isArray(gVal)) continue;
      const gItem = gVal as Record<string, unknown>;
      groupOverrides[gid] = {
        enabled: typeof gItem.enabled === 'boolean' ? gItem.enabled : undefined,
        label:
          typeof gItem.label === 'string' && gItem.label.trim() ? gItem.label.trim() : undefined,
        customOptions: Array.isArray(gItem.customOptions)
          ? gItem.customOptions.map((x) => String(x).trim()).filter(Boolean)
          : undefined,
        minPrice:
          gItem.minPrice !== undefined && Number.isFinite(Number(gItem.minPrice))
            ? Math.max(0, Math.round(Number(gItem.minPrice)))
            : undefined,
        maxPrice:
          gItem.maxPrice !== undefined && Number.isFinite(Number(gItem.maxPrice))
            ? Math.max(0, Math.round(Number(gItem.maxPrice)))
            : undefined,
      };
    }

    categoryOverrides[slug] = {
      enabled: typeof item.enabled === 'boolean' ? item.enabled : undefined,
      sidebarTitle:
        typeof item.sidebarTitle === 'string' && item.sidebarTitle.trim()
          ? item.sidebarTitle.trim()
          : undefined,
      disabledGroupIds: Array.isArray(item.disabledGroupIds)
        ? item.disabledGroupIds.map((x) => String(x))
        : [],
      groupOverrides,
    };
  }

  return {
    enabled:
      typeof obj.enabled === 'boolean' ? obj.enabled : DEFAULT_COLLECTION_FILTERS_CONFIG.enabled,
    sidebarTitle:
      typeof obj.sidebarTitle === 'string' && obj.sidebarTitle.trim()
        ? obj.sidebarTitle.trim()
        : DEFAULT_COLLECTION_FILTERS_CONFIG.sidebarTitle,
    showClearAll:
      typeof obj.showClearAll === 'boolean'
        ? obj.showClearAll
        : DEFAULT_COLLECTION_FILTERS_CONFIG.showClearAll,
    showSortDropdown:
      typeof obj.showSortDropdown === 'boolean'
        ? obj.showSortDropdown
        : DEFAULT_COLLECTION_FILTERS_CONFIG.showSortDropdown,
    groups: parsedGroups,
    categoryOverrides,
  };
}

export const DEFAULT_FOUNDER_SECTION_CONFIG: FounderSectionConfig = {
  eyebrowTag: 'Meet Our Founder',
  heading: 'The Heart Behind Dorasani Collections: Jyothi’s Journey',
  imageUrl: '/assets/jyothi.jpeg',
  imageAlt:
    'Jyothi, Founder of Dorasani Collections, wearing a traditional magenta and gold zari silk saree',
  roleLabel: 'Founder & Visionary',
  name: 'Jyothi',
  credentials: 'Engineer Turned Entrepreneur • 10+ Years in Textiles',
  pillar1Title: 'Affordability',
  pillar1Description: 'Elegant sarees & custom frocks at pocket-friendly prices',
  pillar2Title: 'Empowerment',
  pillar2Description: 'Training & dignified livelihoods for women',
  storyParagraphs: [
    'Every thread at Dorasani Collections carries a story of resilience, passion, and a dream woven with purpose. Behind this venture is our founder, Jyothi—an engineer turned entrepreneur whose journey from the corporate tech world to building a community-driven fashion brand is truly inspiring.',
    'Jyothi’s story began in the classrooms of Zilla Parishad High School, where she developed a strong foundation of discipline and determination. She went on to pursue her passion for science and engineering, graduating in Aeronautics from Pulla Reddy Institute of Technology. After her marriage, her drive to keep learning led her into the IT sector, where she trained in Software Testing, became a Certified Automation Engineer, and worked at Syntel for nearly a year.',
    'However, life took a beautiful turn when she was blessed with her first baby boy. Stepping away from her corporate career to embrace motherhood, Jyothi discovered a new calling—one that allowed her to channel her creativity, business acumen, and desire to make a meaningful difference. Over the past 10 years, she has poured her heart into successfully running Bhavani Matching Center, a trusted local destination offering everything from fabrics, jewelry, bangles, and cosmetics to tailoring materials at both retail and wholesale prices. A decade of listening to women’s fashion needs gave her deep insight into quality, affordability, and style.',
    'Dorasani Collections is the next chapter of that dream. Built on two core pillars—affordability and empowerment—Jyothi envisioned a space where every woman can enjoy elegant, budget-friendly sarees without compromising on quality. Understanding modern tastes, she is also expanding the brand to transform beautiful sarees into custom, designer-style frocks at pocket-friendly prices.',
    'More than just a business, Dorasani Collections is Jyothi’s way of giving back. Her mission is to recruit and train women who are looking to support their families, giving them dignified livelihood opportunities and a space to grow.',
  ],
  quote:
    '“When you shop at Dorasani Collections, you aren’t just buying a saree or a custom outfit—you are supporting a mother’s dream, a decade of textile expertise, and a growing community of empowered women.”',
};

export const SUBPAGE_HERO_LABELS: Record<string, { label: string; path: string }> = {
  shop: { label: 'Shop All', path: '/shop' },
  sarees: { label: 'Sarees', path: '/collections/sarees' },
  'ethnic-wear': { label: 'Ethnic Wear', path: '/collections/ethnic-wear' },
  kurtis: { label: 'Kurthis', path: '/collections/kurtis' },
  lehengas: { label: 'Lehengas', path: '/collections/lehengas' },
  'kids-wear': { label: 'Kids Wear', path: '/collections/kids-wear' },
  festive: { label: 'Festive Collection', path: '/collections/festive' },
  'new-arrivals': { label: 'New Arrivals', path: '/collections/new-arrivals' },
  bestsellers: { label: 'Bestsellers', path: '/collections/bestsellers' },
  heritage: { label: 'Mythology & Heritage', path: '/heritage' },
};

export const DEFAULT_SUBPAGE_HEROES: SubpageHeroesMap = {
  shop: {
    desktopImage: '/assets/hero/subpageshero/ShopAllhero.png',
    mobileImage: '/assets/hero/subpageshero/ShopAllheromobile.png',
    tag: 'Royal Heritage Edit',
    title: 'All Collections',
    subtitle:
      'Discover timeless South Indian fashion — pure silks, lehengas and festive ensembles designed for today.',
    highlights: ['Hereditary Looms', 'Certified Pure Silks', 'Heirloom Craftsmanship'],
    textPosition: 'left',
  },
  sarees: {
    desktopImage: '/assets/hero/subpageshero/sareesdesktop.png',
    mobileImage: '/assets/hero/subpageshero/sareesmobile.png',
    tag: 'A Symbol of Tradition',
    title: 'Dorasani Sarees',
    subtitle:
      'Inspired by timeless elegance and rooted in deep-seated values, Dorasani Sarees brings you authentic weaves, festive lehengas, and custom tailoring essentials. We treat every customer with the care of family and the assurance of uncompromising quality.',
    highlights: ['Authentic Handloom Weaves', 'Uncompromising Quality', 'Family Trust & Care'],
    textPosition: 'left',
  },
  'ethnic-wear': {
    desktopImage: '/assets/hero/subpageshero/ethnic-weardesktop.png',
    mobileImage: '/assets/hero/subpageshero/ethnic-wearmobile.png',
    tag: 'Regal Silhouettes',
    title: 'Elegance in Every Tradition',
    subtitle:
      'Gracefully tailored kurtas, floor-sweeping anarkalis and fusion sets designed for festivals, poojas and celebrations.',
    highlights: ['Artisan Hand-Embroidery', 'Pure Breathable Fabrics', 'Regal Drapes & Cuts'],
    textPosition: 'left',
  },
  kurtis: {
    desktopImage: '/assets/hero/subpageshero/ethnic-weardesktop.png',
    mobileImage: '/assets/hero/subpageshero/ethnic-wearmobile.png',
    tag: 'Contemporary Grace',
    title: 'Kurthis & Tunic Sets',
    subtitle:
      'Exquisitely tailored silk, chanderi, and organza kurthis adorned with delicate zari embroidery, paired for modern festive poise.',
    highlights: ['Fine Zari Detailing', 'Pure Chanderi & Raw Silk', 'Modern Festive Drapes'],
    textPosition: 'left',
  },
  lehengas: {
    desktopImage: '/assets/hero/subpageshero/lehengasdesktop.png',
    mobileImage: '/assets/hero/subpageshero/lehengasmobile.png',
    tag: 'Royal Silhouettes',
    title: 'The Lehengas Collection',
    subtitle:
      'Grand volumetric silhouettes, heavy temple zari borders and intricate handwork tailored for weddings and milestones.',
    highlights: ['Voluminous Flares', 'Intricate Zardozi Work', 'Heirloom Keepsakes'],
    textPosition: 'left',
  },
  'kids-wear': {
    desktopImage: '/assets/hero/subpageshero/lehengasdesktop.png',
    mobileImage: '/assets/hero/subpageshero/lehengasmobile.png',
    tag: 'Little Royals',
    title: 'Heritage Kids Wear',
    subtitle:
      "Adorable pure pattu pavadais, heritage silk lehengas, and miniature royal festive ensembles crafted for life's precious auspicious moments.",
    highlights: ['Gentle Pure Silk Fabrics', 'Handloom Pattu Pavadai', 'Auspicious Festive Colors'],
    textPosition: 'left',
  },
  festive: {
    desktopImage: '/assets/hero/subpageshero/festivedesktop.png',
    mobileImage: '/assets/hero/subpageshero/festivemobile.png',
    tag: 'Celebration Edit',
    title: 'Celebrate Every Sacred Moment',
    subtitle:
      'Auspicious temple hues, glowing zari weaves and heirloom silks curated for Diwali, Pongal and sacred celebrations.',
    highlights: ['Auspicious Temple Colors', 'Handloom Pure Zari', 'Limited Festive Drops'],
    textPosition: 'left',
  },
  'new-arrivals': {
    desktopImage: '/assets/hero/subpageshero/new-arrivalsdesktop.png',
    mobileImage: '/assets/hero/subpageshero/new-arrivalsmobile.png',
    tag: 'Fresh Loom Drops',
    title: 'New Arrivals',
    subtitle:
      'Fresh styles, timeless traditions. Explore the newest handpicked heirloom weaves, pastel palettes and temple classics.',
    highlights: ['Latest Weave Drops', 'Contemporary South Indian Styles', 'Limited Yardage'],
    textPosition: 'left',
  },
  bestsellers: {
    desktopImage: '/assets/hero/subpageshero/bestsellersdesktop.png',
    mobileImage: '/assets/hero/subpageshero/bestsellersmobile.png',
    tag: 'Most Cherished',
    title: 'Our Bestsellers',
    subtitle:
      'Timeless favourites, loved by many. Explore our most popular collections, chosen for their exceptional beauty, quality and elegance.',
    highlights: [
      '5-Star Patron Rating',
      'Signature DORASANI Weaves',
      'Restocked on Popular Demand',
    ],
    textPosition: 'left',
  },
  heritage: {
    desktopImage: '/assets/hero/subpageshero/heritagedesktop.png',
    mobileImage: '/assets/hero/subpageshero/heritagemobile.png',
    tag: 'Our Sacred Roots',
    title: 'Mythology & Heritage',
    subtitle:
      'At DORASANI, every weave carries a story — inspired by divine heritage, Dravidian temple art and the living traditions of South Indian artisans.',
    highlights: ['Temple Architecture Motifs', 'Living Handloom Traditions', 'Generations of Grace'],
    textPosition: 'right',
  },
};

export function normalizeFounderSectionConfig(raw: unknown): FounderSectionConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ...DEFAULT_FOUNDER_SECTION_CONFIG,
      storyParagraphs: [...DEFAULT_FOUNDER_SECTION_CONFIG.storyParagraphs],
    };
  }
  const obj = raw as Record<string, unknown>;
  const pick = (key: keyof FounderSectionConfig, fallback: string): string => {
    const val = obj[key];
    return typeof val === 'string' && val.trim() ? val.trim() : fallback;
  };
  const rawParagraphs = Array.isArray(obj.storyParagraphs)
    ? obj.storyParagraphs.map((p) => String(p || '').trim()).filter(Boolean)
    : [];
  return {
    eyebrowTag: pick('eyebrowTag', DEFAULT_FOUNDER_SECTION_CONFIG.eyebrowTag),
    heading: pick('heading', DEFAULT_FOUNDER_SECTION_CONFIG.heading),
    imageUrl: pick('imageUrl', DEFAULT_FOUNDER_SECTION_CONFIG.imageUrl),
    imageAlt: pick('imageAlt', DEFAULT_FOUNDER_SECTION_CONFIG.imageAlt),
    roleLabel: pick('roleLabel', DEFAULT_FOUNDER_SECTION_CONFIG.roleLabel),
    name: pick('name', DEFAULT_FOUNDER_SECTION_CONFIG.name),
    credentials: pick('credentials', DEFAULT_FOUNDER_SECTION_CONFIG.credentials),
    pillar1Title: pick('pillar1Title', DEFAULT_FOUNDER_SECTION_CONFIG.pillar1Title),
    pillar1Description: pick(
      'pillar1Description',
      DEFAULT_FOUNDER_SECTION_CONFIG.pillar1Description
    ),
    pillar2Title: pick('pillar2Title', DEFAULT_FOUNDER_SECTION_CONFIG.pillar2Title),
    pillar2Description: pick(
      'pillar2Description',
      DEFAULT_FOUNDER_SECTION_CONFIG.pillar2Description
    ),
    storyParagraphs:
      rawParagraphs.length > 0
        ? rawParagraphs
        : [...DEFAULT_FOUNDER_SECTION_CONFIG.storyParagraphs],
    quote: pick('quote', DEFAULT_FOUNDER_SECTION_CONFIG.quote),
  };
}

export function normalizeSubpageHeroes(raw: unknown): SubpageHeroesMap {
  const result: SubpageHeroesMap = {};
  for (const [key, def] of Object.entries(DEFAULT_SUBPAGE_HEROES)) {
    result[key] = { ...def, highlights: [...def.highlights] };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return result;
  }
  const obj = raw as Record<string, unknown>;
  for (const [slug, val] of Object.entries(obj)) {
    if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
    const item = val as Record<string, unknown>;
    const def = DEFAULT_SUBPAGE_HEROES[slug] || DEFAULT_SUBPAGE_HEROES.shop;
    const desktopImage =
      typeof item.desktopImage === 'string' && item.desktopImage.trim()
        ? item.desktopImage.trim()
        : def.desktopImage;
    const mobileImage =
      typeof item.mobileImage === 'string' && item.mobileImage.trim()
        ? item.mobileImage.trim()
        : typeof item.desktopImage === 'string' && item.desktopImage.trim()
        ? item.desktopImage.trim()
        : def.mobileImage;
    const pos = item.textPosition;
    const textPosition: 'left' | 'right' | 'center' =
      pos === 'left' || pos === 'right' || pos === 'center' ? pos : def.textPosition;
    const highlights = Array.isArray(item.highlights)
      ? item.highlights.map((h) => String(h || '').trim()).filter(Boolean)
      : [...def.highlights];
    result[slug] = {
      desktopImage,
      mobileImage,
      tag: typeof item.tag === 'string' && item.tag.trim() ? item.tag.trim() : def.tag,
      title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : def.title,
      subtitle:
        typeof item.subtitle === 'string' && item.subtitle.trim()
          ? item.subtitle.trim()
          : def.subtitle,
      highlights,
      textPosition,
    };
  }
  return result;
}

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  storeName: 'Dorasani Sarees',
  supportEmail: 'dorasanisarees@gmail.com',
  conciergeEmail: 'dorasanisarees@gmail.com',
  supportPhone: '+91 7780673360',
  storeAddress:
    'Plot No 7-13/1/A, Bhagyalaxmi Colony, Shapur Road, Quthbullapur (M), Medchal Dist (Landmark: Opposite Maxx Cycle Shop and beside new KFC)',
  storeCityStatePin: 'Hyderabad, Telangana - 500067',
  studioHours: 'Monday – Sunday: 10:30 AM – 9:00 PM IST',
  freeShippingThreshold: 1999,
  standardShippingFee: 99,
  expressShippingFee: 199,
  codEnabled: false,
  announcementItems: [
    'Free Shipping Above ₹{threshold}',
    'Easy Returns',
    'Authentic Handloom',
    'Customer Support',
  ],
  instagramUrl: 'https://www.instagram.com/dorasani.a_symbol_of_tradition/?hl=en',
  facebookUrl: '',
  youtubeUrl: 'https://youtube.com/@ala-dorasanitho?si=HuECZg4ePcoRlyHb',
  googleUrl: 'https://share.google/M3XD0k82h9QQnXiMX',
  footerCopyright: '© 2026 DORASANI. All rights reserved.',
  productTypes: DEFAULT_PRODUCT_TYPES,
  exploreCategoriesConfig: DEFAULT_EXPLORE_CATEGORIES_CONFIG,
  collectionFiltersConfig: DEFAULT_COLLECTION_FILTERS_CONFIG,
  founderSectionConfig: DEFAULT_FOUNDER_SECTION_CONFIG,
  subpageHeroes: DEFAULT_SUBPAGE_HEROES,
  delhiveryEnabled: true,
  delhiveryPickupLocation: 'DORASANI SAREES B2C',
  delhiveryOriginPincode: '500067',
  delhiveryAutoManifest: false,
  delhiveryDefaultWeightGrams: 650,
  delhiveryDefaultDimensions: { length: 34, breadth: 26, height: 6 },
  delhiverySellerGst: '',
};

export interface OrderItem {
  productId: string;
  productTitle: string;
  variantColor: string;
  price: number;
  quantity: number;
  imageUrl: string;
}

export interface OrderRefund {
  id: string;
  amountInr: number;
  refundReference?: string;
  status: string;
  notes?: string;
  createdAt?: string;
}

export interface Order {
  id: string;
  orderNumber: string;
  date: string;
  items: OrderItem[];
  shippingAddress: Address;
  deliveryOption: 'standard' | 'express';
  subtotal: number;
  discount: number;
  shippingFee: number;
  total: number;
  paymentMethod: 'razorpay' | 'upi' | 'card' | 'netbanking' | 'wallet' | 'cod';
  paymentStatus: 'pending' | 'authorized' | 'paid' | 'failed' | 'refunded' | 'partially_refunded';
  status:
  | 'pending'
  | 'confirmed'
  | 'processing'
  | 'packed'
  | 'shipped'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled'
  | 'returned'
  | 'refunded';
  timeline: {
    title: string;
    description: string;
    timestamp: string;
    completed: boolean;
    current?: boolean;
  }[];
  courierPartner?: string;
  trackingId?: string;
  trackingUrl?: string;
  shipment?: OrderShipment;
  orderNotes?: string;
  cancelledAt?: string;
  cancellationReason?: string;
  refunds?: OrderRefund[];
  statusHistory?: {
    previousStatus?: string;
    newStatus: string;
    note?: string;
    createdAt?: string;
  }[];
  paymentDetails?: {
    provider: string;
    gatewayOrderId?: string;
    paymentId?: string;
  };
}

export type UserRole =
  | 'super_admin'
  | 'admin'
  | 'catalog_manager'
  | 'inventory_manager'
  | 'order_manager'
  | 'support_agent'
  | 'customer';

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  avatarUrl?: string;
  whatsappOptIn: boolean;
  role?: UserRole;
  isAdmin?: boolean;
}

export type SortOption = 'featured' | 'newest' | 'price-low-high' | 'price-high-low' | 'popular';

export const IS_DORASANI_TYPES = true;
