import {
  ArrowUpRight,
  Check,
  Copy,
  Edit3,
  Eye,
  Image as ImageIcon,
  QrCode,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { apiFetch } from '../lib/api.ts';
import type { LinkItem } from '../lib/types.ts';
import {
  copyToClipboard,
  formatRelativeTime,
  preparePicLinkImageFile,
} from '../lib/utils.ts';
import { QrModal } from './QrModal.tsx';

interface LinksTabProps {
  links: LinkItem[];
  loading: boolean;
  onRefresh: () => void;
  onCreateNew: () => void;
}

export function LinksTab({
  links,
  loading,
  onRefresh,
  onCreateNew,
}: LinksTabProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'with_image' | 'text_only'>('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [qrLink, setQrLink] = useState<LinkItem | null>(null);

  const [editing, setEditing] = useState<LinkItem | null>(null);
  const [editDest, setEditDest] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editImage, setEditImage] = useState('');
  const [uploadingEditImg, setUploadingEditImg] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');
  const editFileRef = useRef<HTMLInputElement | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return links.filter((l) => {
      if (filter === 'with_image' && !l.image_url) return false;
      if (filter === 'text_only' && l.image_url) return false;
      if (!q) return true;
      return (
        l.slug.toLowerCase().includes(q) ||
        l.title.toLowerCase().includes(q) ||
        l.destination_url.toLowerCase().includes(q)
      );
    });
  }, [links, search, filter]);

  const handleCopy = async (text: string, key: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    }
  };

  const openEdit = (item: LinkItem) => {
    setEditing(item);
    setEditDest(item.destination_url);
    setEditTitle(item.title);
    setEditDesc(item.description);
    setEditImage(item.image_url);
    setEditError('');
  };

  const handleUploadEditImage = async (rawFile: File | undefined) => {
    if (!rawFile) return;
    setEditError('');
    setUploadingEditImg(true);
    try {
      const prepared = await preparePicLinkImageFile(rawFile);
      const form = new FormData();
      form.append('file', prepared);
      const res = await apiFetch<{ url: string }>('/api/upload', {
        method: 'POST',
        body: form,
        isFormData: true,
      });
      setEditImage(res.url);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Image upload failed');
    } finally {
      setUploadingEditImg(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSavingEdit(true);
    setEditError('');
    try {
      await apiFetch(`/api/links/${editing.id}`, {
        method: 'PATCH',
        body: {
          destination_url: editDest.trim(),
          title: editTitle.trim(),
          description: editDesc.trim(),
          image_url: editImage.trim(),
        },
      });
      setEditing(null);
      onRefresh();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Failed to update PicLink');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (id: number) => {
    setDeletingId(id);
    try {
      await apiFetch(`/api/links/${id}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      onRefresh();
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Search & Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by slug, title, or destination..."
            className="w-full min-h-[44px] rounded-xl bg-[#111115] border border-white/10 focus:border-emerald-500/60 focus:outline-none pl-10 pr-4 text-sm text-white placeholder:text-zinc-500"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#111115] border border-white/10 rounded-xl shrink-0">
          {(
            [
              ['all', 'All'],
              ['with_image', 'With Image'],
              ['text_only', 'No Image'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setFilter(val)}
              className={`min-h-[36px] px-3.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                filter === val ? 'bg-white/10 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* PicLinks List */}
      {loading ? (
        <div className="bg-[#111115] border border-white/10 rounded-2xl divide-y divide-white/10">
          {[1, 2, 3].map((n) => (
            <div key={n} className="p-5 animate-pulse space-y-3">
              <div className="h-4 w-48 bg-white/10 rounded" />
              <div className="h-3 w-72 bg-white/5 rounded" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-[#111115] border border-white/10 rounded-2xl p-10 text-center">
          <p className="text-base font-semibold text-white">
            {links.length === 0 ? 'No PicLinks created yet' : 'No matching PicLinks'}
          </p>
          <p className="text-xs text-zinc-400 mt-1 max-w-sm mx-auto">
            {links.length === 0
              ? 'Upload an image and destination link to create your first shareable X/Twitter PicLink.'
              : 'Try adjusting your search query or filter.'}
          </p>
          {links.length === 0 && (
            <button
              type="button"
              onClick={onCreateNew}
              className="mt-5 min-h-[44px] px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold text-xs transition-colors"
            >
              Create First PicLink
            </button>
          )}
        </div>
      ) : (
        <div className="bg-[#111115] border border-white/10 rounded-2xl divide-y divide-white/10">
          {filtered.map((item) => {
            const isExpired = Boolean(item.expires_at && Date.now() > item.expires_at);
            return (
              <article key={item.id} className="p-4 sm:p-5 space-y-3.5">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3.5 min-w-0">
                    {item.image_url ? (
                      <img
                        src={item.image_url}
                        alt={item.title || item.slug}
                        referrerPolicy="no-referrer"
                        className="w-20 h-14 rounded-lg object-contain border border-white/10 shrink-0 bg-[#08080A]"
                      />
                    ) : (
                      <div className="w-20 h-12 rounded-lg border border-white/10 bg-[#08080A] flex items-center justify-center shrink-0">
                        <ImageIcon className="w-4 h-4 text-zinc-600" />
                      </div>
                    )}

                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-semibold text-white truncate">
                          {item.title || `/r/${item.slug}`}
                        </h3>
                        {item.is_disabled === 1 && (
                          <span className="text-[11px] font-medium text-red-400">
                            Disabled
                          </span>
                        )}
                        {isExpired && (
                          <span className="text-[11px] font-medium text-amber-400">
                            Expired
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-400 truncate mt-0.5">
                        {item.destination_url}
                      </p>
                      <div className="flex items-center gap-2 text-[11px] text-zinc-500 mt-1 font-mono">
                        <span>/r/{item.slug}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatRelativeTime(item.created_at)}</span>
                        {item.expires_at && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              Expires {new Date(item.expires_at).toLocaleDateString()}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Click Counter */}
                  <div className="text-right shrink-0">
                    <p className="font-mono text-base font-semibold text-emerald-400 tabular-nums">
                      {item.verified_clicks.toLocaleString()}
                    </p>
                    <p className="text-[11px] text-zinc-500 mt-0.5">clicks</p>
                  </div>
                </div>

                {/* Action Controls */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleCopy(item.piclink_url, `pic-${item.id}`)}
                    className="min-h-[38px] px-3.5 rounded-xl bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                  >
                    {copiedKey === `pic-${item.id}` ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedKey === `pic-${item.id}` ? 'Copied PicLink' : 'Copy PicLink'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setQrLink(item)}
                    className="min-h-[38px] px-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/10 text-zinc-300 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>QR</span>
                  </button>

                  <a
                    href={item.preview_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[38px] px-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/10 text-zinc-300 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Preview Card</span>
                  </a>

                  <a
                    href={item.piclink_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[38px] px-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/10 text-zinc-300 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                    title="Test instant redirect"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>Test Redirect</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => openEdit(item)}
                    className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/10 text-zinc-400 hover:text-white transition-colors"
                    aria-label="Edit PicLink"
                    title="Edit PicLink"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>

                  {confirmDeleteId === item.id ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={deletingId === item.id}
                        onClick={() => handleDelete(item.id)}
                        className="min-h-[38px] px-3 rounded-xl bg-red-500/20 border border-red-500/40 text-red-200 text-xs font-semibold whitespace-nowrap shrink-0"
                      >
                        {deletingId === item.id ? 'Deleting...' : 'Confirm Delete'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[38px] px-2.5 rounded-xl border border-white/10 text-zinc-400 text-xs whitespace-nowrap shrink-0"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(item.id)}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl bg-white/[0.03] hover:bg-red-500/15 border border-white/10 hover:border-red-500/30 text-zinc-400 hover:text-red-300 transition-colors"
                      aria-label="Delete PicLink"
                      title="Delete PicLink"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* QR Popup */}
      {qrLink && (
        <QrModal
          open={Boolean(qrLink)}
          onClose={() => setQrLink(null)}
          slug={qrLink.slug}
          title={qrLink.title}
          piclinkUrl={qrLink.piclink_url}
        />
      )}

      {/* Edit PicLink Modal */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
          onClick={() => setEditing(null)}
        >
          <form
            onSubmit={handleSaveEdit}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg bg-[#111115] border border-white/10 rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-white">Edit PicLink</h3>
                <p className="text-xs font-mono text-zinc-400">/r/{editing.slug}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/5"
                aria-label="Close edit modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {editError && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
                {editError}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                Destination URL
              </label>
              <input
                type="url"
                required
                value={editDest}
                onChange={(e) => setEditDest(e.target.value)}
                className="w-full min-h-[44px] rounded-xl bg-[#08080A] border border-white/10 focus:border-emerald-500/60 focus:outline-none px-3.5 text-sm text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                Card Title
              </label>
              <input
                type="text"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                maxLength={120}
                className="w-full min-h-[44px] rounded-xl bg-[#08080A] border border-white/10 focus:border-emerald-500/60 focus:outline-none px-3.5 text-sm text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                Card Description
              </label>
              <textarea
                rows={2}
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                maxLength={280}
                className="w-full rounded-xl bg-[#08080A] border border-white/10 focus:border-emerald-500/60 focus:outline-none px-3.5 py-2.5 text-sm text-white resize-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                Thumbnail Image
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={editImage}
                  onChange={(e) => setEditImage(e.target.value)}
                  placeholder="https://... or upload"
                  className="flex-1 min-h-[44px] rounded-xl bg-[#08080A] border border-white/10 focus:border-emerald-500/60 focus:outline-none px-3.5 text-sm text-white"
                />
                <input
                  ref={editFileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => {
                    handleUploadEditImage(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  disabled={uploadingEditImg}
                  onClick={() => editFileRef.current?.click()}
                  className="min-h-[44px] px-3.5 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingEditImg ? 'Uploading...' : 'Upload'}</span>
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="min-h-[44px] px-4 rounded-xl border border-white/10 text-xs font-medium text-zinc-300 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit || uploadingEditImg}
                className="min-h-[44px] px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold"
              >
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
