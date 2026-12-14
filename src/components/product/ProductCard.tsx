import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ShoppingBag, Star } from 'lucide-react';
import { WishlistIcon } from '../common/WishlistIcon';
import { OptimizedPicture } from '../common/OptimizedPicture';
import type { Product } from '../../types';
import {
  getColorImage,
  getColorSwatchImage,
  getProductTypeLabel,
  getStockStatusMeta,
  getProductPriceRange,
  resolveProductVariantStock,
} from '../../types';
import { useStore } from '../../context/StoreContext';

interface ProductCardProps {
  product: Product;
  showRating?: boolean;
  showSku?: boolean;
  imageAspectRatio?: string;
  compact?: boolean;
}

export const ProductCard: React.FC<ProductCardProps> = ({
  product,
  showRating = false,
  showSku = false,
  imageAspectRatio,
  compact = false,
}) => {
  const { toggleWishlist, isInWishlist, addToCart, siteSettings } = useStore();
  const isWishlisted = isInWishlist(product.id);
  const priceRange = getProductPriceRange(product);
  const isKidsWear =
    product.categorySlug === 'kids-wear' ||
    product.productType === 'kids_wear' ||
    /kid/i.test(product.categorySlug) ||
    /kids/i.test(product.category);
  const initialColor = product.colors[0]?.name || 'Standard';
  const [activeColor, setActiveColor] = useState<string>(initialColor);
  const effectiveStock = resolveProductVariantStock(product, activeColor);
  const stockMeta = getStockStatusMeta(
    effectiveStock,
    product.inStock ? 'active' : 'out_of_stock'
  );
  const typeLabel = getProductTypeLabel(product.productType, siteSettings.productTypes);
  const activeImage = getColorImage(product, activeColor) || product.primaryImage;

  const productDetailUrl = `/products/${product.slug}${
    activeColor && activeColor !== 'Standard'
      ? `?color=${encodeURIComponent(activeColor)}`
      : ''
  }`;

  const handleAddToCart = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!product.inStock || stockMeta.isOutOfStock) return;
    const cartProduct =
      getColorImage(product, activeColor) !== product.primaryImage
        ? {
            ...product,
            primaryImage: getColorImage(product, activeColor),
          }
        : product;
    addToCart(cartProduct, activeColor, 1);
  };

  const handleToggleWishlist = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    toggleWishlist(product);
  };

  return (
    <div className="group bg-white rounded-lg border border-[#E8DCCF] hover:border-[#D8C7B5] hover:shadow-md transition-all duration-300 flex flex-col overflow-hidden relative h-full">
      {/* Image Container - Tall portrait aspect ratio + top alignment so model heads never crop */}
      <Link
        to={productDetailUrl}
        className={`relative block ${imageAspectRatio || (compact ? 'aspect-[3/4]' : 'aspect-[3/4]')} overflow-hidden bg-[#FAF5EE]`}
      >
        <OptimizedPicture
          key={activeImage}
          src={activeImage}
          alt={product.title}
          sizes="(max-width: 640px) 48vw, (max-width: 1024px) 32vw, 24vw"
          pictureClassName="block w-full h-full"
          className="w-full h-full object-cover object-top transition-transform duration-500 group-hover:scale-105"
          loading="lazy"
        />

        {/* Badges (Top Left) */}
        <div className="absolute top-1.5 left-1.5 sm:top-2 sm:left-2 flex flex-col gap-1 z-10">
          {stockMeta.isOutOfStock && (
            <span className={`bg-rose-700 text-white ${compact ? 'text-[8px] sm:text-[8.5px] px-1.5 py-0.5' : 'text-[9px] px-2 py-0.5'} font-bold rounded uppercase tracking-wider shadow-xs`}>
              OUT OF STOCK
            </span>
          )}
          {!stockMeta.isOutOfStock && stockMeta.isLowStock && (
            <span className={`bg-amber-600 text-white ${compact ? 'text-[8px] sm:text-[8.5px] px-1.5 py-0.5' : 'text-[9px] px-2 py-0.5'} font-bold rounded uppercase tracking-wider shadow-xs`}>
              {stockMeta.storefrontBadge}
            </span>
          )}
          {!stockMeta.isOutOfStock && product.isNew && (
            <span className={`bg-[#1E432D] text-white ${compact ? 'text-[8px] sm:text-[8.5px] px-1.5 py-0.5' : 'text-[9px] px-2 py-0.5'} font-bold rounded uppercase tracking-wider shadow-xs`}>
              NEW
            </span>
          )}
          {!stockMeta.isOutOfStock && product.isBestseller && !product.isNew && (
            <span className={`bg-[#1E432D] text-white ${compact ? 'text-[8px] sm:text-[8.5px] px-1.5 py-0.5' : 'text-[9px] px-2 py-0.5'} font-bold rounded uppercase tracking-wider shadow-xs`}>
              BESTSELLER
            </span>
          )}
        </div>

        {/* Wishlist Button (Top Right) */}
        <button
          type="button"
          onClick={handleToggleWishlist}
          aria-label={isWishlisted ? `Remove ${product.title} from wishlist` : `Add ${product.title} to wishlist`}
          aria-pressed={isWishlisted}
          className={`absolute top-1.5 right-1.5 sm:top-2 sm:right-2 ${
            compact ? 'w-6.5 h-6.5 sm:w-7 sm:h-7' : 'w-7.5 h-7.5 sm:w-8 sm:h-8'
          } rounded-full flex items-center justify-center transition-all duration-300 z-10 ${
            isWishlisted
              ? 'bg-white text-[#18482C] border border-[#BCD8AA] shadow-md scale-105'
              : 'bg-white/92 backdrop-blur-md text-[#18482C] hover:text-[#0D2818] border border-[#E8DCCF]/90 hover:bg-white shadow-2xs hover:scale-105 active:scale-95'
          }`}
        >
          <WishlistIcon
            className={compact ? 'w-3 h-3 sm:w-3.5 sm:h-3.5' : 'w-3.5 h-3.5 sm:w-4 sm:h-4'}
            filled={isWishlisted}
          />
        </button>
      </Link>

      {/* Content Details */}
      <div className={`${compact ? 'p-2 sm:p-2.5' : 'p-3 sm:p-3.5'} flex flex-col flex-1 justify-between bg-white`}>
        <div>
          {/* Rating if enabled */}
          {showRating && product.rating && (
            <div className="flex items-center gap-1 text-[11px] text-[#C29336] mb-1">
              <Star className="w-3 h-3 fill-current" />
              <span className="font-semibold">{product.rating}</span>
              <span className="text-[#8E9B92]">({product.reviewsCount})</span>
            </div>
          )}

          {/* Title */}
          <Link
            to={productDetailUrl}
            className={`block ${compact ? 'text-[11.5px] sm:text-[12.5px]' : 'text-xs sm:text-[13px]'} font-semibold text-[#1A3B2B] hover:text-[#285A3C] transition-colors line-clamp-1 leading-snug`}
          >
            {product.title}
          </Link>

          {showSku && product.sku && (
            <p className="text-[10px] font-mono font-semibold text-[#4F6355] mt-0.5 truncate">
              Code: {product.sku}
            </p>
          )}

          {/* Color Picture Swatches if product has multiple colors */}
          {product.colors && product.colors.length > 1 && (
            <div className="flex items-center gap-1.5 mt-1.5 mb-0.5">
              {product.colors.slice(0, 5).map((col, idx) => {
                const isSelected = activeColor === col.name;
                const swatchImg = getColorSwatchImage(product, col, idx);
                return (
                  <button
                    key={`${col.name}-${idx}`}
                    type="button"
                    title={col.name}
                    aria-label={`Select ${col.name}`}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setActiveColor(col.name);
                    }}
                    onMouseEnter={() => setActiveColor(col.name)}
                    className={`w-5 h-5 rounded-full overflow-hidden border transition-transform cursor-pointer bg-[#FAF5EE] shrink-0 ${
                      isSelected
                        ? 'ring-1.5 ring-[#285A3C] ring-offset-1 scale-110 border-[#285A3C]'
                        : 'border-[#D8C7B5] hover:scale-110 opacity-85 hover:opacity-100'
                    }`}
                    style={!swatchImg ? { backgroundColor: col.hex } : undefined}
                  >
                    {swatchImg && (
                      <img
                        src={swatchImg}
                        alt={col.name}
                        loading="lazy"
                        className="w-full h-full object-cover object-top"
                      />
                    )}
                  </button>
                );
              })}
              {product.colors.length > 5 && (
                <span className="text-[9px] text-[#7A8A7E] font-medium">
                  +{product.colors.length - 5}
                </span>
              )}
            </div>
          )}

          {/* Pricing Row */}
          <div className={`flex items-center gap-1 sm:gap-1.5 ${compact ? 'mt-1' : 'mt-1.5'} flex-wrap`}>
            {isKidsWear && priceRange.hasPriceRange ? (
              <span className={`${compact ? 'text-[11.5px] sm:text-xs' : 'text-xs sm:text-sm'} font-bold text-[#1A3B2B]`}>
                From ₹{priceRange.minPrice.toLocaleString('en-IN')}
              </span>
            ) : (
              <span className={`${compact ? 'text-[11.5px] sm:text-xs' : 'text-xs sm:text-sm'} font-bold text-[#1A3B2B]`}>
                ₹{product.price.toLocaleString('en-IN')}
              </span>
            )}
            {product.mrp > product.price && (
              <span className="text-[9.5px] sm:text-[10px] text-[#8E9B92] line-through">
                ₹{product.mrp.toLocaleString('en-IN')}
              </span>
            )}
            {product.discountPercent ? (
              <span className="text-[8px] sm:text-[8.5px] font-bold text-[#1A3B2B] bg-[#D0E9C0] px-1 sm:px-1.5 py-0.2 sm:py-0.5 rounded">
                {product.discountPercent}% OFF
              </span>
            ) : null}
            {isKidsWear && product.sizes && product.sizes.length > 1 && (
              <span className="text-[8px] sm:text-[8.5px] font-medium text-[#4F6355] bg-[#FAF5EE] border border-[#D8C7B5] px-1 py-0.2 rounded ml-auto">
                {product.sizes.length} Sizes
              </span>
            )}
          </div>

          {!stockMeta.isOutOfStock && stockMeta.isLowStock && (
            <p className="text-[9.5px] sm:text-[10px] font-semibold text-amber-700 mt-1 line-clamp-1">
              Only {stockMeta.qty} left ({stockMeta.shortageCount} less than 3)
            </p>
          )}
          {stockMeta.isOutOfStock && (
            <p className="text-[9.5px] sm:text-[10px] font-semibold text-rose-700 mt-1 line-clamp-1">
              Currently out of stock
            </p>
          )}
        </div>

        {/* Bottom Action Row: Fabric Tag + Cart Button */}
        <div className={`flex items-center justify-between ${compact ? 'mt-2 pt-1.5' : 'mt-3 pt-2'} border-t border-[#F5EFE6]`}>
          <span className={`${compact ? 'text-[9px] sm:text-[10px]' : 'text-[10px] sm:text-[11px]'} text-[#7A8A7E] font-medium tracking-wide uppercase truncate max-w-[70%]`}>
            {product.fabric || typeLabel || product.category}
          </span>

          {/* Add to Bag Button */}
          <button
            type="button"
            disabled={!product.inStock || stockMeta.isOutOfStock}
            onClick={handleAddToCart}
            className={`${compact ? 'w-6 h-6 sm:w-6.5 sm:h-6.5' : 'w-7 h-7 sm:w-7.5 sm:h-7.5'} rounded border border-[#BCD8AA] bg-[#F3F8F1]/60 hover:bg-[#285A3C] text-[#285A3C] hover:text-white disabled:opacity-40 disabled:hover:bg-[#F3F8F1]/60 disabled:hover:text-[#285A3C] disabled:cursor-not-allowed flex items-center justify-center transition-all duration-200 shrink-0`}
            aria-label={product.inStock && !stockMeta.isOutOfStock ? `Add ${product.title} to bag` : `${product.title} is out of stock`}
          >
            <ShoppingBag className={`${compact ? 'w-3 h-3' : 'w-3.5 h-3.5'}`} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};
