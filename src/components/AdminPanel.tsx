import {
  ArrowLeft,
  Code2,
  ExternalLink,
  LayoutDashboard,
  Lock,
  LogOut,
  Search,
  Settings,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../lib/api.ts';
import type {
  AdminDashboardMetrics,
  AdminLinkRow,
  AdminSettings,
} from '../lib/types.ts';
import { formatRelativeTime, preparePicLinkImageFile } from '../lib/utils.ts';
import { ApiTab } from './ApiTab.tsx';

interface AdminPanelProps {
  onBackToApp: () => void;
}

type AdminSection = 'overview' | 'moderation' | 'api' | 'settings';

export function AdminPanel({ onBackToApp }: AdminPanelProps) {
  // Keep admin token strictly in React memory (never localStorage/sessionStorage)
  const [adminToken, setAdminToken] = useState<string>('');
  const [needsSetup, setNeedsSetup] = useState<boolean>(false);
  const [envManaged, setEnvManaged] = useState<boolean>(false);
  const [statusLoading, setStatusLoading] = useState<boolean>(true);
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [section, setSection] = useState<AdminSection>('overview');
  const [metrics, setMetrics] = useState<AdminDashboardMetrics | null>(null);

  const [modSearch, setModSearch] = useState('');
  const [adminLinks, setAdminLinks] = useState<AdminLinkRow[]>([]);

  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState('');
  const [logoUploading, setLogoUploading] = useState(false);
  const [logoImgError, setLogoImgError] = useState(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [updatingPassword, setUpdatingPassword] = useState(false);

  const [adminApiKey, setAdminApiKey] = useState('');
  const [adminApiOrigin, setAdminApiOrigin] = useState('');

  useEffect(() => {
    apiFetch<{ needs_setup: boolean; env_managed: boolean }>('/api/admin/status')
      .then((res) => {
        setNeedsSetup(res.needs_setup);
        setEnvManaged(res.env_managed);
      })
      .catch(() => setAuthError('Could not connect to admin server.'))
      .finally(() => setStatusLoading(false));
  }, []);

  const loadSectionData = useCallback(
    async (activeSec: AdminSection, token: string, query = '') => {
      if (!token) return;
      try {
        if (activeSec === 'overview') {
          const res = await apiFetch<{ metrics: AdminDashboardMetrics }>('/api/admin/dashboard', {
            adminToken: token,
          });
          setMetrics(res.metrics);
        } else if (activeSec === 'moderation') {
          const qs = query ? `?q=${encodeURIComponent(query)}` : '';
          const res = await apiFetch<{ links: AdminLinkRow[] }>(`/api/admin/links${qs}`, {
            adminToken: token,
          });
          setAdminLinks(res.links);
        } else if (activeSec === 'api') {
          const res = await apiFetch<{ api_key: string; origin: string }>('/api/admin/api-key', {
            adminToken: token,
          });
          setAdminApiKey(res.api_key);
          setAdminApiOrigin(res.origin);
        } else if (activeSec === 'settings') {
          const res = await apiFetch<{ settings: AdminSettings }>('/api/admin/settings', {
            adminToken: token,
          });
          setSettings(res.settings);
        }
      } catch (err) {
        if (err instanceof Error && err.message.toLowerCase().includes('authentication')) {
          setAdminToken('');
        }
      }
    },
    []
  );

  useEffect(() => {
    if (adminToken) {
      loadSectionData(section, adminToken, modSearch);
    }
  }, [adminToken, section, loadSectionData]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (needsSetup && passwordInput !== confirmPasswordInput) {
      setAuthError('Passwords do not match.');
      return;
    }
    setAuthSubmitting(true);
    try {
      const endpoint = needsSetup ? '/api/admin/bootstrap' : '/api/admin/login';
      const res = await apiFetch<{ token: string }>(endpoint, {
        method: 'POST',
        body: { password: passwordInput },
      });
      setAdminToken(res.token);
      setNeedsSetup(false);
      setPasswordInput('');
      setConfirmPasswordInput('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleToggleLink = async (link: AdminLinkRow) => {
    await apiFetch(`/api/admin/links/${link.id}`, {
      method: 'PATCH',
      adminToken,
      body: { is_disabled: link.is_disabled === 0 },
    });
    await loadSectionData('moderation', adminToken, modSearch);
  };

  const handleDeleteLink = async (linkId: number) => {
    await apiFetch(`/api/admin/links/${linkId}`, {
      method: 'DELETE',
      adminToken,
    });
    await loadSectionData('moderation', adminToken, modSearch);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSavingSettings(true);
    setSettingsNotice('');
    try {
      const res = await apiFetch<{ settings: AdminSettings }>('/api/admin/settings', {
        method: 'PUT',
        adminToken,
        body: settings,
      });
      setSettings(res.settings);
      setSettingsNotice('Branding settings saved.');
    } catch (err) {
      if (err instanceof Error && err.message.toLowerCase().includes('authentication')) {
        setAdminToken('');
        setAuthError('Admin session expired. Please sign in again.');
      } else {
        setSettingsNotice(err instanceof Error ? err.message : 'Failed to save settings.');
      }
    } finally {
      setSavingSettings(false);
    }
  };

  const handleUploadLogo = async (rawFile: File | undefined) => {
    if (!rawFile || !settings) return;
    setLogoUploading(true);
    setSettingsNotice('');
    try {
      const file = await preparePicLinkImageFile(rawFile);
      const form = new FormData();
      form.append('file', file);
      const res = await apiFetch<{ url: string }>('/api/admin/upload-logo', {
        method: 'POST',
        adminToken,
        body: form,
        isFormData: true,
      });
      setSettings({ ...settings, site_logo_url: res.url });
      setLogoImgError(false);
      setSettingsNotice('Brand logo uploaded and applied live.');
    } catch (err) {
      setSettingsNotice(err instanceof Error ? err.message : 'Logo upload failed.');
    } finally {
      setLogoUploading(false);
    }
  };

  const handleRemoveLogo = async () => {
    if (!settings) return;
    setSavingSettings(true);
    setSettingsNotice('');
    try {
      const res = await apiFetch<{ settings: AdminSettings }>('/api/admin/settings', {
        method: 'PUT',
        adminToken,
        body: { ...settings, site_logo_url: '' },
      });
      setSettings(res.settings);
      setSettingsNotice('Custom logo removed.');
    } catch (err) {
      setSettingsNotice(err instanceof Error ? err.message : 'Could not remove logo.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleChangeAdminPassword = async () => {
    if (newAdminPassword.length < 8) {
      setSettingsNotice('New admin password must be at least 8 characters.');
      return;
    }
    setUpdatingPassword(true);
    setSettingsNotice('');
    try {
      const res = await apiFetch<{ message: string }>('/api/admin/change-password', {
        method: 'POST',
        adminToken,
        body: { new_password: newAdminPassword },
      });
      setNewAdminPassword('');
      setSettingsNotice(res.message || 'Admin password updated.');
    } catch (err) {
      setSettingsNotice(err instanceof Error ? err.message : 'Could not update password.');
    } finally {
      setUpdatingPassword(false);
    }
  };

  if (!adminToken) {
    return (
      <div className="min-h-screen bg-[#08080A] text-[#F4F4F6] flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md bg-[#111115] border border-white/10 rounded-2xl p-6 sm:p-7 space-y-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                <Lock className="w-4 h-4" />
              </div>
              <div>
                <h1 className="text-base font-semibold text-white">
                  {needsSetup ? 'Claim Admin Access' : 'Admin Console'}
                </h1>
                <p className="text-xs text-zinc-400">
                  {needsSetup
                    ? 'Set your first-run admin password'
                    : envManaged
                    ? 'Verified via server ADMIN_PASSWORD'
                    : 'Server-verified administrator console'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onBackToApp}
              className="min-h-[38px] px-3 rounded-lg border border-white/10 text-xs text-zinc-400 hover:text-white"
            >
              Exit
            </button>
          </div>

          {statusLoading ? (
            <div className="h-28 rounded-xl bg-white/5 animate-pulse" />
          ) : (
            <form onSubmit={handleAuthSubmit} className="space-y-4">
              {authError && (
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
                  {authError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  {needsSetup ? 'Create Admin Password (min 8 chars)' : 'Admin Password'}
                </label>
                <input
                  type="password"
                  required
                  minLength={needsSetup ? 8 : 1}
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full min-h-[46px] rounded-xl bg-[#08080A] border border-white/10 focus:border-emerald-500/60 focus:outline-none px-3.5 text-sm text-white"
                />
              </div>

              {needsSetup && (
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Confirm Admin Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={confirmPasswordInput}
                    onChange={(e) => setConfirmPasswordInput(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full min-h-[46px] rounded-xl bg-[#08080A] border border-white/10 focus:border-emerald-500/60 focus:outline-none px-3.5 text-sm text-white"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full min-h-[46px] rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-zinc-950 font-semibold text-sm transition-colors"
              >
                {authSubmitting
                  ? 'Verifying...'
                  : needsSetup
                  ? 'Save Password & Enter Admin'
                  : 'Sign In to Admin'}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  const navItems: Array<{ id: AdminSection; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'moderation', label: 'PicLinks', icon: ShieldAlert },
    { id: 'api', label: 'Developer API', icon: Code2 },
    { id: 'settings', label: 'Branding & Security', icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-[#08080A] text-[#F4F4F6] flex flex-col lg:flex-row">
      <aside className="hidden lg:flex lg:flex-col lg:w-64 border-r border-white/10 bg-[#0B0B0E] p-5 shrink-0">
        <div className="mb-8 flex items-center justify-between">
          <span className="text-base font-bold tracking-tight text-white">PicLinks Admin</span>
        </div>

        <nav className="space-y-1 flex-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full min-h-[44px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-emerald-500/12 text-emerald-300 border border-emerald-500/25'
                    : 'text-zinc-400 hover:text-white hover:bg-white/[0.04]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="pt-4 border-t border-white/10 space-y-1.5">
          <button
            type="button"
            onClick={onBackToApp}
            className="w-full min-h-[40px] px-3.5 rounded-xl text-xs text-zinc-400 hover:text-white hover:bg-white/[0.04] flex items-center gap-2.5 whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to PicLinks</span>
          </button>
          <button
            type="button"
            onClick={() => setAdminToken('')}
            className="w-full min-h-[40px] px-3.5 rounded-xl text-xs text-red-300 hover:bg-red-500/10 flex items-center gap-2.5 whitespace-nowrap"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="lg:hidden sticky top-0 z-30 bg-[#08080A]/95 backdrop-blur-md border-b border-white/10 px-4 py-3 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-white">PicLinks Admin</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onBackToApp}
                className="min-h-[36px] px-3 rounded-lg border border-white/10 text-xs text-zinc-300 whitespace-nowrap"
              >
                Back
              </button>
              <button
                type="button"
                onClick={() => setAdminToken('')}
                className="min-h-[36px] px-3 rounded-lg border border-red-500/30 text-xs text-red-300 whitespace-nowrap"
              >
                Sign Out
              </button>
            </div>
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 ${
                  section === item.id
                    ? 'bg-emerald-500 text-zinc-950 font-semibold'
                    : 'bg-[#111115] border border-white/10 text-zinc-300'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-6xl w-full mx-auto space-y-6">
          {section === 'overview' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-semibold text-white">Platform Overview</h2>
                <p className="text-xs text-zinc-400 mt-1">
                  Live PicLinks activity from your database.
                </p>
              </div>

              <div className="bg-[#111115] border border-white/10 rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-white/10">
                <div className="p-5 border-r border-white/10 lg:border-r-0">
                  <p className="text-xs text-zinc-400">Total PicLinks</p>
                  <p className="mt-1.5 font-mono text-2xl font-semibold text-white tabular-nums">
                    {(metrics?.total_links ?? 0).toLocaleString()}
                  </p>
                </div>
                <div className="p-5">
                  <p className="text-xs text-zinc-400">Total Redirect Clicks</p>
                  <p className="mt-1.5 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
                    {(metrics?.total_clicks ?? 0).toLocaleString()}
                  </p>
                </div>
                <div className="p-5 border-r border-white/10 lg:border-r-0">
                  <p className="text-xs text-zinc-400">Stored Thumbnails</p>
                  <p className="mt-1.5 font-mono text-2xl font-semibold text-white tabular-nums">
                    {(metrics?.uploaded_images_count ?? 0).toLocaleString()}
                  </p>
                </div>
                <div className="p-5">
                  <p className="text-xs text-zinc-400">Abuse Reports</p>
                  <p className="mt-1.5 font-mono text-2xl font-semibold text-zinc-200 tabular-nums">
                    {(metrics?.abuse_reports_count ?? 0).toLocaleString()}
                  </p>
                </div>
              </div>
            </div>
          )}

          {section === 'moderation' && (
            <div className="space-y-5">
              <div>
                <h2 className="text-xl font-semibold text-white">PicLinks Moderation</h2>
                <p className="text-xs text-zinc-400 mt-1">
                  Inspect destination URLs, disable abusive links, or remove entries.
                </p>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  loadSectionData('moderation', adminToken, modSearch);
                }}
                className="flex gap-2"
              >
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={modSearch}
                    onChange={(e) => setModSearch(e.target.value)}
                    placeholder="Search slugs, titles, or destination URLs..."
                    className="w-full min-h-[44px] rounded-xl bg-[#111115] border border-white/10 pl-10 pr-4 text-sm text-white placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="min-h-[44px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white whitespace-nowrap shrink-0"
                >
                  Search
                </button>
              </form>

              <div className="bg-[#111115] border border-white/10 rounded-2xl divide-y divide-white/10">
                {adminLinks.map((l) => (
                  <div
                    key={l.id}
                    className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      {l.image_url && (
                        <img
                          src={l.image_url}
                          alt={l.title || l.slug}
                          referrerPolicy="no-referrer"
                          className="w-16 h-10 rounded-lg object-cover border border-white/10 shrink-0 bg-zinc-900"
                        />
                      )}
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-sm font-semibold text-white">
                            /r/{l.slug}
                          </span>
                          {l.title && (
                            <span className="text-xs text-zinc-300 truncate">{l.title}</span>
                          )}
                          {l.reports_count > 0 && (
                            <span className="text-xs font-medium text-amber-300">
                              · {l.reports_count} report{l.reports_count > 1 ? 's' : ''}
                            </span>
                          )}
                          {l.is_disabled === 1 && (
                            <span className="text-xs font-medium text-red-400">· Disabled</span>
                          )}
                        </div>
                        <a
                          href={l.destination_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-zinc-400 hover:text-emerald-300 inline-flex items-center gap-1 truncate max-w-full"
                        >
                          <span className="truncate">{l.destination_url}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                        <p className="text-[11px] font-mono text-zinc-500">
                          {l.verified_clicks.toLocaleString()} clicks · {formatRelativeTime(l.created_at)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleLink(l)}
                        className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                          l.is_disabled === 1
                            ? 'bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/25'
                            : 'bg-amber-500/12 border border-amber-500/35 text-amber-200 hover:bg-amber-500/20'
                        }`}
                      >
                        {l.is_disabled === 1 ? 'Re-enable' : 'Disable'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteLink(l.id)}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-white/10 hover:border-red-500/40 text-zinc-400 hover:text-red-300"
                        aria-label="Delete PicLink"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {section === 'api' && (
            <div className="space-y-5">
              <div>
                <h2 className="text-xl font-semibold text-white">Developer API</h2>
                <p className="text-xs text-zinc-400 mt-1">
                  REST v1 endpoint and key management for automated PicLink creation.
                </p>
              </div>
              {adminApiKey ? (
                <ApiTab
                  apiKey={adminApiKey}
                  origin={adminApiOrigin}
                  adminToken={adminToken}
                  onApiKeyUpdated={(newKey) => setAdminApiKey(newKey)}
                />
              ) : (
                <div className="h-48 rounded-2xl bg-[#111115] border border-white/10 animate-pulse" />
              )}
            </div>
          )}

          {section === 'settings' && settings && (
            <form onSubmit={handleSaveSettings} className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-semibold text-white">Branding &amp; Security</h2>
                  <p className="text-xs text-zinc-400 mt-1">
                    Configure your brand identity and admin credentials.
                  </p>
                </div>
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="min-h-[44px] px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold text-xs whitespace-nowrap shrink-0"
                >
                  {savingSettings ? 'Saving...' : 'Save Settings'}
                </button>
              </div>

              {settingsNotice && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
                  {settingsNotice}
                </div>
              )}

              <section className="bg-[#111115] border border-white/10 rounded-2xl p-5 space-y-5">
                <h3 className="text-sm font-semibold text-white">Site Branding</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-zinc-300 mb-1.5">Site / Brand Name</label>
                    <input
                      type="text"
                      value={settings.site_name}
                      onChange={(e) => setSettings({ ...settings, site_name: e.target.value })}
                      className="w-full min-h-[44px] rounded-xl bg-[#08080A] border border-white/10 px-3.5 text-sm text-white focus:border-emerald-500/60 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-300 mb-1.5">
                      Brand Logo (PNG/JPG/WebP)
                    </label>
                    <div className="flex items-center gap-2.5">
                      {settings.site_logo_url && !logoImgError ? (
                        <img
                          src={settings.site_logo_url}
                          alt="Brand logo"
                          referrerPolicy="no-referrer"
                          onError={() => setLogoImgError(true)}
                          className="w-10 h-10 rounded-xl object-cover border border-white/10 shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-xl bg-emerald-500 text-zinc-950 font-bold text-xs flex items-center justify-center shrink-0">
                          {(settings.site_name || 'LV').slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <input
                        ref={logoInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/gif"
                        className="hidden"
                        onChange={(e) => {
                          handleUploadLogo(e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        disabled={logoUploading}
                        onClick={() => logoInputRef.current?.click()}
                        className="min-h-[42px] px-3.5 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{logoUploading ? 'Uploading...' : 'Upload Logo'}</span>
                      </button>
                      {settings.site_logo_url && (
                        <button
                          type="button"
                          onClick={handleRemoveLogo}
                          className="min-h-[42px] px-3 rounded-xl border border-red-500/30 text-xs text-red-300 hover:bg-red-500/10 whitespace-nowrap shrink-0"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </section>

              {!envManaged && (
                <section className="bg-[#111115] border border-white/10 rounded-2xl p-5 space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold text-white">Change Admin Password</h3>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      Update the database-stored administrator password (minimum 8 characters).
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      type="password"
                      minLength={8}
                      value={newAdminPassword}
                      onChange={(e) => setNewAdminPassword(e.target.value)}
                      placeholder="New password (min 8 characters)"
                      className="flex-1 min-h-[44px] rounded-xl bg-[#08080A] border border-white/10 px-3.5 text-sm text-white focus:border-emerald-500/60 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={updatingPassword}
                      onClick={handleChangeAdminPassword}
                      className="min-h-[44px] px-4 rounded-xl border border-white/15 bg-white/[0.05] hover:bg-white/[0.1] text-xs font-semibold text-white whitespace-nowrap shrink-0"
                    >
                      {updatingPassword ? 'Updating...' : 'Update Password'}
                    </button>
                  </div>
                </section>
              )}
            </form>
          )}
        </main>
      </div>
    </div>
  );
}
