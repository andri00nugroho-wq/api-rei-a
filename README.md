# API Karyawan REI

REST API dan Dashboard manajemen API Key untuk data karyawan dari Google Sheets, dibangun dengan:
- **Backend**: Python 3.12+ & FastAPI (latest)
- **Database**: PostgreSQL 17
- **Frontend**: Next.js (App Router, latest), Tailwind CSS, font **Nunito**

## 1. Jalankan PostgreSQL 17 (Docker)

Salin `.env.example` menjadi `.env`:
```powershell
copy .env.example .env
```

Jalankan container PostgreSQL 17:
```powershell
docker compose up -d
```

## 2. Jalankan Backend Python (FastAPI)

```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Dokumentasi Swagger otomatis tersedia di: `http://localhost:8000/docs`

## 3. Jalankan Frontend Next.js

```powershell
cd frontend
npm install
npm run dev
```

Buka dashboard di: `http://localhost:3000`

## 4. Akses Google Sheet

Saat ini URL Google Sheet mengembalikan **403 Forbidden** (akses privat). Agar backend bisa mengambil data langsung dari Google Sheet, pilih salah satu cara:
1. **Cara Mudah (Link Publik View-Only)**: Di Google Sheets klik **Share** -> **General access** -> pilih **Anyone with the link (Viewer)**. Lalu klik **Sync Google Sheet** di dashboard.
2. **Cara Privat (Service Account)**:
   - Buat Service Account di Google Cloud Console dan aktifkan **Google Sheets API**.
   - Download file JSON key dan simpan sebagai `credentials.json` di root project (`c:\API-REI\credentials.json`).
   - Bagikan (Share) Google Sheet ke email Service Account tersebut (`...@...iam.gserviceaccount.com`).
   - Isi `GOOGLE_SERVICE_ACCOUNT_FILE=credentials.json` di `.env`.

## 5. Endpoint Public API

Semua endpoint `/api/v1/*` membutuhkan header `X-API-Key: <api_key>` (atau `Authorization: Bearer <api_key>`):

- `GET /api/v1/employees` — Daftar karyawan (mendukung query `search`, `perusahaan`, `sub_divisi`, `kategori_jabatan`, `limit`, `offset`)
- `GET /api/v1/employees/{nip}` — Detail karyawan berdasarkan NIP
