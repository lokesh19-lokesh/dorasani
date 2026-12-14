import React from 'react';
import { Link } from 'react-router-dom';
import { Sparkles, HeartHandshake, Award, ArrowRight } from 'lucide-react';
import { OptimizedPicture } from './OptimizedPicture';
import { useStore } from '../../context/StoreContext';
import { DEFAULT_FOUNDER_SECTION_CONFIG } from '../../types';

interface FounderSectionProps {
  variant?: 'home' | 'about';
}

export const FounderSection: React.FC<FounderSectionProps> = ({ variant = 'home' }) => {
  const isHome = variant === 'home';
  const { siteSettings } = useStore();
  const cfg = siteSettings.founderSectionConfig || DEFAULT_FOUNDER_SECTION_CONFIG;
  const storyParagraphs =
    cfg.storyParagraphs && cfg.storyParagraphs.length > 0
      ? cfg.storyParagraphs
      : DEFAULT_FOUNDER_SECTION_CONFIG.storyParagraphs;

  return (
    <section
      aria-labelledby="founder-section-heading"
      className={
        isHome
          ? 'below-fold-section max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 pb-12 sm:pb-16'
          : 'below-fold-section max-w-7xl mx-auto px-4 sm:px-8'
      }
    >
      <div className="bg-white rounded-2xl border border-[#D8C7B5] shadow-xs overflow-hidden">
        {/* Section Header Strip */}
        <div className="bg-gradient-to-r from-[#FAF5EE] via-[#D0E9C0]/35 to-[#FAF5EE] border-b border-[#E8DCCF] px-4 sm:px-10 py-5 sm:py-8 text-center">
          <div className="inline-flex items-center gap-2 text-[10.5px] sm:text-xs font-bold tracking-[0.2em] sm:tracking-[0.22em] text-[#285A3C] uppercase">
            <span className="text-[#C29336]">✦</span>
            <span>{cfg.eyebrowTag}</span>
            <span className="text-[#C29336]">✦</span>
          </div>
          <h2
            id="founder-section-heading"
            className="font-serif-royal text-xl sm:text-3xl lg:text-[34px] font-bold text-[#1A3B2B] mt-2 leading-tight tracking-tight max-w-3xl mx-auto"
          >
            {cfg.heading}
          </h2>
          <div className="flex items-center justify-center gap-2 mt-3">
            <div className="w-10 sm:w-14 h-px bg-[#C29336]/70" />
            <Sparkles className="w-3.5 h-3.5 text-[#C29336]" aria-hidden="true" />
            <div className="w-10 sm:w-14 h-px bg-[#C29336]/70" />
          </div>
        </div>

        {/* Main Editorial Split */}
        <div className="p-4 sm:p-8 lg:p-10 xl:p-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 xl:gap-12 items-start">
            {/* Founder Portrait & Highlights */}
            <div className="lg:col-span-5 lg:sticky lg:top-28 space-y-4">
              <div className="relative rounded-2xl overflow-hidden border border-[#D8C7B5] shadow-md bg-[#FAF5EE] max-w-[440px] mx-auto aspect-[3/4]">
                <OptimizedPicture
                  src={cfg.imageUrl}
                  alt={cfg.imageAlt}
                  width={960}
                  height={1280}
                  sizes="(max-width: 640px) 92vw, (max-width: 1024px) 440px, 420px"
                  loading="lazy"
                  pictureClassName="w-full h-full block"
                  className="w-full h-full object-cover object-top"
                />
                <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-[#1A3B2B]/95 via-[#1A3B2B]/55 to-transparent flex flex-col justify-end p-5 sm:p-6 text-white">
                  <span className="text-[11px] uppercase tracking-[0.2em] text-[#D0E9C0] font-semibold">
                    {cfg.roleLabel}
                  </span>
                  <p className="font-serif-royal text-2xl sm:text-[26px] font-bold text-[#FFF9F3] mt-0.5 leading-tight">
                    {cfg.name}
                  </p>
                  <p className="text-xs text-[#E3EFE0] mt-1">
                    {cfg.credentials}
                  </p>
                </div>
              </div>

              {/* Key Pillars Strip */}
              <div className="grid grid-cols-2 gap-2.5 sm:gap-3 max-w-[440px] mx-auto">
                <div className="rounded-xl bg-[#FAF5EE] border border-[#E8DCCF] p-3 sm:p-3.5 flex flex-col sm:flex-row items-start gap-2 sm:gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-[#D0E9C0] text-[#285A3C] flex items-center justify-center shrink-0">
                    <Award className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#1A3B2B] break-words">{cfg.pillar1Title}</p>
                    <p className="text-[11px] text-[#4F6355] leading-snug mt-0.5 break-words">
                      {cfg.pillar1Description}
                    </p>
                  </div>
                </div>
                <div className="rounded-xl bg-[#FAF5EE] border border-[#E8DCCF] p-3 sm:p-3.5 flex flex-col sm:flex-row items-start gap-2 sm:gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-[#D0E9C0] text-[#285A3C] flex items-center justify-center shrink-0">
                    <HeartHandshake className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#1A3B2B] break-words">{cfg.pillar2Title}</p>
                    <p className="text-[11px] text-[#4F6355] leading-snug mt-0.5 break-words">
                      {cfg.pillar2Description}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Founder Story Narrative */}
            <div className="lg:col-span-7 space-y-4 sm:space-y-5 text-sm sm:text-[15px] text-[#3A443D] leading-relaxed font-roboto-slab">
              {storyParagraphs.map((paragraph, pIdx) => (
                <p
                  key={pIdx}
                  className={
                    pIdx === 0
                      ? 'text-[#1A3B2B] font-medium text-[15px] sm:text-base leading-relaxed'
                      : undefined
                  }
                >
                  {paragraph}
                </p>
              ))}

              {cfg.quote && (
                <blockquote className="rounded-xl border-l-4 border-[#C29336] bg-[#FAF5EE] p-4 sm:p-5 text-[#1A3B2B] italic text-sm sm:text-[15px] leading-relaxed">
                  {cfg.quote}
                </blockquote>
              )}

              <div className="pt-2 flex flex-wrap items-center gap-3 font-poppins">
                {isHome ? (
                  <>
                    <Link
                      to="/about"
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#18482C] hover:bg-[#113520] text-white text-xs sm:text-sm font-semibold transition-colors shadow-xs"
                    >
                      <span>Our Full Story</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </Link>
                    <Link
                      to="/shop"
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg border border-[#D8C7B5] bg-[#FAF5EE] hover:bg-[#D0E9C0]/40 hover:border-[#285A3C] text-[#1A3B2B] text-xs sm:text-sm font-semibold transition-colors"
                    >
                      <span>Explore Collections</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </Link>
                  </>
                ) : (
                  <>
                    <Link
                      to="/collections/sarees"
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#285A3C] hover:bg-[#1E432D] text-white text-xs sm:text-sm font-semibold transition-colors shadow-xs"
                    >
                      <span>Shop Our Sarees</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </Link>
                    <Link
                      to="/contact"
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg border border-[#BCD8AA] bg-[#D0E9C0]/40 hover:bg-[#D0E9C0] text-[#1A3B2B] text-xs sm:text-sm font-semibold transition-colors"
                    >
                      <span>Connect With Our Boutique</span>
                    </Link>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
