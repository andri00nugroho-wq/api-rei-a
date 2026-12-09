import csv
import io
import re
import time
from datetime import datetime, timezone
from pathlib import Path

import gspread
import httpx
from google.oauth2.service_account import Credentials
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Employee, SyncLog

_CACHE_TTL_SECONDS = 60
_sheet_cache: dict[str, object] = {
    "fetched_at": 0.0,
    "fetched_dt": None,
    "rows": [],
}


HEADER_ALIASES: dict[str, set[str]] = {
    "nip": {"nip", "nik", "noinduk", "idkaryawan"},
    "nama": {"nama", "namakaryawan", "namalengkap", "name"},
    "cabang": {"cabang", "lokasi", "outlet", "toko", "penempatan", "area", "store", "unit"},
    "perusahaan": {"perusahaan", "pt", "company"},
    "sub_divisi": {"subdivisi", "subdiv", "divisi"},
    "posisi_jabatan": {"posisijabatan", "posisi", "jabatan"},
    "kategori_jabatan": {"kategorijabatan", "kategori"},
}


def _normalize_header(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", text.strip().lower())


def _map_columns(headers: list[str]) -> dict[str, int]:
    col_map: dict[str, int] = {}
    for idx, raw_header in enumerate(headers):
        norm = _normalize_header(raw_header)
        for field, aliases in HEADER_ALIASES.items():
            if norm in aliases and field not in col_map:
                col_map[field] = idx
                break

    # Fallback: if there is an unnamed column right between Nama and Perusahaan
    if "cabang" not in col_map and "nama" in col_map and "perusahaan" in col_map:
        nama_idx = col_map["nama"]
        perusahaan_idx = col_map["perusahaan"]
        if perusahaan_idx - nama_idx == 2:
            col_map["cabang"] = nama_idx + 1

    return col_map


def _find_header_row(rows: list[list[str]]) -> tuple[int, dict[str, int]]:
    for idx, row in enumerate(rows[:10]):
        col_map = _map_columns(row)
        if "nip" in col_map and "nama" in col_map:
            return idx, col_map
    raise ValueError(
        "Header kolom 'NIP' dan 'Nama' tidak ditemukan pada 10 baris pertama Google Sheet."
    )


def _fetch_rows_from_service_account(sa_path: Path) -> list[list[str]]:
    scopes = ["https://www.googleapis.com/auth/spreadsheets.readonly"]
    creds = Credentials.from_service_account_file(str(sa_path), scopes=scopes)
    client = gspread.authorize(creds)
    spreadsheet = client.open_by_key(settings.google_sheet_id)
    gid = int(settings.google_sheet_gid)
    worksheet = None
    for ws in spreadsheet.worksheets():
        if ws.id == gid:
            worksheet = ws
            break
    if worksheet is None:
        worksheet = spreadsheet.sheet1
    return worksheet.get_all_values()


def _fetch_rows_from_public_csv() -> list[list[str]]:
    url = (
        f"https://docs.google.com/spreadsheets/d/{settings.google_sheet_id}"
        f"/export?format=csv&gid={settings.google_sheet_gid}"
    )
    with httpx.Client(follow_redirects=True, timeout=30.0) as client:
        resp = client.get(url)
        if resp.status_code in (401, 403):
            raise PermissionError(
                "Google Sheet mengembalikan 403 Forbidden (sheet bersifat privat). "
                "Ubah akses sheet menjadi 'Anyone with the link can view' atau konfigurasi "
                "GOOGLE_SERVICE_ACCOUNT_FILE di .env."
            )
        resp.raise_for_status()
        text = resp.content.decode("utf-8-sig", errors="replace")
        return list(csv.reader(io.StringIO(text)))


def fetch_sheet_rows() -> list[list[str]]:
    if settings.google_service_account_file:
        sa_path = Path(settings.google_service_account_file)
        if not sa_path.is_absolute():
            sa_path = Path(__file__).resolve().parents[3] / sa_path
        if sa_path.exists():
            return _fetch_rows_from_service_account(sa_path)
    return _fetch_rows_from_public_csv()


def _cell(row: list[str], idx: int | None) -> str:
    if idx is None or idx >= len(row):
        return ""
    return row[idx].strip()


def _derive_kategori_jabatan(posisi: str, sub_divisi: str) -> str:
    if posisi.strip().lower() == "head" and sub_divisi.strip().lower() == "frontliner":
        return "Head Store"
    return posisi.strip()


def get_employees_from_sheet(force_refresh: bool = False) -> tuple[list[dict], datetime]:
    """Fetch employee rows directly from Google Sheet with a 60s in-memory cache."""
    now_mono = time.monotonic()
    cached_rows = _sheet_cache["rows"]
    cached_dt = _sheet_cache["fetched_dt"]
    if (
        not force_refresh
        and cached_rows
        and cached_dt is not None
        and (now_mono - float(_sheet_cache["fetched_at"])) < _CACHE_TTL_SECONDS
    ):
        return cached_rows, cached_dt  # type: ignore[return-value]

    rows = fetch_sheet_rows()
    header_idx, col_map = _find_header_row(rows)
    data_rows = rows[header_idx + 1 :]
    now_dt = datetime.now(timezone.utc)

    parsed: dict[str, dict] = {}
    for row in data_rows:
        nip = _cell(row, col_map.get("nip"))
        nama = _cell(row, col_map.get("nama"))
        if not nip or not nama:
            continue
        sub_divisi = _cell(row, col_map.get("sub_divisi"))
        posisi_jabatan = _cell(row, col_map.get("posisi_jabatan"))
        kategori_jabatan = _cell(row, col_map.get("kategori_jabatan")) or _derive_kategori_jabatan(
            posisi_jabatan, sub_divisi
        )
        parsed[nip] = {
            "nip": nip,
            "nama": nama,
            "cabang": _cell(row, col_map.get("cabang")),
            "perusahaan": _cell(row, col_map.get("perusahaan")),
            "sub_divisi": sub_divisi,
            "posisi_jabatan": posisi_jabatan,
            "kategori_jabatan": kategori_jabatan,
            "updated_at": now_dt,
        }

    result = sorted(parsed.values(), key=lambda x: x["nip"])
    _sheet_cache["fetched_at"] = now_mono
    _sheet_cache["fetched_dt"] = now_dt
    _sheet_cache["rows"] = result
    return result, now_dt


def sync_employees_from_sheet(db: Session) -> SyncLog:
    try:
        rows = fetch_sheet_rows()
        header_idx, col_map = _find_header_row(rows)
        data_rows = rows[header_idx + 1 :]

        parsed: dict[str, dict[str, str]] = {}
        for row in data_rows:
            nip = _cell(row, col_map.get("nip"))
            nama = _cell(row, col_map.get("nama"))
            if not nip or not nama:
                continue
            sub_divisi = _cell(row, col_map.get("sub_divisi"))
            posisi_jabatan = _cell(row, col_map.get("posisi_jabatan"))
            kategori_jabatan = _cell(row, col_map.get("kategori_jabatan")) or _derive_kategori_jabatan(
                posisi_jabatan, sub_divisi
            )
            parsed[nip] = {
                "nip": nip,
                "nama": nama,
                "cabang": _cell(row, col_map.get("cabang")),
                "perusahaan": _cell(row, col_map.get("perusahaan")),
                "sub_divisi": sub_divisi,
                "posisi_jabatan": posisi_jabatan,
                "kategori_jabatan": kategori_jabatan,
            }

        now = datetime.now(timezone.utc)
        existing_by_nip = {
            emp.nip: emp for emp in db.scalars(select(Employee)).all()
        }

        for nip, item in parsed.items():
            emp = existing_by_nip.get(nip)
            if emp is None:
                db.add(Employee(**item, updated_at=now))
            else:
                emp.nama = item["nama"]
                emp.cabang = item["cabang"]
                emp.perusahaan = item["perusahaan"]
                emp.sub_divisi = item["sub_divisi"]
                emp.posisi_jabatan = item["posisi_jabatan"]
                emp.kategori_jabatan = item["kategori_jabatan"]
                emp.updated_at = now

        stale_nips = set(existing_by_nip.keys()) - set(parsed.keys())
        if stale_nips:
            db.execute(delete(Employee).where(Employee.nip.in_(stale_nips)))

        log = SyncLog(
            status="success",
            rows_synced=len(parsed),
            message=f"Berhasil sinkronisasi {len(parsed)} data karyawan dari Google Sheet.",
            synced_at=now,
        )
        db.add(log)
        db.commit()
        db.refresh(log)
        return log
    except Exception as exc:
        db.rollback()
        log = SyncLog(
            status="error",
            rows_synced=0,
            message=str(exc),
            synced_at=datetime.now(timezone.utc),
        )
        db.add(log)
        db.commit()
        db.refresh(log)
        return log


SAMPLE_EMPLOYEES = [
    {
        "nip": "EMA.0821001",
        "nama": "Bunga Claudia Laura",
        "cabang": "Sunter",
        "perusahaan": "PT Raja Emas Indonesia",
        "sub_divisi": "Frontliner",
        "posisi_jabatan": "Head",
        "kategori_jabatan": "Head Store",
    },
    {
        "nip": "EMA.0322001",
        "nama": "Arwinda Pakpahan",
        "cabang": "PIK (Batavia)",
        "perusahaan": "PT Emas Murni Asli",
        "sub_divisi": "Frontliner",
        "posisi_jabatan": "Koordinator",
        "kategori_jabatan": "Koordinator",
    },
    {
        "nip": "EMA.0922002",
        "nama": "Ayu Lestari",
        "cabang": "Ciledug",
        "perusahaan": "PT Emas Murni Asli",
        "sub_divisi": "Frontliner",
        "posisi_jabatan": "Staff",
        "kategori_jabatan": "Staff",
    },
]


def seed_sample_employees(db: Session) -> SyncLog:
    now = datetime.now(timezone.utc)
    existing = {emp.nip: emp for emp in db.scalars(select(Employee)).all()}
    for item in SAMPLE_EMPLOYEES:
        emp = existing.get(item["nip"])
        if emp is None:
            db.add(Employee(**item, updated_at=now))
        else:
            for k, v in item.items():
                setattr(emp, k, v)
            emp.updated_at = now
    log = SyncLog(
        status="success",
        rows_synced=len(SAMPLE_EMPLOYEES),
        message="Data contoh berhasil dimuat ke PostgreSQL 17.",
        synced_at=now,
    )
    db.add(log)
    db.commit()
    db.refresh(log)
    return log
