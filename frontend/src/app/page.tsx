"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  Building2,
  Check,
  Code2,
  Copy,
  Database,
  KeyRound,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserCog,
  UserPlus,
  Users,
} from "lucide-react";
import {
  ApiError,
  ApiKeyItem,
  DashboardStats,
  Employee,
  UserItem,
  api,
  getApiBaseUrl,
  getPublicApiDisplayUrl,
} from "@/lib/api";

type TabType = "employees" | "keys" | "docs" | "users";

export default function DashboardPage() {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState<UserItem | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [activeTab, setActiveTab] = useState<TabType>("employees");
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [keys, setKeys] = useState<ApiKeyItem[]>([]);
  const [users, setUsers] = useState<UserItem[]>([]);

  const [search, setSearch] = useState("");
  const [companyFilter, setCompanyFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Create API key state
  const [newKeyName, setNewKeyName] = useState("");
  const [creatingKey, setCreatingKey] = useState(false);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  // User management state (superadmin)
  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newUserRole, setNewUserRole] = useState<"user" | "superadmin">("user");
  const [creatingUser, setCreatingUser] = useState(false);

  // Live API tester & docs state
  const [testApiKey, setTestApiKey] = useState("");
  const [testNip, setTestNip] = useState("");
  const [testSearch, setTestSearch] = useState("");
  const [testLimit, setTestLimit] = useState("10");
  const [testStatus, setTestStatus] = useState<number | null>(null);
  const [testResult, setTestResult] = useState<string>("");
  const [testingApi, setTestingApi] = useState(false);
  const [docLang, setDocLang] = useState<"curl" | "js" | "python" | "php">("curl");
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const loadAll = useCallback(async (userOverride?: UserItem | null) => {
    try {
      setLoading(true);
      const user = userOverride ?? currentUser;
      const [statsRes, empRes, keysRes, usersRes] = await Promise.all([
        api.getStats(),
        api.getEmployees(),
        api.getKeys(),
        user?.role === "superadmin" ? api.getUsers() : Promise.resolve([]),
      ]);
      setStats(statsRes);
      setEmployees(empRes.data);
      setKeys(keysRes);
      setUsers(usersRes);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
        return;
      }
      setNotice({
        type: "error",
        text: `Gagal terhubung ke backend (${getPublicApiDisplayUrl()}): ${
          err instanceof Error ? err.message : "Unknown error"
        }`,
      });
    } finally {
      setLoading(false);
    }
  }, [currentUser, router]);

  useEffect(() => {
    let active = true;
    api
      .me()
      .then((user) => {
        if (!active) return;
        setCurrentUser(user);
        setAuthChecked(true);
        loadAll(user);
      })
      .catch(() => {
        if (active) router.replace("/login");
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  const companies = useMemo(() => {
    const set = new Set(employees.map((e) => e.perusahaan).filter(Boolean));
    return Array.from(set).sort();
  }, [employees]);

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((e) => {
      if (companyFilter && e.perusahaan !== companyFilter) return false;
      if (!q) return true;
      return [
        e.nip,
        e.nama,
        e.cabang,
        e.perusahaan,
        e.sub_divisi,
        e.posisi_jabatan,
        e.kategori_jabatan,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [employees, search, companyFilter]);

  async function handleSync() {
    setSyncing(true);
    setNotice(null);
    try {
      const res = await api.syncSheet();
      setNotice({
        type: res.status === "success" ? "success" : "error",
        text: res.message,
      });
      await loadAll();
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Gagal sinkronisasi",
      });
    } finally {
      setSyncing(false);
    }
  }

  async function handleSeedSample() {
    setSyncing(true);
    setNotice(null);
    try {
      const res = await api.seedSample();
      setNotice({ type: "success", text: res.message });
      await loadAll();
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Gagal memuat sample",
      });
    } finally {
      setSyncing(false);
    }
  }

  async function handleCreateKey(e: React.FormEvent) {
    e.preventDefault();
    if (!newKeyName.trim()) return;
    setCreatingKey(true);
    setNotice(null);
    try {
      const res = await api.createKey(newKeyName.trim());
      setRevealedKey(res.api_key);
      setTestApiKey(res.api_key);
      setNewKeyName("");
      await loadAll();
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Gagal membuat API Key",
      });
    } finally {
      setCreatingKey(false);
    }
  }

  async function handleToggleKey(id: number) {
    try {
      await api.toggleKey(id);
      await loadAll();
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Gagal mengubah status key",
      });
    }
  }

  async function handleDeleteKey(id: number) {
    try {
      await api.deleteKey(id);
      await loadAll();
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Gagal menghapus API Key",
      });
    }
  }

  async function handleLogout() {
    try {
      await api.logout();
    } finally {
      router.replace("/login");
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    if (!newUsername.trim() || !newPassword) return;
    setCreatingUser(true);
    setNotice(null);
    try {
      const created = await api.createUser({
        username: newUsername.trim(),
        password: newPassword,
        role: newUserRole,
      });
      setNewUsername("");
      setNewPassword("");
      setNewUserRole("user");
      setNotice({
        type: "success",
        text: `User '${created.username}' berhasil ditambahkan (${created.role}).`,
      });
      await loadAll();
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Gagal menambahkan user",
      });
    } finally {
      setCreatingUser(false);
    }
  }

  async function handleToggleUser(id: number) {
    setNotice(null);
    try {
      await api.toggleUser(id);
      await loadAll();
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Gagal mengubah status user",
      });
    }
  }

  async function handleDeleteUser(id: number) {
    setNotice(null);
    try {
      await api.deleteUser(id);
      await loadAll();
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Gagal menghapus user",
      });
    }
  }

  async function copyText(text: string) {
    await navigator.clipboard.writeText(text);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 2000);
  }

  async function copySnippet(text: string) {
    await navigator.clipboard.writeText(text);
    setCopiedSnippet(true);
    setTimeout(() => setCopiedSnippet(false), 2000);
  }

  async function handleTestApi() {
    setTestingApi(true);
    setTestResult("");
    setTestStatus(null);
    try {
      const baseUrl = getApiBaseUrl();
      let endpoint = "";
      if (testNip.trim()) {
        endpoint = `${baseUrl}/api/v1/employees/${encodeURIComponent(testNip.trim())}`;
      } else {
        const params = new URLSearchParams();
        if (testSearch.trim()) params.set("search", testSearch.trim());
        params.set("limit", testLimit || "10");
        endpoint = `${baseUrl}/api/v1/employees?${params.toString()}`;
      }
      const res = await fetch(endpoint, {
        headers: {
          "X-API-Key": testApiKey.trim(),
        },
      });
      setTestStatus(res.status);
      const text = await res.text();
      try {
        setTestResult(JSON.stringify(JSON.parse(text), null, 2));
      } catch {
        setTestResult(text);
      }
      await loadAll();
    } catch (err) {
      setTestResult(
        JSON.stringify(
          { error: err instanceof Error ? err.message : "Request failed" },
          null,
          2
        )
      );
    } finally {
      setTestingApi(false);
    }
  }

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <p className="text-sm font-semibold text-slate-500">
          Memeriksa sesi login...
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Header */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500 text-white font-bold shadow-xs">
                REI
              </div>
              <div>
                <h1 className="text-lg font-extrabold tracking-tight text-slate-900">
                  Dashboard API Karyawan
                </h1>
                <p className="text-xs font-medium text-slate-500">
                  Google Sheets &bull; PostgreSQL 17 &bull; Python FastAPI
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {currentUser && (
              <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700">
                <span>{currentUser.username}</span>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold uppercase ${
                    currentUser.role === "superadmin"
                      ? "bg-amber-100 text-amber-800"
                      : "bg-slate-200 text-slate-700"
                  }`}
                >
                  {currentUser.role}
                </span>
              </div>
            )}
            <button
              onClick={handleSeedSample}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              <Database className="h-3.5 w-3.5 text-slate-500" />
              Muat Contoh
            </button>
            <button
              onClick={handleSync}
              disabled={syncing}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-amber-600 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`}
              />
              {syncing ? "Menyinkronkan..." : "Sync Google Sheet"}
            </button>
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              Keluar
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-6 space-y-6">
        {/* Notice Banner */}
        {notice && (
          <div
            className={`rounded-xl border px-4 py-3 text-sm font-semibold ${
              notice.type === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-rose-200 bg-rose-50 text-rose-800"
            }`}
          >
            {notice.text}
          </div>
        )}

        {/* Stats Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-xs font-bold uppercase tracking-wider">
                Total Karyawan
              </span>
              <Users className="h-4 w-4 text-amber-500" />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-slate-900">
              {stats?.total_employees ?? 0}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-xs font-bold uppercase tracking-wider">
                Perusahaan
              </span>
              <Building2 className="h-4 w-4 text-sky-500" />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-slate-900">
              {stats?.total_companies ?? 0}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-xs font-bold uppercase tracking-wider">
                API Key Aktif
              </span>
              <KeyRound className="h-4 w-4 text-emerald-500" />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-slate-900">
              {stats?.active_api_keys ?? 0}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-xs font-bold uppercase tracking-wider">
                Total Request API
              </span>
              <Activity className="h-4 w-4 text-violet-500" />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-slate-900">
              {stats?.total_api_requests ?? 0}
            </p>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
          <button
            onClick={() => setActiveTab("employees")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${
              activeTab === "employees"
                ? "bg-slate-900 text-white"
                : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
            }`}
          >
            <Users className="h-4 w-4" />
            Data Karyawan
          </button>

          <button
            onClick={() => setActiveTab("keys")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${
              activeTab === "keys"
                ? "bg-slate-900 text-white"
                : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
            }`}
          >
            <KeyRound className="h-4 w-4" />
            API Keys
          </button>

          <button
            onClick={() => setActiveTab("docs")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${
              activeTab === "docs"
                ? "bg-slate-900 text-white"
                : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
            }`}
          >
            <Code2 className="h-4 w-4" />
            Lihat &amp; Test API
          </button>

          {currentUser?.role === "superadmin" && (
            <button
              onClick={() => setActiveTab("users")}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${
                activeTab === "users"
                  ? "bg-slate-900 text-white"
                  : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
              }`}
            >
              <UserCog className="h-4 w-4" />
              Kelola User
            </button>
          )}
        </div>

        {/* TAB 1: Data Karyawan */}
        {activeTab === "employees" && (
          <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari NIP, Nama, Cabang, Perusahaan, Jabatan..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm font-medium text-slate-800 outline-none focus:border-amber-500 focus:bg-white"
                />
              </div>

              <select
                value={companyFilter}
                onChange={(e) => setCompanyFilter(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-700 outline-none focus:border-amber-500"
              >
                <option value="">Semua Perusahaan</option>
                {companies.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3">NIP</th>
                    <th className="px-4 py-3">Nama</th>
                    <th className="px-4 py-3">Cabang</th>
                    <th className="px-4 py-3">Perusahaan</th>
                    <th className="px-4 py-3">Sub Divisi</th>
                    <th className="px-4 py-3">Posisi/Jabatan</th>
                    <th className="px-4 py-3">Kategori Jabatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-4 py-10 text-center text-slate-400 font-semibold"
                      >
                        Memuat data...
                      </td>
                    </tr>
                  ) : filteredEmployees.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-4 py-10 text-center text-slate-400 font-semibold"
                      >
                        Belum ada data karyawan. Klik{" "}
                        <span className="text-amber-600">Sync Google Sheet</span>{" "}
                        atau <span className="text-slate-700">Muat Contoh</span>.
                      </td>
                    </tr>
                  ) : (
                    filteredEmployees.map((emp) => (
                      <tr key={emp.nip} className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-bold text-slate-700">
                          {emp.nip}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-bold text-slate-900">
                          {emp.nama}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                          {emp.cabang || "-"}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-700 font-medium">
                          {emp.perusahaan || "-"}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <span className="inline-flex rounded-lg bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700">
                            {emp.sub_divisi || "-"}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                          {emp.posisi_jabatan || "-"}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <span className="inline-flex rounded-lg bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-700">
                            {emp.kategori_jabatan || "-"}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* TAB 2: API Keys */}
        {activeTab === "keys" && (
          <section className="space-y-4">
            {/* Create Key Form */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="text-base font-extrabold text-slate-900">
                Buat API Key Baru
              </h2>
              <p className="mt-0.5 text-xs font-medium text-slate-500">
                Gunakan API Key ini pada header{" "}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-700">
                  X-API-Key
                </code>{" "}
                untuk mengakses endpoint karyawan.
              </p>

              <form
                onSubmit={handleCreateKey}
                className="mt-4 flex flex-wrap gap-3"
              >
                <input
                  type="text"
                  required
                  value={newKeyName}
                  onChange={(e) => setNewKeyName(e.target.value)}
                  placeholder="Nama aplikasi (contoh: HRIS Internal, Absensi App)"
                  className="flex-1 min-w-[240px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-medium outline-none focus:border-amber-500 focus:bg-white"
                />
                <button
                  type="submit"
                  disabled={creatingKey}
                  className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white transition hover:bg-slate-800 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                  {creatingKey ? "Membuat..." : "Generate API Key"}
                </button>
              </form>

              {revealedKey && (
                <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                  <p className="text-xs font-bold text-emerald-800">
                    API Key berhasil dibuat! Simpan sekarang karena hanya
                    ditampilkan sekali:
                  </p>
                  <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2">
                    <code className="overflow-x-auto font-mono text-xs font-bold text-slate-800">
                      {revealedKey}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyText(revealedKey)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                    >
                      {copiedKey ? (
                        <>
                          <Check className="h-3.5 w-3.5" /> Tersalin
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" /> Salin
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Keys Table */}
            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-extrabold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Nama</th>
                      <th className="px-4 py-3">Prefix</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Total Request</th>
                      <th className="px-4 py-3">Terakhir Dipakai</th>
                      <th className="px-4 py-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {keys.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-4 py-8 text-center text-slate-400 font-semibold"
                        >
                          Belum ada API Key. Buat satu di atas.
                        </td>
                      </tr>
                    ) : (
                      keys.map((k) => (
                        <tr key={k.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3 font-bold text-slate-900">
                            {k.name}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-600">
                            {k.key_prefix}...
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-0.5 text-xs font-bold ${
                                k.is_active
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-slate-100 text-slate-500"
                              }`}
                            >
                              <ShieldCheck className="h-3 w-3" />
                              {k.is_active ? "Aktif" : "Nonaktif"}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-semibold text-slate-700">
                            {k.request_count}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-500">
                            {k.last_used_at
                              ? new Date(k.last_used_at).toLocaleString("id-ID")
                              : "Belum pernah"}
                          </td>
                          <td className="px-4 py-3 text-right space-x-2">
                            <button
                              onClick={() => handleToggleKey(k.id)}
                              className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100"
                            >
                              {k.is_active ? "Nonaktifkan" : "Aktifkan"}
                            </button>
                            <button
                              onClick={() => handleDeleteKey(k.id)}
                              className="inline-flex items-center rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-bold text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {/* TAB 3: API Docs & Tester */}
        {activeTab === "docs" && (() => {
          const displayUrl = getPublicApiDisplayUrl();
          const sampleKey = testApiKey.trim() || "rei_YOUR_API_KEY";
          const codeSnippets: Record<"curl" | "js" | "python" | "php", string> = {
            curl: `curl -X GET "${displayUrl}/api/v1/employees?limit=10" \\\n  -H "X-API-Key: ${sampleKey}"`,
            js: `const res = await fetch("${displayUrl}/api/v1/employees?limit=10", {\n  headers: {\n    "X-API-Key": "${sampleKey}"\n  }\n});\nconst data = await res.json();\nconsole.log(data);`,
            python: `import requests\n\nres = requests.get(\n    "${displayUrl}/api/v1/employees",\n    params={"limit": 10},\n    headers={"X-API-Key": "${sampleKey}"},\n)\nprint(res.json())`,
            php: `<?php\n$ch = curl_init("${displayUrl}/api/v1/employees?limit=10");\ncurl_setopt_array($ch, [\n  CURLOPT_RETURNTRANSFER => true,\n  CURLOPT_HTTPHEADER => ["X-API-Key: ${sampleKey}"]\n]);\n$response = curl_exec($ch);\necho $response;`,
          };

          return (
            <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              {/* Left: Dokumentasi Lengkap */}
              <div className="lg:col-span-7 space-y-5">
                {/* Base URL & Auth */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-extrabold text-slate-900">
                        Dokumentasi Public API v1
                      </h2>
                      <p className="mt-0.5 text-xs font-medium text-slate-500">
                        REST API JSON data karyawan dari Google Sheets.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => copySnippet(displayUrl)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Salin Base URL
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                        Base URL
                      </p>
                      <code className="mt-1 block break-all font-mono text-xs font-bold text-slate-800">
                        {displayUrl}
                      </code>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                        Autentikasi Header
                      </p>
                      <code className="mt-1 block font-mono text-xs font-bold text-amber-700">
                        X-API-Key: rei_...
                      </code>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        Atau <code>Authorization: Bearer rei_...</code>
                      </p>
                    </div>
                  </div>
                </div>

                {/* Endpoint 1 */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-emerald-600 px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                      GET
                    </span>
                    <code className="font-mono text-sm font-bold text-slate-900">
                      /api/v1/employees
                    </code>
                  </div>
                  <p className="text-xs font-medium text-slate-600">
                    Mengambil daftar seluruh karyawan beserta total data dan pagination.
                  </p>

                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 font-extrabold text-slate-500">
                        <tr>
                          <th className="px-3 py-2">Query Param</th>
                          <th className="px-3 py-2">Tipe</th>
                          <th className="px-3 py-2">Keterangan</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-600">
                        <tr>
                          <td className="px-3 py-2 font-mono font-bold text-slate-800">search</td>
                          <td className="px-3 py-2">string</td>
                          <td className="px-3 py-2">Cari NIP, Nama, Cabang, Perusahaan, atau Jabatan</td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2 font-mono font-bold text-slate-800">perusahaan</td>
                          <td className="px-3 py-2">string</td>
                          <td className="px-3 py-2">Filter nama perusahaan persis (mis. <code>PT Emas Murni Asli</code>)</td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2 font-mono font-bold text-slate-800">sub_divisi</td>
                          <td className="px-3 py-2">string</td>
                          <td className="px-3 py-2">Filter Sub Divisi (mis. <code>Frontliner</code>)</td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2 font-mono font-bold text-slate-800">kategori_jabatan</td>
                          <td className="px-3 py-2">string</td>
                          <td className="px-3 py-2">Filter Kategori Jabatan (mis. <code>Head Store</code>)</td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2 font-mono font-bold text-slate-800">limit / offset</td>
                          <td className="px-3 py-2">integer</td>
                          <td className="px-3 py-2">Pagination (default <code>limit=100</code>, maks <code>5000</code>)</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  <div>
                    <p className="mb-1.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                      Contoh Response 200 OK
                    </p>
                    <pre className="overflow-x-auto rounded-xl bg-slate-900 p-3.5 font-mono text-[11px] leading-relaxed text-emerald-300">
{`{
  "total": 1812,
  "limit": 100,
  "offset": 0,
  "data": [
    {
      "nip": "EMA.0821001",
      "nama": "Bunga Claudia Laura",
      "cabang": "Sunter",
      "perusahaan": "PT Raja Emas Indonesia",
      "sub_divisi": "Frontliner",
      "posisi_jabatan": "Head",
      "kategori_jabatan": "Head Store",
      "updated_at": "2026-12-09T02:00:00Z"
    }
  ]
}`}
                    </pre>
                  </div>
                </div>

                {/* Endpoint 2 */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-emerald-600 px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                      GET
                    </span>
                    <code className="font-mono text-sm font-bold text-slate-900">
                      /api/v1/employees/{"{nip}"}
                    </code>
                  </div>
                  <p className="text-xs font-medium text-slate-600">
                    Mengambil detail 1 karyawan berdasarkan NIP (contoh: <code>EMA.0821001</code>). Mengembalikan <code>404</code> jika NIP tidak ditemukan.
                  </p>
                </div>

                {/* Multi-language Examples */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Contoh Integrasi Kode
                    </h3>
                    <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
                      {(
                        [
                          ["curl", "cURL"],
                          ["js", "JavaScript"],
                          ["python", "Python"],
                          ["php", "PHP"],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setDocLang(key)}
                          className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                            docLang === key
                              ? "bg-white text-slate-900 shadow-xs"
                              : "text-slate-500 hover:text-slate-800"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => copySnippet(codeSnippets[docLang])}
                      className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-slate-200 hover:bg-slate-700"
                    >
                      {copiedSnippet ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-400" /> Tersalin
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" /> Salin
                        </>
                      )}
                    </button>
                    <pre className="overflow-x-auto rounded-xl bg-slate-900 p-4 pr-20 font-mono text-xs leading-relaxed text-slate-100">
                      {codeSnippets[docLang]}
                    </pre>
                  </div>
                </div>
              </div>

              {/* Right: Interactive API Playground */}
              <div className="lg:col-span-5">
                <div className="sticky top-6 rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                  <div>
                    <h2 className="text-base font-extrabold text-slate-900">
                      Playground / Test API
                    </h2>
                    <p className="mt-0.5 text-xs font-medium text-slate-500">
                      Uji endpoint langsung menggunakan API Key Anda.
                    </p>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">
                        API Key (X-API-Key)
                      </label>
                      <input
                        type="text"
                        value={testApiKey}
                        onChange={(e) => setTestApiKey(e.target.value)}
                        placeholder="Tempel API Key (rei_...)"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs outline-none focus:border-amber-500 focus:bg-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">
                        NIP Spesifik (Opsional)
                      </label>
                      <input
                        type="text"
                        value={testNip}
                        onChange={(e) => setTestNip(e.target.value)}
                        placeholder="Kosongkan untuk list, atau isi EMA.0821001"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium outline-none focus:border-amber-500 focus:bg-white"
                      />
                    </div>

                    {!testNip.trim() && (
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-xs font-bold text-slate-600 mb-1">
                            Query search
                          </label>
                          <input
                            type="text"
                            value={testSearch}
                            onChange={(e) => setTestSearch(e.target.value)}
                            placeholder="mis. Sunter"
                            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium outline-none focus:border-amber-500 focus:bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-600 mb-1">
                            Limit
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={5000}
                            value={testLimit}
                            onChange={(e) => setTestLimit(e.target.value)}
                            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium outline-none focus:border-amber-500 focus:bg-white"
                          />
                        </div>
                      </div>
                    )}

                    <button
                      onClick={handleTestApi}
                      disabled={testingApi || !testApiKey.trim()}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-amber-600 disabled:opacity-50"
                    >
                      {testingApi ? "Mengirim Request..." : "Kirim Request"}
                    </button>
                  </div>

                  {(testResult || testStatus !== null) && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-500">
                          Response
                        </span>
                        {testStatus !== null && (
                          <span
                            className={`rounded-lg px-2 py-0.5 font-mono text-[11px] font-bold ${
                              testStatus >= 200 && testStatus < 300
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-rose-50 text-rose-700"
                            }`}
                          >
                            HTTP {testStatus}
                          </span>
                        )}
                      </div>
                      <pre className="max-h-96 overflow-auto rounded-xl bg-slate-900 p-3.5 font-mono text-[11px] leading-relaxed text-emerald-300">
                        {testResult}
                      </pre>
                    </div>
                  )}
                </div>
              </div>
            </section>
          );
        })()}

        {/* TAB 4: Kelola User (Superadmin Only) */}
        {activeTab === "users" && currentUser?.role === "superadmin" && (
          <section className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="text-base font-extrabold text-slate-900">
                Tambah User Baru
              </h2>
              <p className="mt-0.5 text-xs font-medium text-slate-500">
                User yang ditambahkan dapat login ke dashboard menggunakan username dan password.
              </p>

              <form
                onSubmit={handleCreateUser}
                className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4"
              >
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={64}
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  placeholder="Username (mis. staff_rei)"
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-medium text-slate-800 outline-none focus:border-amber-500 focus:bg-white"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  maxLength={128}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Password (min. 6 karakter)"
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-medium text-slate-800 outline-none focus:border-amber-500 focus:bg-white"
                />
                <select
                  value={newUserRole}
                  onChange={(e) =>
                    setNewUserRole(e.target.value as "user" | "superadmin")
                  }
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-semibold text-slate-800 outline-none focus:border-amber-500 focus:bg-white"
                >
                  <option value="user">User</option>
                  <option value="superadmin">Superadmin</option>
                </select>
                <button
                  type="submit"
                  disabled={creatingUser || !newUsername.trim() || newPassword.length < 6}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-sm font-bold text-white shadow-xs transition hover:bg-amber-600 disabled:opacity-50"
                >
                  <UserPlus className="h-4 w-4" />
                  {creatingUser ? "Menyimpan..." : "Tambah User"}
                </button>
              </form>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 px-5 py-3.5">
                <h3 className="text-sm font-extrabold text-slate-900">
                  Daftar User ({users.length})
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-bold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Username</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Login Terakhir</th>
                      <th className="px-4 py-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {users.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-4 py-10 text-center text-slate-400"
                        >
                          Belum ada user terdaftar.
                        </td>
                      </tr>
                    ) : (
                      users.map((u) => {
                        const isSelf = u.id === currentUser.id;
                        return (
                          <tr key={u.id} className="hover:bg-slate-50/80">
                            <td className="px-4 py-3 font-bold text-slate-900">
                              {u.username}
                              {isSelf && (
                                <span className="ml-2 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">
                                  Anda
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${
                                  u.role === "superadmin"
                                    ? "bg-amber-50 text-amber-700"
                                    : "bg-slate-100 text-slate-700"
                                }`}
                              >
                                {u.role}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                                  u.is_active
                                    ? "bg-emerald-50 text-emerald-700"
                                    : "bg-rose-50 text-rose-700"
                                }`}
                              >
                                {u.is_active ? "Aktif" : "Nonaktif"}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-500">
                              {u.last_login_at
                                ? new Date(u.last_login_at).toLocaleString("id-ID")
                                : "Belum pernah"}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center gap-2">
                                <button
                                  onClick={() => handleToggleUser(u.id)}
                                  disabled={isSelf}
                                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                                >
                                  {u.is_active ? "Nonaktifkan" : "Aktifkan"}
                                </button>
                                <button
                                  onClick={() => handleDeleteUser(u.id)}
                                  disabled={isSelf}
                                  className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100 disabled:opacity-40"
                                  title="Hapus User"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
