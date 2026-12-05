import React, { useEffect, useState } from 'react';
import { Ruler, X, Check } from 'lucide-react';
import {
  KIDS_SIZE_CHARTS,
  KIDS_SIZE_CHART_ORDER,
  findKidsSizeChartRow,
  normalizeKidsSizeToken,
  type KidsSizeChartStyleId,
} from '../../data/kidsSizeChart';

interface KidsSizeChartModalProps {
  open: boolean;
  onClose: () => void;
  defaultStyle?: KidsSizeChartStyleId;
  selectedSize?: string;
  availableSizes?: string[];
  onSelectSize?: (sizeName: string) => void;
}

export const KidsSizeChartFloatingButton: React.FC<{
  onClick: () => void;
  label?: string;
}> = ({ onClick, label = 'Size Chart' }) => (
  <button
    type="button"
    onClick={onClick}
    aria-label="Open Kids Wear Size Chart"
    title="View Kids Wear Size Chart"
    className="fixed left-4 sm:left-6 bottom-[74px] lg:bottom-6 z-40 inline-flex items-center gap-2 px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-full bg-[#285A3C] hover:bg-[#1E432D] text-white border border-[#C29336]/80 shadow-[0_6px_20px_rgba(26,59,43,0.34)] text-xs sm:text-[13px] font-bold tracking-wide transition-all duration-200 hover:scale-105 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C29336] focus-visible:ring-offset-2 cursor-pointer"
  >
    <Ruler className="w-4 h-4 text-[#EDE2D4] shrink-0" aria-hidden="true" />
    <span>{label}</span>
  </button>
);

export const KidsSizeChartModal: React.FC<KidsSizeChartModalProps> = ({
  open,
  onClose,
  defaultStyle = 'full_frock',
  selectedSize,
  availableSizes = [],
  onSelectSize,
}) => {
  const [activeChartId, setActiveChartId] = useState<KidsSizeChartStyleId>(defaultStyle);

  useEffect(() => {
    if (open) {
      setActiveChartId(defaultStyle);
    }
  }, [open, defaultStyle]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const chart = KIDS_SIZE_CHARTS[activeChartId];
  const selectedToken = normalizeKidsSizeToken(selectedSize);
  const selectedMeasurement = findKidsSizeChartRow(activeChartId, selectedSize);

  const findMatchingAvailableSize = (shortKey: string): string | undefined =>
    availableSizes.find((s) => normalizeKidsSizeToken(s) === shortKey);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="kids-size-chart-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-2xl bg-[#FAF5EE] border border-[#D8C7B5] rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[90vh] sm:max-h-[86vh] overflow-hidden animate-in fade-in duration-150">
        {/* Header */}
        <div className="bg-[#285A3C] text-white px-4 sm:px-6 py-3.5 sm:py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-white/15 flex items-center justify-center shrink-0">
              <Ruler className="w-4 h-4 text-[#EDE2D4]" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="kids-size-chart-title"
                className="font-serif-royal text-base sm:text-lg font-bold tracking-wide truncate"
              >
                Kids Wear Size Chart
              </h2>
              <p className="text-[11px] text-[#D0E9C0] truncate">
                DORASANI Standard Garment Measurements (in Inches)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close kids size chart"
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Garment Type Tabs (Scrollable horizontally on mobile 360px, wrapped cleanly on desktop) */}
        <div className="bg-white border-b border-[#E8DCCF] px-3 sm:px-6 py-2.5 shrink-0">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap">
            {KIDS_SIZE_CHART_ORDER.map((id) => {
              const item = KIDS_SIZE_CHARTS[id];
              const isActive = activeChartId === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveChartId(id)}
                  className={`px-3 py-1.5 rounded-full text-[11px] sm:text-xs font-semibold whitespace-nowrap border transition-all shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-[#285A3C] text-white border-[#285A3C] shadow-2xs'
                      : 'bg-[#FAF5EE] text-[#1A3B2B] border-[#D8C7B5] hover:border-[#285A3C]'
                  }`}
                >
                  {item.shortLabel}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-3.5 sm:px-6 py-3.5 sm:py-4 space-y-3">
          {/* Active Chart Title & Selected Size Quick Summary */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-white rounded-xl border border-[#E8DCCF] p-3">
            <div>
              <h3 className="text-xs sm:text-sm font-bold text-[#1A3B2B] uppercase tracking-wide">
                {chart.title}
              </h3>
              <p className="text-[11px] text-[#4F6355] mt-0.5">{chart.subtitle}</p>
            </div>

            {selectedMeasurement && (
              <div className="inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#F3F8F1] border border-[#BCD8AA] text-[11px] font-semibold text-[#1A3B2B] shrink-0">
                <span className="text-[#285A3C] font-bold">{selectedSize}:</span>
                {chart.type === 'frock' ? (
                  <span>
                    Length {selectedMeasurement.length}&quot; • Chest {selectedMeasurement.chest}&quot;
                  </span>
                ) : (
                  <span>
                    Top {selectedMeasurement.topLength}&quot; • Chest {selectedMeasurement.chest}&quot; • Skirt{' '}
                    {selectedMeasurement.skirtLength}&quot;
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Responsive Table */}
          <div className="rounded-xl border border-[#D8C7B5] bg-white overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-center border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-[#285A3C] text-white">
                    <th className="py-2.5 px-2.5 sm:px-4 text-left font-bold uppercase tracking-wider text-[10px] sm:text-xs whitespace-nowrap">
                      Size
                    </th>
                    {chart.type === 'frock' ? (
                      <>
                        <th className="py-2.5 px-2 sm:px-4 font-bold uppercase tracking-wider text-[10px] sm:text-xs whitespace-nowrap">
                          Length <span className="font-normal opacity-85">(in)</span>
                        </th>
                        <th className="py-2.5 px-2 sm:px-4 font-bold uppercase tracking-wider text-[10px] sm:text-xs whitespace-nowrap">
                          Chest <span className="font-normal opacity-85">(in)</span>
                        </th>
                      </>
                    ) : (
                      <>
                        <th className="py-2.5 px-2 sm:px-3 font-bold uppercase tracking-wider text-[10px] sm:text-xs whitespace-nowrap">
                          Top Len <span className="font-normal opacity-85">(in)</span>
                        </th>
                        <th className="py-2.5 px-2 sm:px-3 font-bold uppercase tracking-wider text-[10px] sm:text-xs whitespace-nowrap">
                          Chest <span className="font-normal opacity-85">(in)</span>
                        </th>
                        <th className="py-2.5 px-2 sm:px-3 font-bold uppercase tracking-wider text-[10px] sm:text-xs whitespace-nowrap">
                          Skirt Len <span className="font-normal opacity-85">(in)</span>
                        </th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDE2D4]">
                  {chart.rows.map((row, idx) => {
                    const isSelectedRow = Boolean(selectedToken && row.shortKey === selectedToken);
                    const matchedProductSize = findMatchingAvailableSize(row.shortKey);
                    const canClickRow = Boolean(onSelectSize && matchedProductSize);

                    return (
                      <tr
                        key={row.shortKey}
                        onClick={() => {
                          if (canClickRow && matchedProductSize) {
                            onSelectSize?.(matchedProductSize);
                            onClose();
                          }
                        }}
                        className={`transition-colors ${
                          isSelectedRow
                            ? 'bg-[#D0E9C0]/60 font-bold text-[#1A3B2B]'
                            : idx % 2 === 0
                            ? 'bg-white text-[#1A3B2B]'
                            : 'bg-[#FAF5EE]/55 text-[#1A3B2B]'
                        } ${canClickRow ? 'hover:bg-[#F3F8F1] cursor-pointer' : ''}`}
                      >
                        <td className="py-2 px-2.5 sm:px-4 text-left whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-xs sm:text-sm text-[#1A3B2B]">
                              {row.shortKey}
                            </span>
                            <span className="hidden sm:inline text-[11px] text-[#647268] font-normal">
                              ({row.sizeLabel})
                            </span>
                            {isSelectedRow && (
                              <span className="inline-flex items-center gap-0.5 text-[9px] font-bold bg-[#285A3C] text-white px-1.5 py-0.5 rounded-full">
                                <Check className="w-2.5 h-2.5" />
                                <span>Selected</span>
                              </span>
                            )}
                          </div>
                        </td>
                        {chart.type === 'frock' ? (
                          <>
                            <td className="py-2 px-2 sm:px-4 font-semibold tabular-nums">
                              {row.length}&quot;
                            </td>
                            <td className="py-2 px-2 sm:px-4 font-semibold tabular-nums">
                              {row.chest}&quot;
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="py-2 px-2 sm:px-3 font-semibold tabular-nums">
                              {row.topLength}&quot;
                            </td>
                            <td className="py-2 px-2 sm:px-3 font-semibold tabular-nums">
                              {row.chest}&quot;
                            </td>
                            <td className="py-2 px-2 sm:px-3 font-semibold tabular-nums">
                              {row.skirtLength}&quot;
                            </td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Measurement Note */}
          <div className="rounded-lg border border-[#E8DCCF] bg-white px-3 py-2 text-[11px] text-[#4F6355] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
            <span>
              • Chest is measured all around (1&quot; below armhole). Allow ±0.5&quot; handloom tailoring margin.
            </span>
            {onSelectSize && availableSizes.length > 0 && (
              <span className="text-[#285A3C] font-semibold shrink-0">
                Tip: Tap an available row to select size
              </span>
            )}
          </div>
        </div>

        {/* Footer Action */}
        <div className="bg-white border-t border-[#E8DCCF] px-4 sm:px-6 py-2.5 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-5 py-2 rounded-lg bg-[#285A3C] hover:bg-[#1E432D] text-white text-xs font-bold transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
