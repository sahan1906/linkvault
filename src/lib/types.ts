export interface PublicSettings {
  site_name: string;
  site_logo_url: string;
}

export interface WorkspaceStats {
  total_links: number;
  total_clicks: number;
}

export interface BootstrapResponse {
  status: string;
  stats: WorkspaceStats;
  settings: PublicSettings;
  origin: string;
}

export interface LinkItem {
  id: number;
  slug: string;
  destination_url: string;
  title: string;
  description: string;
  image_url: string;
  verified_clicks: number;
  expires_at: number | null;
  is_disabled: number;
  created_at: number;
  is_piclink: boolean;
  domain: string;
  piclink_url: string;
  preview_url: string;
}

export interface AdminDashboardMetrics {
  total_links: number;
  total_clicks: number;
  uploaded_images_count: number;
  abuse_reports_count: number;
}

export interface AdminLinkRow {
  id: number;
  slug: string;
  destination_url: string;
  title: string;
  image_url: string;
  verified_clicks: number;
  is_disabled: number;
  reports_count: number;
  created_at: number;
}

export interface AdminSettings {
  site_name: string;
  site_logo_url: string;
}
