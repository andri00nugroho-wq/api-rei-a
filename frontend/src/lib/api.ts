const ENV_API_URL = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/+$/, "");

export function getApiBaseUrl(): string {
  if (typeof window !== "undefined") {
    // If no custom backend URL is set or it matches the current origin,
    // use relative path so Next.js rewrites proxy /api/* to FastAPI.
    if (!ENV_API_URL || ENV_API_URL === window.location.origin) {
      return "";
    }
  }
  return ENV_API_URL;
}

export function getPublicApiDisplayUrl(): string {
  if (typeof window !== "undefined") {
    return ENV_API_URL || window.location.origin;
  }
  return ENV_API_URL || "http://localhost:8000";
}

export interface Employee {
  nip: string;
  nama: string;
  cabang: string;
  perusahaan: string;
  sub_divisi: string;
  posisi_jabatan: string;
  kategori_jabatan: string;
  updated_at: string;
}

export interface EmployeeListResponse {
  total: number;
  limit: number;
  offset: number;
  data: Employee[];
}

export interface ApiKeyItem {
  id: number;
  name: string;
  key_prefix: string;
  is_active: boolean;
  request_count: number;
  last_used_at: string | null;
  created_at: string;
}

export interface ApiKeyCreateResponse {
  api_key: string;
  key_info: ApiKeyItem;
}

export interface SyncResponse {
  status: string;
  rows_synced: number;
  message: string;
  synced_at: string;
}

export interface DashboardStats {
  total_employees: number;
  total_companies: number;
  active_api_keys: number;
  total_api_requests: number;
  last_sync: SyncResponse | null;
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const baseUrl = getApiBaseUrl();
  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options?.headers || {}),
    },
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `HTTP ${res.status}`);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return res.json();
}

export const api = {
  getStats: () => request<DashboardStats>("/api/dashboard/stats"),
  getEmployees: (search?: string, perusahaan?: string) => {
    const params = new URLSearchParams();
    params.set("limit", "5000");
    if (search) params.set("search", search);
    if (perusahaan) params.set("perusahaan", perusahaan);
    const qs = params.toString();
    return request<EmployeeListResponse>(
      `/api/dashboard/employees${qs ? `?${qs}` : ""}`
    );
  },
  syncSheet: () =>
    request<SyncResponse>("/api/dashboard/sync", { method: "POST" }),
  seedSample: () =>
    request<SyncResponse>("/api/dashboard/seed-sample", { method: "POST" }),
  getKeys: () => request<ApiKeyItem[]>("/api/dashboard/keys"),
  createKey: (name: string) =>
    request<ApiKeyCreateResponse>("/api/dashboard/keys", {
      method: "POST",
      body: JSON.stringify({ name }),
    }),
  toggleKey: (id: number) =>
    request<ApiKeyItem>(`/api/dashboard/keys/${id}/toggle`, {
      method: "PATCH",
    }),
  deleteKey: (id: number) =>
    request<void>(`/api/dashboard/keys/${id}`, { method: "DELETE" }),
};
