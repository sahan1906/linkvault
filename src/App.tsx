import { Link2, PlusCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AdminPanel } from './components/AdminPanel.tsx';
import { CreateTab } from './components/CreateTab.tsx';
import { LinksTab } from './components/LinksTab.tsx';
import { apiFetch } from './lib/api.ts';
import type { BootstrapResponse, LinkItem } from './lib/types.ts';

type TabKey = 'create' | 'links';

export default function App() {
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() =>
    window.location.pathname.startsWith('/admin')
  );
  const [activeTab, setActiveTab] = useState<TabKey>('create');

  const [bootstrap, setBootstrap] = useState<BootstrapResponse | null>(null);
  const [logoError, setLogoError] = useState(false);
  const [bootError, setBootError] = useState('');
  const [links, setLinks] = useState<LinkItem[]>([]);
  const [linksLoading, setLinksLoading] = useState(false);

  useEffect(() => {
    const onPopState = () => {
      setIsAdminRoute(window.location.pathname.startsWith('/admin'));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const loadBootstrap = useCallback(async () => {
    try {
      const res = await apiFetch<BootstrapResponse>('/api/bootstrap');
      setBootstrap(res);
      setLogoError(false);
      setBootError('');
    } catch (err) {
      setBootError(err instanceof Error ? err.message : 'Unable to load PicLinks studio');
    }
  }, []);

  const loadLinks = useCallback(async () => {
    setLinksLoading(true);
    try {
      const res = await apiFetch<{ links: LinkItem[] }>('/api/links');
      setLinks(res.links);
    } finally {
      setLinksLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isAdminRoute) {
      loadBootstrap();
    }
  }, [isAdminRoute, loadBootstrap]);

  useEffect(() => {
    if (!isAdminRoute && activeTab === 'links') {
      loadLinks();
    }
  }, [activeTab, isAdminRoute, loadLinks]);

  if (isAdminRoute) {
    return (
      <AdminPanel
        onBackToApp={() => {
          window.history.pushState({}, '', '/');
          setIsAdminRoute(false);
          loadBootstrap();
        }}
      />
    );
  }

  const siteName = bootstrap?.settings.site_name || 'LinkVault';
  const siteLogoUrl = bootstrap?.settings.site_logo_url || '';
  const brandInitials = siteName.slice(0, 2).toUpperCase();

  return (
    <div className="min-h-screen bg-[#08080A] text-[#F4F4F6] flex flex-col">
      {/* Clean Single-Row Top Bar */}
      <header className="sticky top-0 z-30 h-16 border-b border-white/10 bg-[#08080A]/92 backdrop-blur-md">
        <div className="max-w-5xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            {siteLogoUrl && !logoError ? (
              <img
                src={siteLogoUrl}
                alt={siteName}
                referrerPolicy="no-referrer"
                onError={() => setLogoError(true)}
                className="w-8 h-8 rounded-lg object-cover border border-white/10 shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-lg bg-emerald-500 text-zinc-950 flex items-center justify-center font-bold text-sm shrink-0">
                {brandInitials}
              </div>
            )}
            <span className="text-base font-bold tracking-tight text-white whitespace-nowrap truncate">
              {siteName}
            </span>
          </div>

          <nav
            aria-label="Primary navigation"
            className="flex items-center gap-1 p-1 bg-[#111115] border border-white/10 rounded-xl shrink-0"
          >
            <button
              type="button"
              onClick={() => setActiveTab('create')}
              className={`min-h-[36px] px-3.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'create'
                  ? 'bg-emerald-500 text-zinc-950 font-semibold'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>Create PicLink</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('links')}
              className={`min-h-[36px] px-3.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'links'
                  ? 'bg-emerald-500 text-zinc-950 font-semibold'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>My PicLinks</span>
            </button>
          </nav>

          {bootstrap && (
            <div className="hidden sm:flex items-center gap-4 text-xs text-zinc-400 shrink-0">
              <span className="font-mono tabular-nums">
                {bootstrap.stats.total_links.toLocaleString()} links
              </span>
              <span className="font-mono text-emerald-400 tabular-nums">
                {bootstrap.stats.total_clicks.toLocaleString()} clicks
              </span>
            </div>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 min-w-0 pb-12">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8">
          {bootError ? (
            <div className="bg-[#111115] border border-red-500/30 rounded-2xl p-6 text-center space-y-3">
              <p className="text-sm font-semibold text-white">Connection Error</p>
              <p className="text-xs text-zinc-400">{bootError}</p>
              <button
                type="button"
                onClick={loadBootstrap}
                className="min-h-[42px] px-4 rounded-xl bg-emerald-500 text-zinc-950 font-semibold text-xs"
              >
                Retry
              </button>
            </div>
          ) : !bootstrap ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 h-96 rounded-2xl bg-[#111115] border border-white/10 animate-pulse" />
              <div className="lg:col-span-5 h-72 rounded-2xl bg-[#111115] border border-white/10 animate-pulse" />
            </div>
          ) : (
            <>
              {activeTab === 'create' && (
                <CreateTab
                  data={bootstrap}
                  onLinkCreated={(newLink) => {
                    setLinks((prev) => [newLink, ...prev]);
                    loadBootstrap();
                  }}
                />
              )}

              {activeTab === 'links' && (
                <LinksTab
                  links={links}
                  loading={linksLoading}
                  onRefresh={() => {
                    loadLinks();
                    loadBootstrap();
                  }}
                  onCreateNew={() => setActiveTab('create')}
                />
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
