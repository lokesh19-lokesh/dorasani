import React, { Suspense, lazy, useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { Search, ShoppingBag, User, Menu, X, ShieldCheck, Loader2 } from 'lucide-react';
import { WishlistIcon } from './WishlistIcon';
import { useStore } from '../../context/StoreContext';
import { getRoleConfig } from '../../utils/rolePermissions';
import { OptimizedPicture } from './OptimizedPicture';
import { productService } from '../../services/productService';
import type { Product } from '../../types';

const MobileDrawer = lazy(() =>
  import('./MobileDrawer').then((m) => ({ default: m.MobileDrawer }))
);

interface HeaderProps {
  onOpenCart: () => void;
}

export const Header: React.FC<HeaderProps> = ({ onOpenCart }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Product[]>([]);
  const [searchingLive, setSearchingLive] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [hasOpenedMenu, setHasOpenedMenu] = useState(false);
  const [isSearchExpandedMobile, setIsSearchExpandedMobile] = useState(false);
  const desktopSearchContainerRef = useRef<HTMLDivElement>(null);
  const mobileSearchContainerRef = useRef<HTMLDivElement>(null);

  const { cartCount, wishlistCount, user } = useStore();
  const navigate = useNavigate();
  const location = useLocation();

  // Close dropdown on route change
  useEffect(() => {
    setShowDropdown(false);
    setIsSearchExpandedMobile(false);
  }, [location.pathname, location.search]);

  // Close dropdown on outside click or Escape
  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const inDesktop = desktopSearchContainerRef.current?.contains(target);
      const inMobile = mobileSearchContainerRef.current?.contains(target);
      if (!inDesktop && !inMobile) {
        setShowDropdown(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowDropdown(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Debounced live product search by Name OR Code (SKU)
  useEffect(() => {
    const clean = searchQuery.trim();
    if (clean.length < 2) {
      setSearchResults([]);
      setSearchingLive(false);
      return;
    }

    let cancelled = false;
    setSearchingLive(true);
    const timer = window.setTimeout(() => {
      productService
        .getProducts({ search: clean, limit: 6 })
        .then((res) => {
          if (cancelled) return;
          setSearchResults(res.products);
        })
        .catch(() => {
          if (!cancelled) setSearchResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingLive(false);
        });
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = searchQuery.trim();
    if (clean) {
      // If user entered an exact product code match, go directly to the product or search results
      setShowDropdown(false);
      setIsSearchExpandedMobile(false);
      navigate(`/search?q=${encodeURIComponent(clean)}`);
    }
  };

  const renderLiveDropdown = () => {
    const clean = searchQuery.trim();
    if (!showDropdown || clean.length < 2) return null;

    return (
      <div className="absolute left-0 right-0 top-full mt-1.5 bg-white rounded-2xl border border-[#D8C7B5] shadow-xl overflow-hidden z-50">
        {searchingLive ? (
          <div className="flex items-center justify-center gap-2 py-4 px-4 text-xs text-[#4F6355]">
            <Loader2 className="w-4 h-4 animate-spin text-[#285A3C]" />
            <span>Searching by name &amp; code...</span>
          </div>
        ) : searchResults.length === 0 ? (
          <div className="py-4 px-4 text-center text-xs text-[#647268]">
            No matches found for &ldquo;<strong className="text-[#1A3B2B]">{clean}</strong>&rdquo;. Try product name or code (e.g. <span className="font-mono font-semibold">DOR-322</span>).
          </div>
        ) : (
          <div className="divide-y divide-[#F3ECE2] max-h-[340px] overflow-y-auto">
            {searchResults.map((p) => (
              <Link
                key={p.id}
                to={`/products/${p.slug}`}
                onClick={() => {
                  setShowDropdown(false);
                  setIsSearchExpandedMobile(false);
                }}
                className="flex items-center gap-3 px-3.5 py-2.5 hover:bg-[#FAF5EE] transition-colors text-left"
              >
                <img
                  src={p.primaryImage}
                  alt={p.title}
                  className="w-10 h-12 rounded-md object-cover object-top border border-[#E8DCCF] bg-[#FAF5EE] shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[#1A3B2B] truncate">{p.title}</p>
                  <div className="flex items-center gap-2 mt-0.5">
                    {p.sku && (
                      <span className="inline-block text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-[#F3F8F1] text-[#285A3C] border border-[#BCD8AA]">
                        {p.sku}
                      </span>
                    )}
                    <span className="text-[11px] font-bold text-[#1A3B2B]">
                      ₹{p.price.toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>
              </Link>
            ))}
            <button
              type="button"
              onClick={() => {
                setShowDropdown(false);
                setIsSearchExpandedMobile(false);
                navigate(`/search?q=${encodeURIComponent(clean)}`);
              }}
              className="w-full py-2.5 px-4 text-center text-xs font-bold text-[#285A3C] bg-[#FAF5EE]/80 hover:bg-[#D0E9C0]/40 transition-colors cursor-pointer"
            >
              View all results for &ldquo;{clean}&rdquo; →
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <header className="bg-transparent transition-all duration-200 relative z-20 w-full">
        {/* Main Balanced Navbar Header */}
        <div className="w-full max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-12 py-2 sm:py-2.5 relative z-10">
          <div className="flex items-center justify-between gap-4 lg:gap-8">
            {/* Left: Mobile Hamburger & DORASANI Brand Logo */}
            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setHasOpenedMenu(true);
                  setIsMobileMenuOpen(true);
                }}
                className="lg:hidden p-1.5 -ml-1 text-[#113520] hover:text-[#06180c] transition-colors"
                aria-label="Open menu"
              >
                <Menu className="w-6 h-6" aria-hidden="true" />
              </button>

              <Link
                to="/"
                className="flex items-center py-0.5 group transition-transform duration-300 hover:scale-102"
              >
                <OptimizedPicture
                  src="/assets/logo.png"
                  alt="DORASANI — A Symbol of Tradition"
                  width={921}
                  height={427}
                  sizes="(max-width: 640px) 100px, 140px"
                  loading="eager"
                  pictureClassName="inline-flex items-center shrink-0"
                  className="h-11 sm:h-13 md:h-14 lg:h-15 xl:h-16 w-auto object-contain"
                />
              </Link>
            </div>

            {/* Center: Desktop Search Bar (Generous width, perfectly centered) */}
            <div ref={desktopSearchContainerRef} className="hidden lg:flex flex-1 max-w-md xl:max-w-lg mx-auto relative">
              <search className="w-full">
                <form
                  onSubmit={handleSearchSubmit}
                  className="relative w-full flex items-center"
                >
                  <label htmlFor="desktop-catalog-search" className="sr-only">
                    Search products by name or code
                  </label>
                  <input
                    id="desktop-catalog-search"
                    type="search"
                    placeholder="Search by name or code (e.g. Silk, DOR-322)..."
                    value={searchQuery}
                    onFocus={() => setShowDropdown(true)}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setShowDropdown(true);
                    }}
                    className="w-full bg-white/95 hover:bg-white focus:bg-white border border-[#8ec893] rounded-full py-2 pl-9 pr-4 text-xs text-[#113520] placeholder:text-[#3f654b] focus:outline-none focus:border-[#113520] focus:ring-1 focus:ring-[#113520] transition-all shadow-xs backdrop-blur-xs font-medium"
                  />
                  <button
                    type="submit"
                    aria-label="Submit search"
                    className="absolute left-3 text-[#18482C] hover:text-[#0D2818] cursor-pointer"
                  >
                    <Search className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </form>
              </search>
              {renderLiveDropdown()}
            </div>

            {/* Right: Search Toggle (Mobile) and Account, Wishlist, Bag Action Group */}
            <div className="flex items-center space-x-2 sm:space-x-3 shrink-0 justify-end">
              {/* Mobile Search Icon Toggle */}
              <button
                type="button"
                onClick={() => setIsSearchExpandedMobile(!isSearchExpandedMobile)}
                className="lg:hidden p-1.5 text-[#113520] hover:text-[#06180c] transition-colors"
                aria-label="Toggle Search"
                aria-expanded={isSearchExpandedMobile}
              >
                <Search className="w-5 h-5" aria-hidden="true" />
              </button>

              {/* Desktop & Tablet Account, Wishlist, Bag Action Group */}
              <div className="hidden sm:flex items-center space-x-1 sm:space-x-1.5 bg-white/90 backdrop-blur-md px-3.5 py-1.5 rounded-full border border-[#8ec893] shadow-xs">
                {user?.isAdmin && (
                  <>
                    <Link
                      to="/admin"
                      className="flex items-center gap-1 px-2 py-0.5 text-[#113520] bg-[#D0E9C0]/70 hover:bg-[#D0E9C0] transition-colors rounded-full font-bold"
                      title={`Open ${getRoleConfig(user.role).portalTitle}`}
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-[#18482C]" />
                      <span className="text-[11px] tracking-wider">
                        {getRoleConfig(user.role).shortNavLabel}
                      </span>
                    </Link>
                    <span className="text-[#18482C]/25 text-xs">|</span>
                  </>
                )}

                {/* Account Link */}
                <Link
                  to={user ? '/account' : '/login'}
                  className="flex items-center gap-1.5 px-2 py-0.5 text-[#18482C] hover:text-[#0D2818] transition-colors rounded-full hover:bg-white/70"
                  title={user ? `Signed in as ${user.fullName}` : 'Login / Register'}
                >
                  <User className="w-4 h-4 stroke-[2]" />
                  <span className="text-[11.5px] font-semibold tracking-wider">
                    {user ? 'Account' : 'Login'}
                  </span>
                </Link>

                <span className="text-[#18482C]/25 text-xs">|</span>

                {/* Wishlist Link */}
                <Link
                  to="/wishlist"
                  className="flex items-center gap-1.5 px-2 py-0.5 text-[#18482C] hover:text-[#0D2818] transition-colors rounded-full hover:bg-white/70 relative"
                  title="View Wishlist"
                >
                  <div className="relative">
                    <WishlistIcon className="w-4 h-4 text-[#18482C]" strokeWidth={1.75} />
                    {wishlistCount > 0 && (
                      <span className="absolute -top-1.5 -right-2 bg-[#18482C] text-white text-[9px] font-bold w-3.5 h-3.5 rounded-full flex items-center justify-center">
                        {wishlistCount}
                      </span>
                    )}
                  </div>
                  <span className="text-[11.5px] font-semibold tracking-wider">
                    Wishlist
                  </span>
                </Link>

                <span className="text-[#18482C]/25 text-xs">|</span>

                {/* Bag (Cart) Button */}
                <button
                  type="button"
                  onClick={onOpenCart}
                  className="flex items-center gap-1.5 px-2 py-0.5 text-[#18482C] hover:text-[#0D2818] transition-colors rounded-full hover:bg-white/70 relative"
                  aria-label="View Shopping Bag"
                >
                  <div className="relative">
                    <ShoppingBag className="w-4 h-4 stroke-[2]" />
                    {cartCount > 0 && (
                      <span className="absolute -top-1.5 -right-2 bg-[#18482C] text-white text-[9px] font-bold w-3.5 h-3.5 rounded-full flex items-center justify-center">
                        {cartCount}
                      </span>
                    )}
                  </div>
                  <span className="text-[11.5px] font-semibold tracking-wider">
                    Bag
                  </span>
                </button>
              </div>

              {/* Mobile Wishlist & Cart Icons */}
              <div className="sm:hidden flex items-center space-x-1">
                <Link
                  to="/wishlist"
                  className="p-2 text-[#18482C] relative min-w-[40px] min-h-[40px] flex items-center justify-center"
                  title="View Wishlist"
                  aria-label="View Wishlist"
                >
                  <WishlistIcon className="w-5 h-5 text-[#18482C]" strokeWidth={1.75} />
                  {wishlistCount > 0 && (
                    <span className="absolute top-0.5 right-0.5 bg-[#18482C] text-white text-[8.5px] font-bold w-3.5 h-3.5 rounded-full flex items-center justify-center">
                      {wishlistCount}
                    </span>
                  )}
                </Link>
                <button
                  type="button"
                  onClick={onOpenCart}
                  className="p-2 text-[#18482C] relative min-w-[40px] min-h-[40px] flex items-center justify-center"
                  aria-label="View Shopping Bag"
                >
                  <ShoppingBag className="w-5 h-5 stroke-[1.8]" />
                  {cartCount > 0 && (
                    <span className="absolute top-0.5 right-0.5 bg-[#18482C] text-white text-[8.5px] font-bold w-3.5 h-3.5 rounded-full flex items-center justify-center">
                      {cartCount}
                    </span>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Mobile Expandable Search Bar */}
          {isSearchExpandedMobile && (
            <div ref={mobileSearchContainerRef} className="lg:hidden mt-2.5 pt-2.5 border-t border-[#E8DCCF] relative">
              <search>
                <form onSubmit={handleSearchSubmit} className="relative flex items-center">
                  <label htmlFor="mobile-catalog-search" className="sr-only">
                    Search products by name or code
                  </label>
                  <input
                    id="mobile-catalog-search"
                    type="search"
                    placeholder="Search by name or code (e.g. DOR-322)..."
                    value={searchQuery}
                    onFocus={() => setShowDropdown(true)}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setShowDropdown(true);
                    }}
                    autoFocus
                    className="w-full bg-white border border-[#D8C7B5] rounded-full py-2 pl-9 pr-10 text-sm text-[#18482C] focus:outline-none focus:border-[#18482C]"
                  />
                  <button
                    type="submit"
                    aria-label="Submit mobile search"
                    className="absolute left-3.5 text-[#647268]"
                  >
                    <Search className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsSearchExpandedMobile(false);
                      setShowDropdown(false);
                    }}
                    aria-label="Close search"
                    className="absolute right-3 p-1 text-[#647268]"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </form>
              </search>
              {renderLiveDropdown()}
            </div>
          )}
        </div>
      </header>

      {/* Mobile Drawer */}
      {hasOpenedMenu && (
        <Suspense fallback={null}>
          <MobileDrawer
            isOpen={isMobileMenuOpen}
            onClose={() => setIsMobileMenuOpen(false)}
          />
        </Suspense>
      )}
    </>
  );
};
