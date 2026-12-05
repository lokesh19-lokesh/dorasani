export type KidsSizeChartStyleId =
  | 'midi_frock'
  | 'full_frock'
  | 'crop_top_skirt'
  | 'normal_top_skirt';

export interface KidsAgePresetOption {
  label: string;
  shortKey: string;
  priceRatio: number;
}

export const KIDS_STANDARD_AGE_SIZES: KidsAgePresetOption[] = [
  { label: '0-3 Months', shortKey: '0-3m', priceRatio: 0.72 },
  { label: '3-6 Months', shortKey: '3-6m', priceRatio: 0.76 },
  { label: '6-12 Months', shortKey: '6-12m', priceRatio: 0.8 },
  { label: '1-2 Years', shortKey: '1-2yrs', priceRatio: 0.85 },
  { label: '2-3 Years', shortKey: '2-3yrs', priceRatio: 0.9 },
  { label: '3-4 Years', shortKey: '3-4yrs', priceRatio: 0.95 },
  { label: '4-5 Years', shortKey: '4-5yrs', priceRatio: 1.0 },
  { label: '5-6 Years', shortKey: '5-6yrs', priceRatio: 1.05 },
  { label: '6-7 Years', shortKey: '6-7yrs', priceRatio: 1.1 },
  { label: '7-8 Years', shortKey: '7-8yrs', priceRatio: 1.15 },
  { label: '8-9 Years', shortKey: '8-9yrs', priceRatio: 1.2 },
  { label: '9-10 Years', shortKey: '9-10yrs', priceRatio: 1.25 },
];

export interface KidsSizeMeasurementRow {
  shortKey: string;
  sizeLabel: string;
  chest: number;
  length?: number;
  topLength?: number;
  skirtLength?: number;
}

export interface KidsSizeChartSpec {
  id: KidsSizeChartStyleId;
  shortLabel: string;
  title: string;
  subtitle: string;
  type: 'frock' | 'two_piece';
  rows: KidsSizeMeasurementRow[];
}

export const KIDS_SIZE_CHARTS: Record<KidsSizeChartStyleId, KidsSizeChartSpec> = {
  midi_frock: {
    id: 'midi_frock',
    shortLabel: 'Midi Frock',
    title: 'Midi Length Frock',
    subtitle: 'Knee-to-calf length ethnic frock & pattu dress measurements (in Inches)',
    type: 'frock',
    rows: [
      { shortKey: '0-3m', sizeLabel: '0-3 Months', length: 14, chest: 17 },
      { shortKey: '3-6m', sizeLabel: '3-6 Months', length: 16, chest: 18 },
      { shortKey: '6-12m', sizeLabel: '6-12 Months', length: 18, chest: 19 },
      { shortKey: '1-2yrs', sizeLabel: '1-2 Years', length: 20, chest: 21 },
      { shortKey: '2-3yrs', sizeLabel: '2-3 Years', length: 22, chest: 22 },
      { shortKey: '3-4yrs', sizeLabel: '3-4 Years', length: 24, chest: 23 },
      { shortKey: '4-5yrs', sizeLabel: '4-5 Years', length: 26, chest: 24 },
      { shortKey: '5-6yrs', sizeLabel: '5-6 Years', length: 28, chest: 25 },
      { shortKey: '6-7yrs', sizeLabel: '6-7 Years', length: 30, chest: 26 },
      { shortKey: '7-8yrs', sizeLabel: '7-8 Years', length: 32, chest: 27 },
      { shortKey: '8-9yrs', sizeLabel: '8-9 Years', length: 34, chest: 28 },
      { shortKey: '9-10yrs', sizeLabel: '9-10 Years', length: 36, chest: 28 },
    ],
  },
  full_frock: {
    id: 'full_frock',
    shortLabel: 'Full Length Frock',
    title: 'Full Length Frock',
    subtitle: 'Ankle-length traditional silk frock & gown measurements (in Inches)',
    type: 'frock',
    rows: [
      { shortKey: '0-3m', sizeLabel: '0-3 Months', length: 16, chest: 17 },
      { shortKey: '3-6m', sizeLabel: '3-6 Months', length: 18, chest: 18 },
      { shortKey: '6-12m', sizeLabel: '6-12 Months', length: 20, chest: 19 },
      { shortKey: '1-2yrs', sizeLabel: '1-2 Years', length: 23, chest: 21 },
      { shortKey: '2-3yrs', sizeLabel: '2-3 Years', length: 25, chest: 22 },
      { shortKey: '3-4yrs', sizeLabel: '3-4 Years', length: 28, chest: 23 },
      { shortKey: '4-5yrs', sizeLabel: '4-5 Years', length: 30, chest: 24 },
      { shortKey: '5-6yrs', sizeLabel: '5-6 Years', length: 33, chest: 25 },
      { shortKey: '6-7yrs', sizeLabel: '6-7 Years', length: 36, chest: 26 },
      { shortKey: '7-8yrs', sizeLabel: '7-8 Years', length: 38, chest: 27 },
      { shortKey: '8-9yrs', sizeLabel: '8-9 Years', length: 40, chest: 28 },
      { shortKey: '9-10yrs', sizeLabel: '9-10 Years', length: 42, chest: 28 },
    ],
  },
  crop_top_skirt: {
    id: 'crop_top_skirt',
    shortLabel: 'Crop Top & Skirt',
    title: 'Crop Top and Full Length Skirt',
    subtitle: 'Kids lehenga choli & cropped blouse pattu pavadai set (in Inches)',
    type: 'two_piece',
    rows: [
      { shortKey: '0-3m', sizeLabel: '0-3 Months', topLength: 6, chest: 17, skirtLength: 12 },
      { shortKey: '3-6m', sizeLabel: '3-6 Months', topLength: 7, chest: 18, skirtLength: 14 },
      { shortKey: '6-12m', sizeLabel: '6-12 Months', topLength: 8, chest: 19, skirtLength: 16 },
      { shortKey: '1-2yrs', sizeLabel: '1-2 Years', topLength: 8, chest: 21, skirtLength: 18 },
      { shortKey: '2-3yrs', sizeLabel: '2-3 Years', topLength: 10, chest: 22, skirtLength: 20 },
      { shortKey: '3-4yrs', sizeLabel: '3-4 Years', topLength: 11, chest: 23, skirtLength: 22 },
      { shortKey: '4-5yrs', sizeLabel: '4-5 Years', topLength: 11.5, chest: 24, skirtLength: 24 },
      { shortKey: '5-6yrs', sizeLabel: '5-6 Years', topLength: 12, chest: 25, skirtLength: 26 },
      { shortKey: '6-7yrs', sizeLabel: '6-7 Years', topLength: 13, chest: 26, skirtLength: 28 },
      { shortKey: '7-8yrs', sizeLabel: '7-8 Years', topLength: 14, chest: 27, skirtLength: 30 },
      { shortKey: '8-9yrs', sizeLabel: '8-9 Years', topLength: 15, chest: 28, skirtLength: 32 },
      { shortKey: '9-10yrs', sizeLabel: '9-10 Years', topLength: 16, chest: 28, skirtLength: 34 },
    ],
  },
  normal_top_skirt: {
    id: 'normal_top_skirt',
    shortLabel: 'Normal Top & Skirt',
    title: 'Normal Top and Full Length Skirt',
    subtitle: 'Classic long-blouse pattu pavadai & langa voni set (in Inches)',
    type: 'two_piece',
    rows: [
      { shortKey: '0-3m', sizeLabel: '0-3 Months', topLength: 8, chest: 17, skirtLength: 12 },
      { shortKey: '3-6m', sizeLabel: '3-6 Months', topLength: 9, chest: 18, skirtLength: 14 },
      { shortKey: '6-12m', sizeLabel: '6-12 Months', topLength: 10, chest: 19, skirtLength: 16 },
      { shortKey: '1-2yrs', sizeLabel: '1-2 Years', topLength: 11, chest: 21, skirtLength: 18 },
      { shortKey: '2-3yrs', sizeLabel: '2-3 Years', topLength: 12, chest: 22, skirtLength: 20 },
      { shortKey: '3-4yrs', sizeLabel: '3-4 Years', topLength: 13, chest: 23, skirtLength: 22 },
      { shortKey: '4-5yrs', sizeLabel: '4-5 Years', topLength: 13.5, chest: 24, skirtLength: 24 },
      { shortKey: '5-6yrs', sizeLabel: '5-6 Years', topLength: 14, chest: 25, skirtLength: 26 },
      { shortKey: '6-7yrs', sizeLabel: '6-7 Years', topLength: 14.5, chest: 26, skirtLength: 28 },
      { shortKey: '7-8yrs', sizeLabel: '7-8 Years', topLength: 15, chest: 27, skirtLength: 30 },
      { shortKey: '8-9yrs', sizeLabel: '8-9 Years', topLength: 15.5, chest: 28, skirtLength: 32 },
      { shortKey: '9-10yrs', sizeLabel: '9-10 Years', topLength: 16, chest: 28, skirtLength: 34 },
    ],
  },
};

export const KIDS_SIZE_CHART_ORDER: KidsSizeChartStyleId[] = [
  'full_frock',
  'midi_frock',
  'normal_top_skirt',
  'crop_top_skirt',
];

export function isValidKidsSizeChartStyle(value: unknown): value is KidsSizeChartStyleId {
  return (
    value === 'midi_frock' ||
    value === 'full_frock' ||
    value === 'crop_top_skirt' ||
    value === 'normal_top_skirt'
  );
}

export function inferKidsSizeChartStyle(product?: {
  kidsSizeChartStyle?: string;
  title?: string;
  subCategory?: string;
  description?: string;
}): KidsSizeChartStyleId {
  if (product?.kidsSizeChartStyle && isValidKidsSizeChartStyle(product.kidsSizeChartStyle)) {
    return product.kidsSizeChartStyle;
  }

  const hay = `${product?.title || ''} ${product?.subCategory || ''} ${product?.description || ''}`.toLowerCase();
  if (/midi/.test(hay)) return 'midi_frock';
  if (/crop\s*top|choli/.test(hay)) return 'crop_top_skirt';
  if (/pattu\s*pavadai|pavadai|skirt|langa|lehenga/.test(hay)) return 'normal_top_skirt';
  return 'full_frock';
}

export function normalizeKidsSizeToken(raw?: string | null): string {
  const s = String(raw || '')
    .toLowerCase()
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, '')
    .trim();
  if (!s) return '';

  // Match age range numbers like "0-3m", "0-3months", "1-2yrs", "1-2years", "size20(1-2y)"
  const parenMatch = s.match(/\((\d+-\d+[my])/);
  const target = parenMatch ? parenMatch[1] : s;

  if (/^0-3m/.test(target)) return '0-3m';
  if (/^3-6m/.test(target)) return '3-6m';
  if (/^6-12m/.test(target)) return '6-12m';
  if (/^1-2y/.test(target)) return '1-2yrs';
  if (/^2-3y/.test(target)) return '2-3yrs';
  if (/^3-4y/.test(target)) return '3-4yrs';
  if (/^4-5y/.test(target)) return '4-5yrs';
  if (/^5-6y/.test(target)) return '5-6yrs';
  if (/^6-7y/.test(target)) return '6-7yrs';
  if (/^7-8y/.test(target)) return '7-8yrs';
  if (/^8-9y/.test(target)) return '8-9yrs';
  if (/^9-10y/.test(target)) return '9-10yrs';
  return '';
}

export function findKidsSizeChartRow(
  chartId: KidsSizeChartStyleId,
  selectedSize?: string | null
): KidsSizeMeasurementRow | undefined {
  const key = normalizeKidsSizeToken(selectedSize);
  if (!key) return undefined;
  return KIDS_SIZE_CHARTS[chartId]?.rows.find((r) => r.shortKey === key);
}
