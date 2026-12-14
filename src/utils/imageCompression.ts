export interface CompressImageOptions {
  maxDimension?: number;
  quality?: number;
  skipBelowBytes?: number;
  mimeType?: 'image/webp' | 'image/jpeg';
}

function loadImageFromBlob(blob: Blob): Promise<{ img: HTMLImageElement; cleanup: () => void }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const cleanup = () => URL.revokeObjectURL(objectUrl);
    const img = new Image();
    img.onload = async () => {
      try {
        if (typeof img.decode === 'function') {
          await img.decode();
        }
      } catch {
        // decode() can reject on certain valid JPEGs/SVGs in some browsers; onload already succeeded
      }
      resolve({ img, cleanup });
    };
    img.onerror = (err) => {
      cleanup();
      reject(err);
    };
    img.src = objectUrl;
  });
}

function hasVisiblePixels(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  try {
    const cols = 5;
    const rows = 5;
    for (let r = 0; r < rows; r++) {
      const y = Math.min(height - 1, Math.floor(((r + 0.5) / rows) * height));
      for (let c = 0; c < cols; c++) {
        const x = Math.min(width - 1, Math.floor(((c + 0.5) / cols) * width));
        const px = ctx.getImageData(x, y, 1, 1).data;
        if (px[3] > 0) return true;
      }
    }
    return false;
  } catch {
    return true;
  }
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

  let bitmap: ImageBitmap | null = null;
  let cleanupUrl: (() => void) | null = null;

  try {
    let source: CanvasImageSource | null = null;
    let naturalW = 0;
    let naturalH = 0;

    if (typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(input);
        source = bitmap;
        naturalW = bitmap.width;
        naturalH = bitmap.height;
      } catch {
        bitmap = null;
      }
    }

    if (!bitmap) {
      const loaded = await loadImageFromBlob(input);
      cleanupUrl = loaded.cleanup;
      source = loaded.img;
      naturalW = loaded.img.naturalWidth || loaded.img.width;
      naturalH = loaded.img.naturalHeight || loaded.img.height;
    }

    if (!source || !naturalW || !naturalH) {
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

    if (rawType === 'image/jpeg' || rawType === 'image/jpg') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetW, targetH);
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, targetW, targetH);

    // Guard against un-decoded / blank canvas frames producing an empty transparent image
    if (!hasVisiblePixels(ctx, targetW, targetH)) {
      return { blob: input, mimeType: rawType || 'image/jpeg', compressed: false };
    }

    // Preserve alpha for PNGs only if target format supports it (WebP does; JPEG does not)
    const targetMime =
      mimeType === 'image/webp' || rawType === 'image/png' ? mimeType : 'image/jpeg';

    const encodedBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, targetMime, quality)
    );

    if (!encodedBlob || encodedBlob.size === 0) {
      return { blob: input, mimeType: rawType || 'image/jpeg', compressed: false };
    }

    // Safety net: never accept suspiciously tiny blank output when source photo is substantial
    if (encodedBlob.size < 4096 && input.size > 20 * 1024 && targetW * targetH > 40000) {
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
  } finally {
    bitmap?.close?.();
    cleanupUrl?.();
  }
}
