export interface CompressImageOptions {
  maxDimension?: number;
  quality?: number;
  skipBelowBytes?: number;
  mimeType?: 'image/webp' | 'image/jpeg';
}

function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(objectUrl);
      reject(err);
    };
    img.src = objectUrl;
  });
}

/**
 * Compresses & resizes large raster images (e.g. 5–10 MB camera photos) in the browser
 * before uploading to Supabase Storage, typically shrinking files by 90–98% (~120–200 KB)
 * while keeping crisp Retina quality.
 */
export async function compressImageBlob(
  input: Blob | File,
  options: CompressImageOptions = {}
): Promise<{ blob: Blob; mimeType: string; compressed: boolean }> {
  const {
    maxDimension = 1500,
    quality = 0.84,
    skipBelowBytes = 220 * 1024,
    mimeType = 'image/webp',
  } = options;

  const rawType = (input.type || '').toLowerCase();
  if (rawType === 'image/svg+xml' || rawType === 'image/gif') {
    return { blob: input, mimeType: rawType || 'image/svg+xml', compressed: false };
  }

  if (typeof document === 'undefined') {
    return { blob: input, mimeType: rawType || 'image/jpeg', compressed: false };
  }

  try {
    const img = await loadImageFromBlob(input);
    const naturalW = img.naturalWidth || img.width;
    const naturalH = img.naturalHeight || img.height;

    if (!naturalW || !naturalH) {
      return { blob: input, mimeType: rawType || 'image/jpeg', compressed: false };
    }

    const needsResize = naturalW > maxDimension || naturalH > maxDimension;
    if (!needsResize && input.size <= skipBelowBytes) {
      return { blob: input, mimeType: rawType || 'image/jpeg', compressed: false };
    }

    const scale = needsResize ? Math.min(maxDimension / naturalW, maxDimension / naturalH) : 1;
    const targetW = Math.max(1, Math.round(naturalW * scale));
    const targetH = Math.max(1, Math.round(naturalH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { blob: input, mimeType: rawType || 'image/jpeg', compressed: false };
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Preserve alpha for PNGs only if target format supports it (WebP does; JPEG does not)
    const targetMime =
      mimeType === 'image/webp' || rawType === 'image/png' ? mimeType : 'image/jpeg';

    const encodedBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, targetMime, quality)
    );

    if (!encodedBlob || encodedBlob.size === 0) {
      return { blob: input, mimeType: rawType || 'image/jpeg', compressed: false };
    }

    // Only keep compressed output if it is actually smaller (or dimensions were scaled down)
    if (encodedBlob.size >= input.size && !needsResize) {
      return { blob: input, mimeType: rawType || 'image/jpeg', compressed: false };
    }

    return {
      blob: encodedBlob,
      mimeType: encodedBlob.type || targetMime,
      compressed: true,
    };
  } catch {
    return { blob: input, mimeType: rawType || 'image/jpeg', compressed: false };
  }
}
