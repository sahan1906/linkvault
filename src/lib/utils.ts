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

/**
 * Prepares an uploaded image for fast Twitterbot fetching and reliable D1 storage:
 * keeps small images (< 850 KB) & animated GIFs untouched, and scales/compresses
 * oversized photos to <= 1600px wide JPEG under ~850 KB.
 */
export async function preparePicLinkImageFile(file: File): Promise<File> {
  if (!ALLOWED_MIMES.has(file.type)) {
    throw new Error('Supported image formats: JPG, PNG, WebP, GIF');
  }

  if (file.type === 'image/gif') {
    if (file.size > 2 * 1024 * 1024) {
      throw new Error('GIF images must be smaller than 2 MB.');
    }
    return file;
  }

  if (file.size <= 850 * 1024) {
    return file;
  }

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read image file'));
      el.src = bitmapUrl;
    });

    const maxDim = 1600;
    let width = img.naturalWidth || 1200;
    let height = img.naturalHeight || 630;
    if (width > maxDim || height > maxDim) {
      const ratio = Math.min(maxDim / width, maxDim / height);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      if (file.size <= 2 * 1024 * 1024) return file;
      throw new Error('Image must be smaller than 2 MB.');
    }

    ctx.drawImage(img, 0, 0, width, height);

    let quality = 0.86;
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
