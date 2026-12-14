import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useParams, Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Share2,
  Star,
  ShoppingBag,
  Zap,
  Truck,
  RotateCcw,
  ShieldCheck,
  CreditCard,
  ChevronRight,
  Check,
  MapPin,
  AlertCircle,
  Loader2,
  Ruler,
} from 'lucide-react';
import { WishlistIcon } from '../components/common/WishlistIcon';
import { OptimizedPicture } from '../components/common/OptimizedPicture';
import { SeoHead } from '../components/common/SeoHead';
import { useStore } from '../context/StoreContext';
import { ProductCard } from '../components/product/ProductCard';
import {
  KidsSizeChartFloatingButton,
  KidsSizeChartModal,
} from '../components/product/KidsSizeChartModal';
import {
  KIDS_SIZE_CHARTS,
  findKidsSizeChartRow,
  inferKidsSizeChartStyle,
} from '../data/kidsSizeChart';
import { productService } from '../services/productService';
import { delhiveryService } from '../services/delhiveryService';
import { buildProductPageGraph } from '../utils/seo';
import {
  LOW_STOCK_THRESHOLD,
  getColorImage,
  getColorSwatchImage,
  getColorVariant,
  getProductTypeLabel,
  getStockStatusMeta,
  resolveProductVariantStock,
  type DelhiveryServiceabilityResult,
  type Product,
  type ProductColorVariant,
  type ProductReview,
} from '../types';

function isLightHexColor(hex: string): boolean {
  const clean = (hex || '').replace('#', '').trim();
  if (clean.length !== 6 && clean.length !== 3) return false;
  const full =
    clean.length === 3
      ? clean
        .split('')
        .map((ch) => ch + ch)
        .join('')
      : clean;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if ([r, g, b].some((v) => Number.isNaN(v))) return false;
  return (r * 299 + g * 587 + b * 114) / 1000 > 170;
}

export const ProductDetailPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { addToCart, toggleWishlist, isInWishlist, showToast, user, siteSettings, catalogVersion } = useStore();

  const [product, setProduct] = useState<Product | null>(null);
  const [relatedProducts, setRelatedProducts] = useState<Product[]>([]);
  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  const [selectedImage, setSelectedImage] = useState<string>('');
  const [mainImageLoaded, setMainImageLoaded] = useState<boolean>(false);
  const mainImgRef = useRef<HTMLImageElement | null>(null);
  const [selectedColor, setSelectedColor] = useState<string>('Standard');
  const [selectedSize, setSelectedSize] = useState<string>('Free Size');
  const [kidsSizeChartOpen, setKidsSizeChartOpen] = useState<boolean>(false);
  const [quantity, setQuantity] = useState<number>(1);
  const [activeTab, setActiveTab] = useState<'desc' | 'details' | 'care' | 'shipping' | 'reviews'>('details');
  const [pincode, setPincode] = useState('');
  const [pincodeLoading, setPincodeLoading] = useState(false);
  const [pincodeError, setPincodeError] = useState<string | null>(null);
  const [pincodeResult, setPincodeResult] = useState<DelhiveryServiceabilityResult | null>(null);

  const [reviewFormOpen, setReviewFormOpen] = useState(false);
  const [reviewName, setReviewName] = useState(user?.fullName || '');
  const [reviewRating, setReviewRating] = useState<number>(5);
  const [reviewTitle, setReviewTitle] = useState('');
  const [reviewContent, setReviewContent] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewMessage, setReviewMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (user?.fullName && !reviewName) {
      setReviewName(user.fullName);
    }
  }, [user?.fullName, reviewName]);

  useEffect(() => {
    let isMounted = true;
    setLoading(true);
    setProduct(null);
    setRelatedProducts([]);
    setReviews([]);
    setQuantity(1);
    setKidsSizeChartOpen(false);
    setReviewFormOpen(false);
    setReviewMessage(null);
    setPincodeResult(null);
    setPincodeError(null);

    if (!slug) {
      setLoading(false);
      return;
    }

    productService
      .getProductBySlug(slug)
      .then((live) => {
        if (!isMounted) return;
        if (!live) {
          setProduct(null);
          setLoading(false);
          return;
        }
        setProduct(live);
        const queryColor = searchParams.get('color');
        const matchedColor = queryColor
          ? live.colors.find((c) => c.name.toLowerCase() === queryColor.toLowerCase())
          : undefined;
        const initialColor = matchedColor || live.colors[0];
        const colorName = initialColor?.name || 'Standard';
        setSelectedColor(colorName);
        const colorIdx = matchedColor ? live.colors.indexOf(matchedColor) : 0;
        const initialImg =
          initialColor?.image ||
          initialColor?.images?.[0] ||
          (colorIdx >= 0 && live.images[colorIdx] ? live.images[colorIdx] : live.primaryImage);
        setSelectedImage(initialImg);

        const querySize = searchParams.get('size');
        const matchedSize = querySize
          ? live.sizes?.find((s) => s.toLowerCase() === querySize.toLowerCase())
          : undefined;
        const initialSize = matchedSize || live.sizes?.[0] || 'Free Size';
        setSelectedSize(initialSize);

        // Render product immediately without blocking on related products & reviews
        setLoading(false);

        Promise.all([
          productService.getRelatedProducts(live.categorySlug, live.id, 4),
          productService.getProductReviews(live.id, user?.id),
        ]).then(([related, prodReviews]) => {
          if (!isMounted) return;
          setRelatedProducts(related);
          setReviews(prodReviews);
        });
      })
      .catch(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [slug]);

  // Real-time catalog refresh when admin/stock updates in background (preserves current color/size selection)
  useEffect(() => {
    if (!slug || catalogVersion === 0) return;
    let isMounted = true;
    void productService.getProductBySlug(slug).then((live) => {
      if (!isMounted || !live) return;
      setProduct(live);
      void productService.getProductReviews(live.id, user?.id).then((prodReviews) => {
        if (isMounted) setReviews(prodReviews);
      });
    });
    return () => {
      isMounted = false;
    };
  }, [slug, catalogVersion, user?.id]);

  // Synchronize color selection when the URL query parameter ?color= changes
  const queryColorParam = searchParams.get('color');
  useEffect(() => {
    if (!product || !queryColorParam) return;
    const match = product.colors.find(
      (c) => c.name.toLowerCase() === queryColorParam.toLowerCase()
    );
    if (match && match.name.toLowerCase() !== selectedColor.toLowerCase()) {
      setSelectedColor(match.name);
      const colorIdx = product.colors.indexOf(match);
      const nextImg =
        match.image ||
        match.images?.[0] ||
        (colorIdx >= 0 && product.images[colorIdx] ? product.images[colorIdx] : undefined);
      if (nextImg) {
        setSelectedImage(nextImg);
      }
    }
  }, [queryColorParam, product, selectedColor]);

  // Synchronize size selection when the URL query parameter ?size= changes
  const querySizeParam = searchParams.get('size');
  useEffect(() => {
    if (!product || !querySizeParam) return;
    const match = product.sizes?.find(
      (s) => s.toLowerCase() === querySizeParam.toLowerCase()
    );
    if (match && match.toLowerCase() !== selectedSize.toLowerCase()) {
      setSelectedSize(match);
    }
  }, [querySizeParam, product, selectedSize]);

  const handleSelectSize = (sizeName: string) => {
    setSelectedSize(sizeName);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('size', sizeName);
        return next;
      },
      { replace: true }
    );
  };

  const productJsonLd = useMemo(() => {
    if (!product) return undefined;
    return buildProductPageGraph(product, reviews, siteSettings);
  }, [product, reviews, siteSettings]);

  const activeMainImgUrl = useMemo(() => {
    if (!product) return '';
    const v = getColorVariant(product, selectedColor);
    const colImgs = [
      ...(Array.isArray(v?.images) ? v.images : []),
      ...(v?.image ? [v.image] : []),
    ].filter(Boolean);
    const list =
      colImgs.length > 0
        ? colImgs
        : product.images.length > 0
          ? product.images
          : [product.primaryImage].filter(Boolean);
    return (list.includes(selectedImage) ? selectedImage : '') || colImgs[0] || list[0] || product.primaryImage;
  }, [product, selectedColor, selectedImage]);

  useEffect(() => {
    if (!activeMainImgUrl) {
      setMainImageLoaded(true);
      return;
    }
    const el = mainImgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setMainImageLoaded(true);
    } else {
      setMainImageLoaded(false);
    }
  }, [activeMainImgUrl]);

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-8 py-12 space-y-8" aria-busy="true">
        <div className="h-5 w-64 bg-[#EDE2D4] rounded animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
          <div className="lg:col-span-7 aspect-[4/5] bg-[#EDE2D4] rounded-xl animate-pulse" />
          <div className="lg:col-span-5 space-y-4">
            <div className="h-8 w-3/4 bg-[#EDE2D4] rounded animate-pulse" />
            <div className="h-5 w-1/2 bg-[#EDE2D4] rounded animate-pulse" />
            <div className="h-10 w-1/3 bg-[#EDE2D4] rounded animate-pulse" />
            <div className="h-28 w-full bg-[#EDE2D4] rounded animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="py-20 text-center max-w-md mx-auto px-4 space-y-4">
        <SeoHead
          title="Product Not Found | DORASANI"
          description="The requested handloom creation is currently unavailable or has moved to another DORASANI collection."
          canonicalPath={`/products/${slug || ''}`}
          robots="noindex, nofollow"
        />
        <AlertCircle className="w-12 h-12 text-[#285A3C] mx-auto" aria-hidden="true" />
        <h1 className="font-serif-royal text-2xl font-bold text-[#1A3B2B]">Product Not Found</h1>
        <p className="text-xs text-[#4F6355]">
          This piece may have been archived or moved to another collection.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link
            to="/shop"
            className="bg-[#285A3C] hover:bg-[#1E432D] text-white px-5 py-2.5 rounded text-xs font-semibold transition-colors"
          >
            Browse Collections
          </Link>
          <Link
            to="/"
            className="border border-[#D8C7B5] hover:bg-[#FAF5EE] text-[#1A3B2B] px-5 py-2.5 rounded text-xs font-semibold transition-colors"
          >
            Return Home
          </Link>
        </div>
      </div>
    );
  }

  const isWishlisted = isInWishlist(product.id);
  const activeColorVariant = getColorVariant(product, selectedColor);
  const activePriceAdjustment = Number(activeColorVariant?.priceAdjustment ?? 0) || 0;

  const isKidsWear =
    product.categorySlug === 'kids-wear' ||
    product.productType === 'kids_wear' ||
    /kid/i.test(product.categorySlug) ||
    /kids/i.test(product.category) ||
    /pattu\s*pavadai/i.test(product.title);

  // Size-specific variant lookup & pricing — ONLY for Kids Wear
  const activeSizeVariant = isKidsWear
    ? product.sizeVariants?.find(
      (s) => s.size.trim().toLowerCase() === selectedSize.trim().toLowerCase()
    )
    : undefined;
  const kidsChartStyle = inferKidsSizeChartStyle(product);
  const activeKidsChartSpec = KIDS_SIZE_CHARTS[kidsChartStyle];
  const activeKidsChartRow = isKidsWear
    ? findKidsSizeChartRow(kidsChartStyle, selectedSize)
    : undefined;
  const sizeBasePrice =
    isKidsWear && activeSizeVariant?.price !== undefined && activeSizeVariant.price > 0
      ? activeSizeVariant.price
      : product.price;
  const sizeBaseMrp =
    isKidsWear && activeSizeVariant?.mrp !== undefined && activeSizeVariant.mrp > 0
      ? activeSizeVariant.mrp
      : product.mrp > 0
        ? product.mrp
        : sizeBasePrice;

  const activePrice = Math.max(0, sizeBasePrice + activePriceAdjustment);
  const activeMrp =
    sizeBaseMrp > 0 ? Math.max(activePrice, sizeBaseMrp + activePriceAdjustment) : sizeBaseMrp;
  const activeDiscountPercent =
    activeMrp > activePrice && activeMrp > 0
      ? Math.round(((activeMrp - activePrice) / activeMrp) * 100)
      : product.discountPercent;
  const activeSku = activeSizeVariant?.sku || activeColorVariant?.sku || product.sku;
  const effectiveStock = resolveProductVariantStock(product, selectedColor, selectedSize);
  const stockMeta = getStockStatusMeta(
    effectiveStock,
    product.inStock ? 'active' : 'out_of_stock'
  );
  const isAvailable = product.inStock && !stockMeta.isOutOfStock;
  const maxAllowedQty = isAvailable ? stockMeta.qty : 0;

  const activeColorImages = Array.from(
    new Set(
      [
        ...(Array.isArray(activeColorVariant?.images) ? activeColorVariant.images : []),
        ...(activeColorVariant?.image ? [activeColorVariant.image] : []),
      ].filter(Boolean)
    )
  );
  const galleryImages =
    activeColorImages.length > 0
      ? activeColorImages
      : product.images.length > 0
        ? product.images
        : [product.primaryImage].filter(Boolean);

  const displayedMainImage =
    (galleryImages.includes(selectedImage) ? selectedImage : '') ||
    activeColorImages[0] ||
    galleryImages[0] ||
    product.primaryImage;

  const handleSelectColor = (colorVariant: ProductColorVariant) => {
    setSelectedColor(colorVariant.name);
    const colorIdx = product.colors.findIndex(
      (c) => c.name.toLowerCase() === colorVariant.name.toLowerCase()
    );
    const nextImage =
      colorVariant.image ||
      colorVariant.images?.[0] ||
      (colorIdx >= 0 && product.images[colorIdx] ? product.images[colorIdx] : product.primaryImage);
    if (nextImage) {
      setSelectedImage(nextImage);
    }
    if (colorVariant.stock !== undefined && colorVariant.stock > 0 && quantity > colorVariant.stock) {
      setQuantity(colorVariant.stock);
    }
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('color', colorVariant.name);
        return next;
      },
      { replace: true }
    );
  };

  const handleSelectImage = (img: string) => {
    setSelectedImage(img);
    const matchingColors = product.colors.filter(
      (c) => c.image === img || (c.images && c.images.includes(img))
    );
    if (matchingColors.length === 1 && matchingColors[0].name !== selectedColor) {
      const targetName = matchingColors[0].name;
      setSelectedColor(targetName);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('color', targetName);
          return next;
        },
        { replace: true }
      );
    } else if (matchingColors.length === 0) {
      const imgIdx = product.images.indexOf(img);
      if (imgIdx >= 0 && product.colors[imgIdx] && product.colors[imgIdx].name !== selectedColor) {
        const targetName = product.colors[imgIdx].name;
        setSelectedColor(targetName);
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            next.set('color', targetName);
            return next;
          },
          { replace: true }
        );
      }
    }
  };
  const typeLabel = getProductTypeLabel(product.productType, siteSettings.productTypes);
  const isSaree =
    product.productType === 'saree' ||
    product.categorySlug === 'sarees' ||
    /saree/i.test(product.title || '');
  const totalReviewCount = Math.max(product.reviewsCount || 0, reviews.length);

  const featureBadges = [
    product.fabric,
    product.weave,
    product.occasion,
    product.category,
  ]
    .filter((v): v is string => Boolean(v && v.trim()))
    .slice(0, 4);

  const categoryPath =
    product.categorySlug && product.categorySlug !== 'all'
      ? `/collections/${product.categorySlug}`
      : '/shop';

  const handleAddToCart = () => {
    if (!isAvailable) {
      showToast('This item is currently out of stock.', 'info');
      return;
    }
    const cartProduct = {
      ...product,
      price: activePrice,
      mrp: activeMrp,
      sku: activeSku,
      primaryImage: getColorImage(product, selectedColor),
    };
    addToCart(cartProduct, selectedColor, Math.min(quantity, maxAllowedQty), selectedSize);
  };

  const handleBuyNow = () => {
    if (!isAvailable) {
      showToast('This item is currently out of stock.', 'info');
      return;
    }
    const cartProduct = {
      ...product,
      price: activePrice,
      mrp: activeMrp,
      sku: activeSku,
      primaryImage: getColorImage(product, selectedColor),
    };
    addToCart(cartProduct, selectedColor, Math.min(quantity, maxAllowedQty), selectedSize);
    navigate('/checkout');
  };

  const handleShare = () => {
    if (navigator.share) {
      navigator
        .share({
          title: product.title,
          text: product.description,
          url: window.location.href,
        })
        .catch(() => { });
    } else {
      navigator.clipboard?.writeText(window.location.href).then(() => {
        showToast('Link copied to clipboard!');
      }).catch(() => {
        showToast('Could not copy link automatically.', 'info');
      });
    }
  };

  const checkPincode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPin = pincode.replace(/\D/g, '').slice(0, 6);
    setPincodeError(null);
    setPincodeResult(null);

    if (!/^\d{6}$/.test(cleanPin)) {
      setPincodeError('Please enter a valid 6-digit Indian PIN code.');
      return;
    }

    setPincodeLoading(true);
    try {
      const res = await delhiveryService.checkServiceability(
        cleanPin,
        siteSettings.delhiveryOriginPincode
      );
      setPincodeResult(res);
    } catch (err: any) {
      setPincodeError(
        err?.message || 'Unable to verify serviceability right now. Standard pan-India delivery takes 3–5 business days.'
      );
    } finally {
      setPincodeLoading(false);
    }
  };

  return (
    <div className="space-y-10 sm:space-y-12 pb-16">
      <SeoHead
        title={`${product.title} — ${product.fabric || product.category} | DORASANI`}
        description={
          product.description ||
          product.subtitle ||
          `Buy ${product.title} in ${product.fabric || 'authentic handloom silk'} from DORASANI with free pan-India shipping above ₹${siteSettings.freeShippingThreshold.toLocaleString('en-IN')}.`
        }
        canonicalPath={`/products/${product.slug}`}
        keywords={`${product.title}, ${product.category}, ${product.fabric || 'pure silk'}, ${product.weave || 'handloom'}, DORASANI, dorasanicollections`}
        ogType="product"
        ogImage={product.primaryImage}
        ogImageAlt={`${product.title} — ${product.fabric || product.category} by DORASANI`}
        productMeta={{
          price: product.price,
          currency: 'INR',
          availability: product.inStock ? 'instock' : 'oos',
          brand: 'DORASANI',
          retailerItemId: product.sku || product.slug,
        }}
        jsonLd={productJsonLd}
      />

      {/* 1. Breadcrumbs */}
      <div className="bg-[#FAF5EE] border-b border-[#D8C7B5] py-3.5 px-4 sm:px-8">
        <nav aria-label="Breadcrumb" className="max-w-7xl mx-auto">
          <ol className="flex items-center space-x-1.5 text-xs text-[#4F6355] flex-wrap">
            <li className="inline-flex items-center gap-1.5">
              <Link to="/" className="hover:text-[#285A3C]">
                Home
              </Link>
            </li>
            <li className="inline-flex items-center gap-1.5">
              <ChevronRight className="w-3.5 h-3.5 text-[#C99632]" aria-hidden="true" />
              <Link to={categoryPath} className="hover:text-[#285A3C]">
                {product.category}
              </Link>
            </li>
            {product.subCategory && (
              <li className="inline-flex items-center gap-1.5">
                <ChevronRight className="w-3.5 h-3.5 text-[#C99632]" aria-hidden="true" />
                <span className="text-[#4F6355]">{product.subCategory}</span>
              </li>
            )}
            <li className="inline-flex items-center gap-1.5 min-w-0">
              <ChevronRight className="w-3.5 h-3.5 text-[#C99632]" aria-hidden="true" />
              <span aria-current="page" className="font-semibold text-[#285A3C] truncate">
                {product.title}
              </span>
            </li>
          </ol>
        </nav>
      </div>

      {/* 2. Main Product Showcase */}
      <div className="max-w-7xl mx-auto px-4 sm:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          {/* Left Column: Image Gallery */}
          <div className="lg:col-span-7 flex flex-col-reverse sm:flex-row gap-3 sm:gap-4 items-start">
            <div className="flex sm:flex-col gap-2.5 overflow-x-auto sm:overflow-y-auto no-scrollbar w-full sm:w-20 shrink-0">
              {galleryImages.map((img, idx) => (
                <button
                  key={`${img}-${idx}`}
                  type="button"
                  onClick={() => handleSelectImage(img)}
                  aria-label={`View photo ${idx + 1} of ${product.title}`}
                  aria-pressed={displayedMainImage === img}
                  className={`w-16 h-20 sm:w-20 sm:h-24 rounded-md overflow-hidden border-2 transition-all shrink-0 bg-[#FAF5EE] ${displayedMainImage === img
                    ? 'border-[#285A3C] shadow-sm'
                    : 'border-[#BCD8AA] hover:border-[#285A3C]/60'
                    }`}
                >
                  <OptimizedPicture
                    src={img}
                    alt={`${product.title} thumbnail ${idx + 1}`}
                    width={160}
                    height={192}
                    sizes="80px"
                    loading="lazy"
                    pictureClassName="w-full h-full block"
                    className="w-full h-full object-cover object-top"
                  />
                </button>
              ))}
            </div>

            <div className="flex-1 w-full rounded-xl overflow-hidden border border-[#D8C7B5] shadow-sm bg-[#FAF5EE] relative aspect-[4/5] group">
              {!mainImageLoaded && (
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-br from-[#FAF5EE] via-[#F0E4D4] to-[#FAF5EE] animate-pulse flex items-center justify-center z-0"
                >
                  <Loader2 className="w-6 h-6 text-[#285A3C]/40 animate-spin" />
                </div>
              )}
              <OptimizedPicture
                key={`${displayedMainImage}-${selectedColor}`}
                imgRef={mainImgRef}
                src={displayedMainImage}
                alt={`${product.title} — ${selectedColor} — ${product.fabric || product.category}`}
                sizes="(max-width: 1024px) 94vw, 56vw"
                fetchPriority="high"
                loading="eager"
                onLoad={() => setMainImageLoaded(true)}
                onError={() => setMainImageLoaded(true)}
                pictureClassName="w-full h-full block relative z-[1]"
                className={`w-full h-full object-cover object-top transition-all duration-500 group-hover:scale-105 ${mainImageLoaded ? 'opacity-100' : 'opacity-0'
                  }`}
              />
              {product.colors.length > 1 && activeColorVariant && (() => {
                const badgeSwatchImg = getColorSwatchImage(product, activeColorVariant);
                return (
                  <div className="absolute bottom-3 left-3 z-10 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/92 backdrop-blur-xs border border-[#D8C7B5] shadow-sm text-xs font-semibold text-[#1A3B2B]">
                    {badgeSwatchImg ? (
                      <img
                        src={badgeSwatchImg}
                        alt=""
                        aria-hidden="true"
                        className="w-4 h-4 rounded-full object-cover object-top border border-[#D8C7B5] shrink-0"
                      />
                    ) : (
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-black/15 shrink-0"
                        style={{ backgroundColor: activeColorVariant.hex }}
                        aria-hidden="true"
                      />
                    )}
                    <span>{activeColorVariant.name}</span>
                    {activeColorImages.length > 1 && (
                      <span className="text-[10px] font-bold text-[#285A3C] bg-[#F3F8F1] px-1.5 py-0.5 rounded-full border border-[#BCD8AA]">
                        {activeColorImages.length} photos
                      </span>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>

          {/* Right Column: Product Details & Purchase Actions */}
          <div className="lg:col-span-5 space-y-5">
            <div>
              <div className="flex flex-wrap gap-1.5">
                {product.isNew && (
                  <span className="bg-[#18482C] text-white text-[10px] font-bold px-2.5 py-0.5 rounded uppercase tracking-wider">
                    New Arrival
                  </span>
                )}
                {product.isBestseller && (
                  <span className="bg-[#285A3C] text-white text-[10px] font-bold px-2.5 py-0.5 rounded uppercase tracking-wider">
                    Bestseller
                  </span>
                )}
              </div>

              <div className="flex items-start justify-between gap-4 mt-2">
                <h1 className="font-serif-royal text-2xl sm:text-3xl font-bold text-[#1A3B2B]">
                  {product.title}
                </h1>
                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={handleShare}
                    className="p-2 rounded-full border border-[#BCD8AA] hover:border-[#285A3C] hover:text-[#285A3C] transition-colors"
                    aria-label="Share product"
                  >
                    <Share2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleWishlist(product)}
                    className={`p-2 rounded-full border transition-all ${isWishlisted
                      ? 'bg-white border-[#BCD8AA] text-[#18482C] shadow-sm'
                      : 'border-[#BCD8AA] hover:border-[#18482C] hover:text-[#0D2818] text-[#18482C]'
                      }`}
                    aria-label={isWishlisted ? 'Remove from Wishlist' : 'Add to Wishlist'}
                    aria-pressed={isWishlisted}
                  >
                    <WishlistIcon className="w-4 h-4" filled={isWishlisted} />
                  </button>
                </div>
              </div>

              {product.subtitle && (
                <p className="text-xs sm:text-sm text-[#4F6355] mt-0.5 font-medium">
                  {product.subtitle}
                </p>
              )}

              {/* Live Rating & Sold metadata */}
              <div className="flex flex-wrap items-center gap-2 mt-2 text-xs">
                {product.rating > 0 ? (
                  <>
                    <div className="flex items-center text-[#C99632]">
                      {Array.from({ length: 5 }).map((_, i) => (
                        <Star
                          key={i}
                          className={`w-3.5 h-3.5 ${i < Math.round(product.rating) ? 'fill-current' : 'opacity-30'
                            }`}
                        />
                      ))}
                    </div>
                    <span className="font-semibold text-[#1A3B2B]">
                      {product.rating.toFixed(1)} ({totalReviewCount}{' '}
                      {totalReviewCount === 1 ? 'review' : 'reviews'})
                    </span>
                  </>
                ) : (
                  <span className="text-[#4F6355] font-medium">
                    {totalReviewCount > 0
                      ? `${totalReviewCount} customer review${totalReviewCount === 1 ? '' : 's'}`
                      : 'Authentic DORASANI Collection'}
                  </span>
                )}
                {(product.soldCount ?? 0) > 0 && (
                  <>
                    <span className="text-[#8E9B92]">|</span>
                    <span className="text-[#285A3C] font-semibold">{product.soldCount} sold</span>
                  </>
                )}
              </div>
            </div>

            {/* Price Row */}
            <div className="pt-2 border-t border-[#D8C7B5]">
              <div className="flex items-baseline gap-2.5">
                <span className="text-2xl sm:text-3xl font-bold text-[#1A3B2B]">
                  ₹{activePrice.toLocaleString('en-IN')}
                </span>
                {activeMrp > activePrice && (
                  <span className="text-sm sm:text-base text-[#8E9B92] line-through">
                    ₹{activeMrp.toLocaleString('en-IN')}
                  </span>
                )}
                {Boolean(activeDiscountPercent && activeDiscountPercent > 0) && (
                  <span className="text-xs font-bold text-[#1A3B2B] bg-[#D0E9C0] px-2 py-0.5 rounded border border-[#BCD8AA]">
                    {activeDiscountPercent}% OFF
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#4F6355] mt-0.5">
                Inclusive of all taxes • Free shipping above ₹
                {siteSettings.freeShippingThreshold.toLocaleString('en-IN')} • SKU: {activeSku}
              </p>
            </div>

            {/* Description Paragraph */}
            {product.description && (
              <p className="text-xs sm:text-sm text-[#4F6355] leading-relaxed">
                {product.description}
              </p>
            )}

            {/* Dynamic Feature Badges Grid */}
            {featureBadges.length > 0 && (
              <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                {featureBadges.map((badge) => (
                  <div
                    key={badge}
                    className="bg-[#FAF5EE] p-2.5 rounded border border-[#D8C7B5] flex items-center gap-2"
                  >
                    <span className="text-[#C99632] font-bold">✦</span>
                    <span className="font-semibold text-[#1A3B2B] truncate">{badge}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Color Picture Swatches */}
            <div className="space-y-2 pt-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#1A3B2B]">
                  Color: <span className="text-[#285A3C] font-bold">{selectedColor}</span>
                </span>
                {(!product.sizes || (product.sizes.length === 1 && product.sizes[0] === 'Free Size')) && (
                  <span className="text-[#4F6355] font-medium">
                    {product.length || 'Free Size'}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-start gap-2.5">
                {product.colors.map((c, cIdx) => {
                  const isSelected = selectedColor === c.name;
                  const isLight = isLightHexColor(c.hex);
                  const isVariantOut = c.stock !== undefined && c.stock <= 0;
                  const swatchImg = getColorSwatchImage(product, c, cIdx);
                  return (
                    <button
                      key={`${c.name}-${cIdx}`}
                      type="button"
                      onClick={() => handleSelectColor(c)}
                      aria-pressed={isSelected}
                      title={isVariantOut ? `${c.name} (Out of stock)` : c.name}
                      aria-label={`Select color ${c.name}${isVariantOut ? ' (Out of stock)' : ''}`}
                      className={`group/swatch flex flex-col items-center gap-1 cursor-pointer focus:outline-none ${isVariantOut ? 'opacity-55' : ''
                        }`}
                    >
                      <span
                        className={`relative w-12 h-14 sm:w-14 sm:h-[68px] rounded-lg overflow-hidden border-2 transition-all flex items-center justify-center bg-[#FAF5EE] ${isSelected
                          ? 'border-[#285A3C] ring-2 ring-[#285A3C]/25 shadow-sm scale-[1.03]'
                          : 'border-[#D8C7B5] group-hover/swatch:border-[#285A3C]/70'
                          }`}
                        style={!swatchImg ? { backgroundColor: c.hex } : undefined}
                      >
                        {swatchImg ? (
                          <OptimizedPicture
                            src={swatchImg}
                            alt={`${product.title} — ${c.name}`}
                            width={112}
                            height={136}
                            sizes="64px"
                            loading="lazy"
                            pictureClassName="w-full h-full block"
                            className="w-full h-full object-cover object-top"
                          />
                        ) : (
                          isSelected && (
                            <Check
                              className={`w-4 h-4 ${isLight ? 'text-[#1A3B2B]' : 'text-white'}`}
                              strokeWidth={3}
                              aria-hidden="true"
                            />
                          )
                        )}
                        {swatchImg && isSelected && (
                          <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#285A3C] text-white flex items-center justify-center shadow-xs">
                            <Check className="w-2.5 h-2.5" strokeWidth={3} aria-hidden="true" />
                          </span>
                        )}
                        {isVariantOut && (
                          <span className="absolute bottom-0 inset-x-0 bg-black/70 text-white text-[8px] font-bold text-center py-0.5 uppercase tracking-wide">
                            Sold
                          </span>
                        )}
                      </span>
                      <span
                        className={`max-w-[56px] sm:max-w-[60px] text-[10px] leading-tight truncate text-center ${isSelected
                          ? 'font-bold text-[#285A3C]'
                          : 'font-medium text-[#4F6355] group-hover/swatch:text-[#1A3B2B]'
                          }`}
                      >
                        {c.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Interactive Size Selector & Dynamic Size Pricing */}
            {product.sizes &&
              product.sizes.length > 0 &&
              (product.sizes.length > 1 ||
                product.sizes[0] !== 'Free Size' ||
                (product.sizeVariants && product.sizeVariants.length > 0)) ? (
              <div className="space-y-2.5 pt-3 border-t border-[#F0E6D8]">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-[#1A3B2B]">
                    <span>Select Size:</span>
                    <span className="text-[#285A3C] font-bold bg-[#FAF5EE] px-2 py-0.5 rounded border border-[#D8C7B5]">
                      {selectedSize}
                    </span>
                    {isKidsWear && activeSizeVariant?.price !== undefined && (
                      <span className="text-[#7A1230] font-bold">
                        • ₹{activeSizeVariant.price.toLocaleString('en-IN')}
                      </span>
                    )}
                  </div>
                  {isKidsWear ? (
                    <button
                      type="button"
                      onClick={() => setKidsSizeChartOpen(true)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#285A3C]/40 bg-[#FAF5EE] hover:bg-[#D0E9C0]/50 text-[#285A3C] text-[11px] font-bold transition-colors cursor-pointer"
                    >
                      <Ruler className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Size Chart</span>
                    </button>
                  ) : (
                    <span className="text-[11px] text-[#8E9B92]">Select fit</span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {product.sizes.map((s) => {
                    const isSelected = selectedSize.trim().toLowerCase() === s.trim().toLowerCase();
                    const sizeOpt = isKidsWear
                      ? product.sizeVariants?.find(
                        (v) => v.size.trim().toLowerCase() === s.trim().toLowerCase()
                      )
                      : undefined;
                    const isSizeOut = sizeOpt?.stock !== undefined && sizeOpt.stock <= 0;
                    return (
                      <button
                        key={s}
                        type="button"
                        onClick={() => handleSelectSize(s)}
                        disabled={isSizeOut}
                        aria-pressed={isSelected}
                        className={`group px-3.5 py-2 rounded-lg text-xs font-semibold border transition-all text-left flex flex-col justify-center min-w-[72px] cursor-pointer ${isSelected
                          ? 'bg-[#285A3C] text-white border-[#285A3C] shadow-sm scale-102 ring-2 ring-[#285A3C]/20'
                          : isSizeOut
                            ? 'bg-[#F5F5F0] text-[#A0A0A0] border-[#E5E5E0] cursor-not-allowed line-through'
                            : 'bg-white text-[#1A3B2B] border-[#D8C7B5] hover:border-[#285A3C] hover:bg-[#FAF5EE]'
                          }`}
                        aria-label={`Select size ${s}${isKidsWear && sizeOpt?.price ? ` at ₹${sizeOpt.price}` : ''}`}
                      >
                        <span className="font-bold leading-tight">{s}</span>
                        {isKidsWear && sizeOpt?.price !== undefined && (
                          <span
                            className={`text-[10px] font-semibold mt-0.5 leading-tight ${isSelected ? 'text-[#EDE2D4]' : 'text-[#7A1230]'
                              }`}
                          >
                            ₹{sizeOpt.price.toLocaleString('en-IN')}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {isKidsWear && activeKidsChartRow && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E8DCCF] bg-[#FAF5EE]/80 px-3 py-2 text-[11px] text-[#1A3B2B]">
                    <span>
                      <strong className="text-[#285A3C]">{activeKidsChartSpec.shortLabel}:</strong>{' '}
                      {activeKidsChartSpec.type === 'frock'
                        ? `Length ${activeKidsChartRow.length}" • Chest ${activeKidsChartRow.chest}"`
                        : `Top ${activeKidsChartRow.topLength}" • Chest ${activeKidsChartRow.chest}" • Skirt ${activeKidsChartRow.skirtLength}"`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setKidsSizeChartOpen(true)}
                      className="text-[#285A3C] font-bold hover:underline cursor-pointer shrink-0"
                    >
                      View full chart →
                    </button>
                  </div>
                )}
              </div>
            ) : isKidsWear ? (
              <div className="pt-3 border-t border-[#F0E6D8] flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#1A3B2B]">
                  Kids Fit Guide ({activeKidsChartSpec.shortLabel})
                </span>
                <button
                  type="button"
                  onClick={() => setKidsSizeChartOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#285A3C]/40 bg-[#FAF5EE] hover:bg-[#D0E9C0]/50 text-[#285A3C] text-[11px] font-bold transition-colors cursor-pointer"
                >
                  <Ruler className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Size Chart</span>
                </button>
              </div>
            ) : null}

            {/* Quantity Selector & Real Stock Status */}
            <div className="flex flex-wrap items-center gap-4 pt-1">
              <div className="flex items-center border border-[#BCD8AA] rounded bg-white text-xs">
                <button
                  type="button"
                  disabled={!isAvailable || quantity <= 1}
                  onClick={() => setQuantity(Math.max(1, quantity - 1))}
                  className="px-3 py-2 text-[#4F6355] hover:bg-[#D0E9C0]/30 disabled:opacity-40"
                  aria-label="Decrease quantity"
                >
                  -
                </button>
                <span className="px-3 py-2 font-bold text-sm min-w-[28px] text-center text-[#1A3B2B]">
                  {isAvailable ? Math.min(quantity, maxAllowedQty) : 0}
                </span>
                <button
                  type="button"
                  disabled={!isAvailable || quantity >= maxAllowedQty}
                  onClick={() => setQuantity(Math.min(maxAllowedQty, quantity + 1))}
                  className="px-3 py-2 text-[#4F6355] hover:bg-[#D0E9C0]/30 disabled:opacity-40"
                  aria-label="Increase quantity"
                >
                  +
                </button>
              </div>

              {!isAvailable ? (
                <div className="flex items-center gap-1.5 text-xs text-rose-700 font-semibold bg-rose-50 px-3 py-2 rounded border border-rose-200">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Currently Out of Stock (0 available)</span>
                </div>
              ) : stockMeta.isLowStock ? (
                <div className="flex items-center gap-1.5 text-xs text-amber-800 font-semibold bg-amber-50 px-3 py-2 rounded border border-amber-200">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Low Stock — Only {stockMeta.qty} left ({stockMeta.shortageCount} quantity less than {LOW_STOCK_THRESHOLD})
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-xs text-[#285A3C] font-semibold bg-[#D0E9C0]/40 px-3 py-2 rounded border border-[#BCD8AA]">
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  <span>In Stock ({stockMeta.qty} ready to ship)</span>
                </div>
              )}
            </div>

            {/* Action Buttons: Add to Bag & Buy Now */}
            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                disabled={!isAvailable}
                onClick={handleAddToCart}
                className="w-full border-2 border-[#285A3C] text-[#285A3C] hover:bg-[#D0E9C0]/30 disabled:opacity-45 disabled:cursor-not-allowed py-3 rounded-lg font-bold text-xs sm:text-sm tracking-wide transition-all flex items-center justify-center gap-2 shadow-xs"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>{isAvailable ? 'Add to Bag' : 'Out of Stock'}</span>
              </button>

              <button
                type="button"
                disabled={!isAvailable}
                onClick={handleBuyNow}
                className="w-full bg-[#285A3C] hover:bg-[#1E432D] disabled:opacity-45 disabled:cursor-not-allowed text-white py-3 rounded-lg font-bold text-xs sm:text-sm tracking-wide transition-all flex items-center justify-center gap-2 shadow-md"
              >
                <Zap className="w-4 h-4 fill-current" />
                <span>Buy Now</span>
              </button>
            </div>

            {/* PIN Code Delivery Check */}
            <form onSubmit={checkPincode} noValidate className="pt-2 dorasani-form">
              <label
                htmlFor="delivery-pincode"
                className="text-xs font-semibold text-[#1A3B2B] block mb-1.5 flex items-center gap-1"
              >
                <MapPin className="w-3.5 h-3.5 text-[#285A3C]" aria-hidden="true" />
                <span>Check Delivery &amp; Estimated Arrival</span>
              </label>
              <div className="flex max-w-sm">
                <input
                  id="delivery-pincode"
                  name="pincode"
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  autoComplete="postal-code"
                  enterKeyHint="search"
                  placeholder="Enter 6-digit PIN code"
                  aria-invalid={pincodeError ? 'true' : undefined}
                  aria-describedby={pincodeError ? 'delivery-pincode-error' : undefined}
                  value={pincode}
                  onChange={(e) => {
                    setPincode(e.target.value.replace(/\D/g, '').slice(0, 6));
                    if (pincodeError) setPincodeError(null);
                    if (pincodeResult) setPincodeResult(null);
                  }}
                  className="flex-1 bg-white border border-r-0 border-[#BCD8AA] rounded-l px-3 py-2 text-base sm:text-xs text-[#1A3B2B] focus:outline-none focus:border-[#285A3C]"
                />
                <button
                  type="submit"
                  disabled={pincodeLoading}
                  className="bg-[#1A3B2B] text-white text-xs px-4 rounded-r font-semibold hover:bg-[#285A3C] disabled:opacity-60 transition-colors flex items-center gap-1.5"
                >
                  {pincodeLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      <span>Checking</span>
                    </>
                  ) : (
                    <span>Check</span>
                  )}
                </button>
              </div>
              <div role="status" aria-live="polite" className="mt-2">
                {pincodeError && (
                  <p
                    id="delivery-pincode-error"
                    className="text-[11px] font-medium text-rose-700 flex items-center gap-1.5"
                  >
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{pincodeError}</span>
                  </p>
                )}
                {pincodeResult && !pincodeError && (
                  <div
                    className={`rounded-lg border p-3 text-[11px] space-y-1.5 max-w-sm ${pincodeResult.serviceable
                      ? 'bg-[#FAF5EE] border-[#BCD8AA] text-[#1A3B2B]'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                      }`}
                  >
                    {pincodeResult.serviceable ? (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[#285A3C] flex items-center gap-1.5">
                            <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>
                              Deliverable to {pincodeResult.city ? `${pincodeResult.city} ` : ''}
                              ({pincodeResult.pincode})
                            </span>
                          </span>
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#D0E9C0] text-[#1A3B2B]">
                            Delhivery One
                          </span>
                        </div>
                        <div className="text-[#4F6355] space-y-0.5">
                          <p>
                            • Standard: <strong>{pincodeResult.standardEstimatedWindow || '3 – 5 business days'}</strong>
                          </p>
                          <p>
                            • Express: <strong>{pincodeResult.expressEstimatedWindow || '2 – 3 business days'}</strong>
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[10px]">
                          {pincodeResult.prepaid && (
                            <span className="px-2 py-0.5 rounded bg-white border border-[#D8C7B5] font-semibold text-[#1A3B2B]">
                              Prepaid Supported
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded border font-semibold ${pincodeResult.cod
                              ? 'bg-white border-[#D8C7B5] text-[#285A3C]'
                              : 'bg-stone-100 border-stone-200 text-[#647268]'
                              }`}
                          >
                            {pincodeResult.cod ? 'Cash on Delivery Available' : 'Online Payment (Prepaid)'}
                          </span>
                          {pincodeResult.isOda && (
                            <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 font-semibold text-amber-800">
                              Extended Area (ODA)
                            </span>
                          )}
                        </div>
                      </>
                    ) : (
                      <p className="font-semibold flex items-center gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          Currently not serviceable for PIN {pincodeResult.pincode}
                          {pincodeResult.remarks ? ` (${pincodeResult.remarks})` : ''}.
                        </span>
                      </p>
                    )}
                  </div>
                )}
              </div>
            </form>

            {/* Trust Badges Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 border-t border-[#D8C7B5] text-center text-[10px] text-[#4F6355]">
              <div className="p-2 rounded bg-[#FAF5EE] flex flex-col items-center gap-1 border border-[#D8C7B5]">
                <Truck className="w-4 h-4 text-[#285A3C]" />
                <span className="font-semibold text-[#1A3B2B]">
                  Free Shipping Above ₹{siteSettings.freeShippingThreshold.toLocaleString('en-IN')}
                </span>
              </div>
              <div className="p-2 rounded bg-[#FAF5EE] flex flex-col items-center gap-1 border border-[#D8C7B5]">
                <RotateCcw className="w-4 h-4 text-[#285A3C]" />
                <span className="font-semibold text-[#1A3B2B]">7 Days Easy Returns</span>
              </div>
              <div className="p-2 rounded bg-[#FAF5EE] flex flex-col items-center gap-1 border border-[#D8C7B5]">
                <ShieldCheck className="w-4 h-4 text-[#285A3C]" />
                <span className="font-semibold text-[#1A3B2B]">Secure Payments 100% Safe</span>
              </div>
              <div className="p-2 rounded bg-[#FAF5EE] flex flex-col items-center gap-1 border border-[#D8C7B5]">
                <CreditCard className="w-4 h-4 text-[#285A3C]" />
                <span className="font-semibold text-[#1A3B2B]">
                  {siteSettings.codEnabled ? 'Cash on Delivery Available' : 'UPI, Cards & Net Banking'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Product Tabs & Specifications */}
      <div className="below-fold-section max-w-7xl mx-auto px-4 sm:px-8 pt-4">
        <div className="bg-white rounded-xl border border-[#D8C7B5] p-6 sm:p-8 shadow-xs">
          <h2 className="font-serif-royal text-lg sm:text-xl font-bold text-[#1A3B2B] mb-4">
            Product Specifications &amp; Handloom Care
          </h2>
          <div
            role="tablist"
            aria-label="Product information tabs"
            className="flex border-b border-[#D8C7B5] overflow-x-auto no-scrollbar gap-6 sm:gap-8 text-xs sm:text-sm font-semibold"
          >
            {[
              { id: 'desc', label: 'Description' },
              { id: 'details', label: 'Product Details' },
              { id: 'care', label: 'Care Instructions' },
              { id: 'shipping', label: 'Shipping & Returns' },
              { id: 'reviews', label: `Reviews (${totalReviewCount})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`pb-3 relative whitespace-nowrap transition-colors ${activeTab === tab.id
                  ? 'text-[#285A3C] font-bold'
                  : 'text-[#4F6355] hover:text-[#1A3B2B]'
                  }`}
              >
                <span>{tab.label}</span>
                {activeTab === tab.id && (
                  <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#285A3C] rounded-full" />
                )}
              </button>
            ))}
          </div>

          <div className="py-6 text-xs sm:text-sm text-[#4F6355] leading-relaxed">
            {activeTab === 'details' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
                <div className="space-y-3">
                  <p>{product.description || 'Crafted by skilled heritage artisans for DORASANI.'}</p>
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-xs pt-1">
                    {typeLabel && (
                      <div className="flex items-start gap-2">
                        <Check className="w-4 h-4 text-[#285A3C] shrink-0 mt-0.5" aria-hidden="true" />
                        <div>
                          <dt className="font-semibold text-[#1A3B2B] inline">Product Type:</dt>{' '}
                          <dd className="inline">{typeLabel}</dd>
                        </div>
                      </div>
                    )}
                    {product.fabric && (
                      <div className="flex items-start gap-2">
                        <Check className="w-4 h-4 text-[#285A3C] shrink-0 mt-0.5" aria-hidden="true" />
                        <div>
                          <dt className="font-semibold text-[#1A3B2B] inline">Material:</dt>{' '}
                          <dd className="inline">{product.fabric}</dd>
                        </div>
                      </div>
                    )}
                    {product.weave && (
                      <div className="flex items-start gap-2">
                        <Check className="w-4 h-4 text-[#285A3C] shrink-0 mt-0.5" aria-hidden="true" />
                        <div>
                          <dt className="font-semibold text-[#1A3B2B] inline">Weave:</dt>{' '}
                          <dd className="inline">{product.weave}</dd>
                        </div>
                      </div>
                    )}
                    {product.occasion && (
                      <div className="flex items-start gap-2">
                        <Check className="w-4 h-4 text-[#285A3C] shrink-0 mt-0.5" aria-hidden="true" />
                        <div>
                          <dt className="font-semibold text-[#1A3B2B] inline">Occasion:</dt>{' '}
                          <dd className="inline">{product.occasion}</dd>
                        </div>
                      </div>
                    )}
                    {(isSaree || product.blouseIncluded) && (
                      <div className="flex items-start gap-2">
                        <Check className="w-4 h-4 text-[#285A3C] shrink-0 mt-0.5" aria-hidden="true" />
                        <div>
                          <dt className="font-semibold text-[#1A3B2B] inline">Blouse Piece:</dt>{' '}
                          <dd className="inline">
                            {product.blouseIncluded
                              ? 'Included (Unstitched matching piece)'
                              : 'Not included / Styled separately'}
                          </dd>
                        </div>
                      </div>
                    )}
                    {product.length &&
                      (isSaree || !/6\.3\s*m/i.test(product.length)) && (
                        <div className="flex items-start gap-2">
                          <Check className="w-4 h-4 text-[#285A3C] shrink-0 mt-0.5" aria-hidden="true" />
                          <div>
                            <dt className="font-semibold text-[#1A3B2B] inline">Length / Fit:</dt>{' '}
                            <dd className="inline">{product.length}</dd>
                          </div>
                        </div>
                      )}
                    {product.sku && (
                      <div className="flex items-start gap-2">
                        <Check className="w-4 h-4 text-[#285A3C] shrink-0 mt-0.5" aria-hidden="true" />
                        <div>
                          <dt className="font-semibold text-[#1A3B2B] inline">SKU:</dt>{' '}
                          <dd className="inline">{product.sku}</dd>
                        </div>
                      </div>
                    )}
                  </dl>
                </div>

                {product.blouseIncluded && (
                  <div className="rounded-xl overflow-hidden border border-[#BCD8AA] bg-[#D0E9C0]/25 p-4 flex items-center gap-4">
                    <OptimizedPicture
                      src="/assets/products/blouse_piece.jpg"
                      alt="Unstitched Blouse Piece"
                      width={96}
                      height={80}
                      sizes="96px"
                      loading="lazy"
                      pictureClassName="shrink-0 block"
                      className="w-24 h-20 object-cover rounded-md border border-[#D8C7B5]"
                    />
                    <div>
                      <h3 className="font-bold text-xs text-[#285A3C]">
                        Includes Unstitched Blouse Piece
                      </h3>
                      <p className="text-[11px] text-[#4F6355] mt-0.5">
                        Coordinated fabric piece with woven border ready for custom tailoring.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'desc' && (
              <div className="space-y-3 max-w-3xl">
                <p>{product.description}</p>
                <p>
                  Every DORASANI garment undergoes stringent quality checks to certify genuine handloom authenticity and thread integrity. Woven by generational weavers whose families have preserved sacred textile traditions for centuries.
                </p>
              </div>
            )}

            {activeTab === 'care' && (
              <div className="space-y-2">
                <p>
                  • {product.careInstructions || 'Dry Clean Only to preserve the luster and zari work.'}
                </p>
                <p>• Store folded in a clean, breathable cotton or muslin bag.</p>
                <p>• Iron on low heat on the reverse side; avoid spraying water directly onto zari threads.</p>
              </div>
            )}

            {activeTab === 'shipping' && (
              <div className="space-y-2">
                <p>
                  • <strong>Free Shipping:</strong> On all orders above ₹
                  {siteSettings.freeShippingThreshold.toLocaleString('en-IN')} across India
                  (Standard shipping below threshold: ₹
                  {siteSettings.standardShippingFee.toLocaleString('en-IN')}; Express priority air
                  dispatch: ₹{siteSettings.expressShippingFee.toLocaleString('en-IN')}).
                </p>
                <p>
                  • <strong>Delivery Time:</strong> 3-5 business days for metro cities, 5-7 days for rest of India.
                </p>
                <p>
                  • <strong>Easy 7-Day Returns:</strong> Hassle-free pickup and immediate refund upon item receipt.
                </p>
              </div>
            )}

            {activeTab === 'reviews' && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 bg-[#FAF5EE] p-4 rounded-xl border border-[#D8C7B5]">
                  <div>
                    <h3 className="font-bold text-sm text-[#1A3B2B]">Customer Reviews</h3>
                    <p className="text-xs text-[#4F6355]">
                      Share your experience with this handloom creation.
                    </p>
                  </div>

                  {user ? (
                    <button
                      type="button"
                      onClick={() => {
                        setReviewFormOpen((prev) => !prev);
                        setReviewMessage(null);
                      }}
                      className="px-4 py-2 rounded-lg bg-[#285A3C] hover:bg-[#1E432D] text-white text-xs font-semibold transition-colors"
                    >
                      {reviewFormOpen ? 'Close Review Form' : 'Write a Review'}
                    </button>
                  ) : (
                    <Link
                      to="/login"
                      className="px-4 py-2 rounded-lg border border-[#285A3C] text-[#285A3C] hover:bg-[#D0E9C0]/40 text-xs font-semibold transition-colors"
                    >
                      Sign In to Write a Review
                    </Link>
                  )}
                </div>

                {reviewMessage && (
                  <p
                    role="status"
                    aria-live="polite"
                    className={`p-3 rounded-lg border text-xs font-medium ${reviewMessage.type === 'success'
                      ? 'bg-[#D0E9C0]/50 border-[#8EC493] text-[#113520]'
                      : 'bg-rose-50 border-rose-200 text-rose-700'
                      }`}
                  >
                    {reviewMessage.text}
                  </p>
                )}

                {user && reviewFormOpen && (
                  <form
                    method="POST"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!reviewName.trim() || !reviewContent.trim()) {
                        setReviewMessage({
                          type: 'error',
                          text: 'Please provide your name and review comments.',
                        });
                        return;
                      }
                      setSubmittingReview(true);
                      setReviewMessage(null);
                      try {
                        const created = await productService.submitProductReview({
                          productId: product.id,
                          userId: user.id,
                          reviewerName: reviewName,
                          rating: reviewRating,
                          title: reviewTitle,
                          content: reviewContent,
                        });
                        setReviews((prev) => [created, ...prev]);
                        setReviewTitle('');
                        setReviewContent('');
                        setReviewRating(5);
                        setReviewFormOpen(false);
                        setReviewMessage({
                          type: 'success',
                          text: 'Thank you! Your review has been submitted and is awaiting admin approval.',
                        });
                        showToast('Review submitted for moderation');
                      } catch (err: any) {
                        setReviewMessage({
                          type: 'error',
                          text: err?.message || 'Unable to submit review right now.',
                        });
                      } finally {
                        setSubmittingReview(false);
                      }
                    }}
                    className="bg-[#FAF5EE] p-5 rounded-xl border border-[#D8C7B5] space-y-4 dorasani-form"
                  >
                    <fieldset className="space-y-2">
                      <legend className="text-xs font-semibold text-[#1A3B2B]">Your Rating *</legend>
                      <div className="flex flex-wrap gap-3">
                        {[5, 4, 3, 2, 1].map((starVal) => (
                          <label
                            key={starVal}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${reviewRating === starVal
                              ? 'bg-[#D0E9C0] border-[#285A3C] text-[#113520] font-bold'
                              : 'bg-white border-[#D8C7B5] text-[#4F6355]'
                              }`}
                          >
                            <input
                              type="radio"
                              name="reviewRating"
                              value={starVal}
                              checked={reviewRating === starVal}
                              onChange={() => setReviewRating(starVal)}
                              className="accent-[#285A3C]"
                            />
                            <span>
                              {starVal} Star{starVal > 1 ? 's' : ''}
                            </span>
                          </label>
                        ))}
                      </div>
                    </fieldset>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="review-name"
                          className="block text-xs font-semibold text-[#1A3B2B] mb-1"
                        >
                          Display Name *
                        </label>
                        <input
                          id="review-name"
                          name="reviewerName"
                          type="text"
                          required
                          autoComplete="name"
                          value={reviewName}
                          onChange={(e) => setReviewName(e.target.value)}
                          className="w-full bg-white border border-[#D8C7B5] rounded-lg px-3 py-2 text-xs text-[#1A3B2B]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="review-title"
                          className="block text-xs font-semibold text-[#1A3B2B] mb-1"
                        >
                          Headline (Optional)
                        </label>
                        <input
                          id="review-title"
                          name="reviewTitle"
                          type="text"
                          value={reviewTitle}
                          onChange={(e) => setReviewTitle(e.target.value)}
                          placeholder="e.g. Exquisite weave & rich zari"
                          className="w-full bg-white border border-[#D8C7B5] rounded-lg px-3 py-2 text-xs text-[#1A3B2B]"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="review-content"
                        className="block text-xs font-semibold text-[#1A3B2B] mb-1"
                      >
                        Your Review *
                      </label>
                      <textarea
                        id="review-content"
                        name="reviewContent"
                        rows={3}
                        required
                        value={reviewContent}
                        onChange={(e) => setReviewContent(e.target.value)}
                        placeholder="Describe the silk texture, drape, colour accuracy, and craftsmanship..."
                        className="w-full bg-white border border-[#D8C7B5] rounded-lg px-3 py-2 text-xs text-[#1A3B2B]"
                      />
                    </div>

                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setReviewFormOpen(false)}
                        className="px-4 py-2 rounded-lg border border-[#D8C7B5] bg-white text-xs font-semibold text-[#4F6355]"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={submittingReview}
                        className="px-5 py-2 rounded-lg bg-[#285A3C] hover:bg-[#1E432D] disabled:opacity-60 text-white text-xs font-semibold"
                      >
                        {submittingReview ? 'Submitting...' : 'Submit Review'}
                      </button>
                    </div>
                  </form>
                )}

                {reviews.length === 0 ? (
                  <div className="bg-[#FAF5EE] p-5 rounded-lg border border-[#D8C7B5] text-xs text-[#4F6355]">
                    <p className="font-semibold text-[#1A3B2B]">
                      No customer reviews published for this item yet.
                    </p>
                    <p className="mt-1">
                      Be the first patron to review this handloom piece.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {reviews.map((rev) => (
                      <div
                        key={rev.id}
                        className="bg-[#FAF5EE] p-4 rounded-lg border border-[#D8C7B5] space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-xs text-[#1A3B2B]">
                              {rev.reviewerName}
                            </span>
                            {rev.verifiedPurchase && (
                              <span className="text-[10px] font-semibold bg-[#D0E9C0] text-[#1A3B2B] px-2 py-0.5 rounded">
                                Verified Buyer
                              </span>
                            )}
                            {rev.status === 'pending' && (
                              <span className="text-[10px] font-semibold bg-amber-100 text-amber-900 border border-amber-200 px-2 py-0.5 rounded">
                                Pending Moderation
                              </span>
                            )}
                          </div>
                          <div className="flex items-center text-[#C99632]">
                            {Array.from({ length: Math.max(1, Math.round(rev.rating)) }).map((_, i) => (
                              <Star key={i} className="w-3.5 h-3.5 fill-current" />
                            ))}
                          </div>
                        </div>
                        {rev.title && (
                          <p className="font-semibold text-xs text-[#1A3B2B]">{rev.title}</p>
                        )}
                        {rev.content && <p className="text-xs text-[#4F6355]">{rev.content}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 4. You May Also Like Section */}
      {relatedProducts.length > 0 && (
        <div className="below-fold-section max-w-7xl mx-auto px-4 sm:px-8">
          <div className="text-center sm:text-left mb-6">
            <h2 className="font-serif-royal text-xl sm:text-2xl font-bold text-[#1A3B2B]">
              You May Also Like
            </h2>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-5">
            {relatedProducts.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </div>
      )}
      {isKidsWear && (
        <>
          <KidsSizeChartFloatingButton onClick={() => setKidsSizeChartOpen(true)} />
          <KidsSizeChartModal
            open={kidsSizeChartOpen}
            onClose={() => setKidsSizeChartOpen(false)}
            defaultStyle={kidsChartStyle}
            selectedSize={selectedSize}
            availableSizes={product.sizes || []}
            onSelectSize={handleSelectSize}
          />
        </>
      )}
    </div>
  );
};
