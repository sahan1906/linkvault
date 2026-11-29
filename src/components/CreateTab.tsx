import {
  ArrowUpRight,
  Check,
  Copy,
  Eye,
  Image as ImageIcon,
  Link2,
  QrCode,
  Trash2,
  Upload,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { apiFetch } from '../lib/api.ts';
import type { BootstrapResponse, LinkItem } from '../lib/types.ts';
import { copyToClipboard, preparePicLinkImageFile } from '../lib/utils.ts';
import { QrModal } from './QrModal.tsx';

interface CreateTabProps {
  data: BootstrapResponse;
  onLinkCreated: (link: LinkItem) => void;
}

export function CreateTab({ data, onLinkCreated }: CreateTabProps) {
  const { settings, origin } = data;

  const [destinationUrl, setDestinationUrl] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [customSlug, setCustomSlug] = useState('');
  const [expiry, setExpiry] = useState<'never' | '24h' | '7d'>('never');

  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadNote, setUploadNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdLink, setCreatedLink] = useState<LinkItem | null>(null);
  const [copiedPicLink, setCopiedPicLink] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [previewImgError, setPreviewImgError] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleUploadFile = async (rawFile: File | undefined) => {
    if (!rawFile) return;
    setError('');
    setUploadNote('');
    setUploading(true);
    try {
      const preparedFile = await preparePicLinkImageFile(rawFile);
      const form = new FormData();
      form.append('file', preparedFile);
      const res = await apiFetch<{ url: string }>('/api/upload', {
        method: 'POST',
        body: form,
        isFormData: true,
      });
      setImageUrl(res.url);
      setPreviewImgError(false);
      setUploadNote('Image uploaded and ready for X/Twitter cards');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      handleUploadFile(file);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!destinationUrl.trim()) {
      setError('Enter a destination link starting with https://');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ link: LinkItem }>('/api/links', {
        method: 'POST',
        body: {
          destination_url: destinationUrl.trim(),
          slug: customSlug.trim() || undefined,
          expiry,
          title: title.trim(),
          description: description.trim(),
          image_url: imageUrl.trim(),
        },
      });
      setCreatedLink(res.link);
      onLinkCreated(res.link);
      setDestinationUrl('');
      setCustomSlug('');
      setTitle('');
      setDescription('');
      setImageUrl('');
      setUploadNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create PicLink');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyPicLink = async () => {
    if (!createdLink) return;
    const ok = await copyToClipboard(createdLink.piclink_url);
    if (ok) {
      setCopiedPicLink(true);
      setTimeout(() => setCopiedPicLink(false), 1800);
    }
  };

  const previewDomain = (() => {
    try {
      return destinationUrl.trim()
        ? new URL(destinationUrl.trim()).hostname.replace(/^www\./, '')
        : 'yourdomain.com';
    } catch {
      return 'yourdomain.com';
    }
  })();

  const hostDomain = (() => {
    try {
      return new URL(origin || window.location.origin).hostname.replace(/^www\./, '');
    } catch {
      return window.location.hostname || 'linkvault.app';
    }
  })();

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: PicLink Creator Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 bg-[#111115] border border-white/10 rounded-2xl p-5 sm:p-6 space-y-5"
        >
          <div>
            <h1 className="text-lg font-semibold text-white tracking-tight">
              Create PicLink
            </h1>
            <p className="text-xs text-zinc-400 mt-1">
              Upload a thumbnail picture and add your destination URL. Post the generated PicLink on X/Twitter to display a clickable image card that redirects straight to your link.
            </p>
          </div>

          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200">
              {error}
            </div>
          )}

          {/* 1. Thumbnail Image Upload */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-zinc-200">
                1. Thumbnail Picture
              </label>
              <span className="text-[11px] text-zinc-500">JPG, PNG, WebP, GIF</span>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="hidden"
              onChange={(e) => {
                handleUploadFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />

            {imageUrl && !previewImgError ? (
              <div className="relative rounded-xl overflow-hidden border border-white/15 bg-[#08080A]">
                <img
                  src={imageUrl}
                  alt="Uploaded PicLink thumbnail"
                  referrerPolicy="no-referrer"
                  onError={() => setPreviewImgError(true)}
                  className="w-full h-auto max-h-[420px] object-contain mx-auto block"
                />
                <div className="px-3.5 py-2.5 border-t border-white/10 bg-[#0B0B0E] flex items-center justify-between gap-3">
                  <span className="text-xs text-emerald-400 truncate">
                    {uploadNote || 'Thumbnail image attached'}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[34px] px-3 rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-xs font-medium text-white whitespace-nowrap shrink-0"
                    >
                      {uploading ? 'Uploading...' : 'Replace'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setImageUrl('');
                        setUploadNote('');
                        setPreviewImgError(false);
                      }}
                      className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-white/10 hover:border-red-500/40 text-zinc-400 hover:text-red-300"
                      aria-label="Remove thumbnail image"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`rounded-xl border border-dashed px-5 py-8 text-center transition-colors cursor-pointer ${
                  dragActive
                    ? 'border-emerald-400 bg-emerald-500/10'
                    : 'border-white/15 bg-[#08080A] hover:border-emerald-500/45 hover:bg-white/[0.02]'
                }`}
              >
                <div className="w-10 h-10 rounded-xl bg-emerald-500/12 border border-emerald-500/25 text-emerald-400 flex items-center justify-center mx-auto mb-3">
                  <Upload className="w-5 h-5" />
                </div>
                <p className="text-sm font-medium text-white">
                  {uploading ? 'Optimizing & uploading image...' : 'Click or drag & drop an image here'}
                </p>
                <p className="text-xs text-zinc-500 mt-1">
                  This picture appears as the large clickable thumbnail on X / Twitter
                </p>
              </div>
            )}

            <div>
              <input
                id="pic-img-url"
                type="text"
                value={imageUrl}
                onChange={(e) => {
                  setImageUrl(e.target.value);
                  setPreviewImgError(false);
                  setUploadNote('');
                }}
                placeholder="Or paste an image URL (https://...)"
                className="w-full min-h-[42px] rounded-xl bg-[#08080A] border border-white/10 focus:border-emerald-500/60 focus:outline-none px-3.5 text-xs text-white placeholder:text-zinc-500"
              />
            </div>
          </div>

          {/* 2. Destination URL */}
          <div className="pt-4 border-t border-white/10">
            <label htmlFor="dest-url" className="block text-xs font-medium text-zinc-200 mb-1.5">
              2. Destination Link
            </label>
            <input
              id="dest-url"
              type="url"
              required
              value={destinationUrl}
              onChange={(e) => setDestinationUrl(e.target.value)}
              placeholder="https://example.com/your-target-page"
              className="w-full min-h-[46px] rounded-xl bg-[#08080A] border border-white/10 focus:border-emerald-500/60 focus:outline-none px-3.5 text-sm text-white placeholder:text-zinc-500 transition-colors"
            />
            <p className="text-[11px] text-zinc-500 mt-1.5">
              Anyone clicking your PicLink on X/Twitter is redirected immediately to this URL.
            </p>
          </div>

          {/* 3. Card Title, Description, Slug & Expiry */}
          <div className="pt-4 border-t border-white/10 space-y-4">
            <div>
              <label htmlFor="pic-title" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Card Title <span className="text-zinc-500">(optional · shown on social card)</span>
              </label>
              <input
                id="pic-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={120}
                placeholder="e.g. Watch Full Breakdown / Open Resource"
                className="w-full min-h-[44px] rounded-xl bg-[#08080A] border border-white/10 focus:border-emerald-500/60 focus:outline-none px-3.5 text-sm text-white placeholder:text-zinc-500"
              />
            </div>

            <div>
              <label htmlFor="pic-desc" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Card Description <span className="text-zinc-500">(optional)</span>
              </label>
              <textarea
                id="pic-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={280}
                placeholder="Short summary for OpenGraph & link previews."
                className="w-full rounded-xl bg-[#08080A] border border-white/10 focus:border-emerald-500/60 focus:outline-none px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 resize-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="custom-slug" className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Custom Slug <span className="text-zinc-500">(optional)</span>
                </label>
                <div className="flex items-center rounded-xl bg-[#08080A] border border-white/10 focus-within:border-emerald-500/60 transition-colors">
                  <span className="pl-3.5 pr-1 font-mono text-xs text-zinc-500 select-none">/r/</span>
                  <input
                    id="custom-slug"
                    type="text"
                    value={customSlug}
                    onChange={(e) => setCustomSlug(e.target.value)}
                    placeholder="my-card"
                    maxLength={40}
                    className="w-full min-h-[44px] bg-transparent pr-3.5 font-mono text-sm text-white placeholder:text-zinc-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Link Expiry
                </span>
                <div className="grid grid-cols-3 gap-1 p-1 bg-[#08080A] border border-white/10 rounded-xl">
                  {(['never', '24h', '7d'] as const).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setExpiry(opt)}
                      className={`min-h-[36px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        expiry === opt
                          ? 'bg-white/10 text-white'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {opt === 'never' ? 'Never' : opt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || uploading}
            className="w-full min-h-[48px] rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-zinc-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <Link2 className="w-4 h-4" />
            <span>{submitting ? 'Creating PicLink...' : 'Create PicLink'}</span>
          </button>
        </form>

        {/* Right Column: Generated PicLink + Live X/Twitter Card Preview */}
        <div className="lg:col-span-5 space-y-5">
          {createdLink && (
            <section className="bg-[#111115] border border-emerald-500/35 rounded-2xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-emerald-400">PicLink Ready — Post on X / Twitter</p>
                  <h2 className="text-base font-semibold text-white mt-0.5 truncate">
                    {createdLink.title || `/r/${createdLink.slug}`}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setQrOpen(true)}
                  className="min-h-[38px] px-3 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <QrCode className="w-4 h-4" />
                  <span>QR Code</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <code className="flex-1 min-w-0 truncate rounded-xl bg-[#08080A] border border-white/10 px-3 py-2.5 font-mono text-xs text-emerald-300">
                  {createdLink.piclink_url}
                </code>
                <button
                  type="button"
                  onClick={handleCopyPicLink}
                  className="min-h-[42px] px-3.5 flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
                >
                  {copiedPicLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedPicLink ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              <div className="pt-3 border-t border-white/10 grid grid-cols-2 gap-2.5">
                <a
                  href={createdLink.preview_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[40px] rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.07] text-xs font-medium text-white inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Eye className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Preview Card</span>
                </a>
                <a
                  href={createdLink.piclink_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[40px] rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.07] text-xs font-medium text-white inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <ArrowUpRight className="w-3.5 h-3.5 text-zinc-300" />
                  <span>Test Redirect</span>
                </a>
              </div>
            </section>
          )}

          {/* Live X / Twitter Card Preview */}
          <section className="bg-[#111115] border border-white/10 rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
              <h2 className="text-xs font-semibold text-zinc-200">
                X / Twitter Card Preview
              </h2>
              <span className="text-xs text-zinc-500 font-mono">
                /r/{customSlug.trim() || createdLink?.slug || 'slug'}
              </span>
            </div>

            <div className="p-5 space-y-4">
              {/* Mocked X / Twitter feed card frame */}
              <div className="rounded-2xl border border-white/15 overflow-hidden bg-[#08080A]">
                <div className="relative">
                  {imageUrl && !previewImgError ? (
                    <img
                      src={imageUrl}
                      alt={title || 'Twitter PicLink thumbnail'}
                      referrerPolicy="no-referrer"
                      onError={() => setPreviewImgError(true)}
                      className="w-full h-auto max-h-[420px] object-contain bg-[#08080A] mx-auto block"
                    />
                  ) : createdLink?.image_url && !imageUrl ? (
                    <img
                      src={createdLink.image_url}
                      alt={createdLink.title || 'Twitter PicLink thumbnail'}
                      referrerPolicy="no-referrer"
                      className="w-full h-auto max-h-[420px] object-contain bg-[#08080A] mx-auto block"
                    />
                  ) : (
                    <div className="w-full aspect-video bg-gradient-to-br from-zinc-900 via-[#111115] to-emerald-950/25 flex flex-col items-center justify-center gap-2 px-4 text-center">
                      <ImageIcon className="w-6 h-6 text-zinc-600" />
                      <span className="text-xs text-zinc-500">
                        Upload an image on the left to preview your X / Twitter thumbnail
                      </span>
                    </div>
                  )}
                  <span className="absolute bottom-2.5 left-2.5 px-2 py-0.5 rounded bg-black/75 text-[11px] font-medium text-white backdrop-blur-sm">
                    {title.trim() || createdLink?.title || hostDomain}
                  </span>
                </div>

                <div className="px-3.5 py-2.5 border-t border-white/10 flex items-center justify-between gap-2 text-xs">
                  <span className="text-zinc-400 truncate">
                    From {hostDomain} → {createdLink?.domain || previewDomain}
                  </span>
                  <span className="font-mono text-[11px] text-emerald-400 shrink-0">
                    summary_large_image
                  </span>
                </div>
              </div>

              <div className="pt-3 border-t border-white/10 space-y-1.5 text-xs text-zinc-400 leading-relaxed">
                <p>
                  <strong className="text-zinc-200 font-medium">How it works:</strong>{' '}
                  When you paste your PicLink in a post on X/Twitter, Twitter&apos;s crawler reads the <code className="font-mono text-zinc-300">twitter:image</code> card and shows your picture as a clickable thumbnail.
                </p>
                <p>
                  When any person clicks that card, {settings.site_name} immediately redirects them to your destination URL.
                </p>
              </div>
            </div>
          </section>
        </div>
      </div>

      {createdLink && (
        <QrModal
          open={qrOpen}
          onClose={() => setQrOpen(false)}
          slug={createdLink.slug}
          title={createdLink.title}
          piclinkUrl={createdLink.piclink_url}
        />
      )}
    </div>
  );
}
