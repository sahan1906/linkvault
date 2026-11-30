export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  const days = Math.floor(diffSec / 86400);
  if (days < 30) return `${days}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

export type PicLinkFrameMode = 'original' | 'fit_blur' | 'fit_dark';

export interface ImageDimensions {
  width: number;
  height: number;
}

export async function getImageDimensions(file: File): Promise<ImageDimensions> {
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read image file'));
      el.src = bitmapUrl;
    });
    return {
      width: img.naturalWidth || 1200,
      height: img.naturalHeight || 628,
    };
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

/**
 * Prepares an uploaded image for fast Twitterbot fetching and reliable D1 storage.
 * - 'original': preserves exact uploaded aspect ratio; compresses oversized images (>850KB) to <=1600px JPEG.
 * - 'fit_blur' / 'fit_dark': fits the entire uncropped image inside X/Twitter's 1200x628 (1.91:1) card frame
 *   so tall/square photos never get cropped in half by X.
 */
export async function preparePicLinkImageFile(
  file: File,
  mode: PicLinkFrameMode = 'original'
): Promise<File> {
  if (!ALLOWED_MIMES.has(file.type)) {
    throw new Error('Supported image formats: JPG, PNG, WebP, GIF');
  }

  if (mode === 'original') {
    if (file.type === 'image/gif') {
      if (file.size > 2 * 1024 * 1024) {
        throw new Error('GIF images must be smaller than 2 MB.');
      }
      return file;
    }

    if (file.size <= 850 * 1024) {
      return file;
    }
  }

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read image file'));
      el.src = bitmapUrl;
    });

    const natW = img.naturalWidth || 1200;
    const natH = img.naturalHeight || 628;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      if (file.size <= 2 * 1024 * 1024) return file;
      throw new Error('Image must be smaller than 2 MB.');
    }

    if (mode === 'fit_blur' || mode === 'fit_dark') {
      const targetW = 1200;
      const targetH = 628;
      canvas.width = targetW;
      canvas.height = targetH;

      ctx.fillStyle = '#08080A';
      ctx.fillRect(0, 0, targetW, targetH);

      if (mode === 'fit_blur') {
        const coverScale = Math.max(targetW / natW, targetH / natH);
        const bgW = natW * coverScale;
        const bgH = natH * coverScale;
        const bgX = (targetW - bgW) / 2;
        const bgY = (targetH - bgH) / 2;

        ctx.save();
        try {
          ctx.filter = 'blur(26px) brightness(0.5)';
        } catch {
          // Ignore if canvas filter unsupported
        }
        ctx.drawImage(img, bgX - 24, bgY - 24, bgW + 48, bgH + 48);
        ctx.restore();

        ctx.fillStyle = 'rgba(8, 8, 10, 0.28)';
        ctx.fillRect(0, 0, targetW, targetH);
      }

      const containScale = Math.min(targetW / natW, targetH / natH);
      const drawW = natW * containScale;
      const drawH = natH * containScale;
      const drawX = (targetW - drawW) / 2;
      const drawY = (targetH - drawH) / 2;

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = 24;
      ctx.drawImage(img, drawX, drawY, drawW, drawH);
      ctx.restore();
    } else {
      const maxDim = 1600;
      let width = natW;
      let height = natH;
      if (width > maxDim || height > maxDim) {
        const ratio = Math.min(maxDim / width, maxDim / height);
        width = Math.max(1, Math.round(width * ratio));
        height = Math.max(1, Math.round(height * ratio));
      }
      canvas.width = width;
      canvas.height = height;
      ctx.drawImage(img, 0, 0, width, height);
    }

    let quality = 0.88;
    let blob: Blob | null = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', quality)
      );
      if (blob && blob.size <= 900 * 1024) break;
      quality -= 0.14;
    }

    if (!blob || blob.size > 2 * 1024 * 1024) {
      throw new Error('Image could not be compressed under 2 MB. Try a smaller file.');
    }

    const cleanName = file.name.replace(/\.[^.]+$/, '') || 'thumbnail';
    return new File([blob], `${cleanName}.jpg`, { type: 'image/jpeg' });
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}
