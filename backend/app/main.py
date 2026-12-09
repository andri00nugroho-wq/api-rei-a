import logging
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import Depends, FastAPI, HTTPException, Query, Response, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import desc, func, or_, select, text
from sqlalchemy.orm import Session

from app.auth import (
    SESSION_COOKIE_NAME,
    create_session_token,
    ensure_default_superadmin,
    generate_api_key,
    get_current_user,
    hash_password,
    require_superadmin,
    verify_api_key,
    verify_password,
)
from app.config import settings
from app.database import Base, SessionLocal, engine, get_db
from app.models import ApiKey, Employee, SyncLog, User
from app.schemas import (
    ApiKeyCreate,
    ApiKeyCreateResponse,
    ApiKeyOut,
    AuthResponse,
    DashboardStats,
    EmployeeListResponse,
    EmployeeOut,
    LoginRequest,
    SyncResponse,
    UserCreate,
    UserOut,
)
from app.services.sheets import (
    get_employees_from_sheet,
    seed_sample_employees,
    sync_employees_from_sheet,
)

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI):
    try:
        Base.metadata.create_all(bind=engine)
        with SessionLocal() as db:
            ensure_default_superadmin(db)
    except Exception as exc:
        logger.warning("Database init skipped/failed on startup: %s", exc)
    yield


app = FastAPI(
    title="API Karyawan REI",
    description="REST API data karyawan dari Google Sheets & PostgreSQL 17 dengan manajemen API Key.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _query_employees_from_sheet(
    search: str | None = None,
    perusahaan: str | None = None,
    sub_divisi: str | None = None,
    kategori_jabatan: str | None = None,
    limit: int = 100,
    offset: int = 0,
) -> EmployeeListResponse:
    rows, _ = get_employees_from_sheet()
    filtered = rows

    if search:
        q = search.strip().lower()
        filtered = [
            r
            for r in filtered
            if q
            in " ".join(
                [
                    r["nip"],
                    r["nama"],
                    r["cabang"],
                    r["perusahaan"],
                    r["sub_divisi"],
                    r["posisi_jabatan"],
                    r["kategori_jabatan"],
                ]
            ).lower()
        ]
    if perusahaan:
        filtered = [r for r in filtered if r["perusahaan"] == perusahaan]
    if sub_divisi:
        filtered = [r for r in filtered if r["sub_divisi"] == sub_divisi]
    if kategori_jabatan:
        filtered = [r for r in filtered if r["kategori_jabatan"] == kategori_jabatan]

    total = len(filtered)
    sliced = filtered[offset : offset + limit]
    return EmployeeListResponse(
        total=total,
        limit=limit,
        offset=offset,
        data=[EmployeeOut(**r) for r in sliced],
    )


def _query_employees(
    db: Session,
    search: str | None = None,
    perusahaan: str | None = None,
    sub_divisi: str | None = None,
    kategori_jabatan: str | None = None,
    limit: int = 100,
    offset: int = 0,
) -> EmployeeListResponse:
    stmt = select(Employee)
    count_stmt = select(func.count(Employee.id))

    filters = []
    if search:
        pattern = f"%{search.strip()}%"
        filters.append(
            or_(
                Employee.nip.ilike(pattern),
                Employee.nama.ilike(pattern),
                Employee.cabang.ilike(pattern),
                Employee.perusahaan.ilike(pattern),
                Employee.sub_divisi.ilike(pattern),
                Employee.posisi_jabatan.ilike(pattern),
                Employee.kategori_jabatan.ilike(pattern),
            )
        )
    if perusahaan:
        filters.append(Employee.perusahaan == perusahaan)
    if sub_divisi:
        filters.append(Employee.sub_divisi == sub_divisi)
    if kategori_jabatan:
        filters.append(Employee.kategori_jabatan == kategori_jabatan)

    if filters:
        stmt = stmt.where(*filters)
        count_stmt = count_stmt.where(*filters)

    total = db.scalar(count_stmt) or 0
    rows = db.scalars(stmt.order_by(Employee.nip.asc()).offset(offset).limit(limit)).all()
    return EmployeeListResponse(
        total=total,
        limit=limit,
        offset=offset,
        data=[EmployeeOut.model_validate(r) for r in rows],
    )


@app.get("/api/health")
def health_check(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1"))
        return {"status": "ok", "db": "connected"}
    except Exception as exc:
        return {"status": "ok", "db": f"error: {exc}"}


# ==============================================================================
# Authentication Endpoints
# ==============================================================================
@app.post("/api/auth/login", response_model=AuthResponse, tags=["Auth"])
def login(payload: LoginRequest, response: Response, db: Session = Depends(get_db)):
    try:
        Base.metadata.create_all(bind=engine, checkfirst=True)
        ensure_default_superadmin(db)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Database PostgreSQL belum terhubung: {exc}",
        )

    username = payload.username.strip().lower()
    user = db.scalar(select(User).where(User.username == username))
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Username atau password salah.",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Akun ini sedang dinonaktifkan.",
        )

    user.last_login_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(user)

    token = create_session_token(user)
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        max_age=settings.session_ttl_hours * 3600,
        path="/",
    )
    return AuthResponse(user=UserOut.model_validate(user))


@app.post("/api/auth/logout", status_code=status.HTTP_204_NO_CONTENT, tags=["Auth"])
def logout(response: Response):
    response.delete_cookie(key=SESSION_COOKIE_NAME, path="/")


@app.get("/api/auth/me", response_model=UserOut, tags=["Auth"])
def get_me(current_user: User = Depends(get_current_user)):
    return UserOut.model_validate(current_user)


# ==============================================================================
# Public API v1 (Protected by API Key)
# ==============================================================================
@app.get("/api/v1/employees", response_model=EmployeeListResponse, tags=["Public API v1"])
def list_employees_v1(
    search: str | None = Query(default=None, description="Cari NIP, Nama, Cabang, Perusahaan, Jabatan"),
    perusahaan: str | None = Query(default=None),
    sub_divisi: str | None = Query(default=None),
    kategori_jabatan: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=5000),
    offset: int = Query(default=0, ge=0),
    _: ApiKey = Depends(verify_api_key),
):
    return _query_employees_from_sheet(search, perusahaan, sub_divisi, kategori_jabatan, limit, offset)


@app.get("/api/v1/employees/{nip}", response_model=EmployeeOut, tags=["Public API v1"])
def get_employee_by_nip_v1(
    nip: str,
    _: ApiKey = Depends(verify_api_key),
):
    rows, _ = get_employees_from_sheet()
    emp = next((r for r in rows if r["nip"] == nip), None)
    if not emp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Karyawan tidak ditemukan.")
    return EmployeeOut(**emp)


# ==============================================================================
# Dashboard Management Endpoints
# ==============================================================================
@app.get("/api/dashboard/stats", response_model=DashboardStats, tags=["Dashboard"])
def get_dashboard_stats(
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    rows, fetched_dt = get_employees_from_sheet()
    total_employees = len(rows)
    total_companies = len({r["perusahaan"] for r in rows if r["perusahaan"]})

    active_api_keys = 0
    total_api_requests = 0
    try:
        active_api_keys = db.scalar(
            select(func.count(ApiKey.id)).where(ApiKey.is_active.is_(True))
        ) or 0
        total_api_requests = db.scalar(select(func.coalesce(func.sum(ApiKey.request_count), 0))) or 0
    except Exception as exc:
        logger.warning("API Key stats unavailable: %s", exc)

    last_sync = SyncResponse(
        status="success",
        rows_synced=total_employees,
        message="Data diambil langsung dari Google Sheet.",
        synced_at=fetched_dt,
    )
    return DashboardStats(
        total_employees=total_employees,
        total_companies=total_companies,
        active_api_keys=active_api_keys,
        total_api_requests=total_api_requests,
        last_sync=last_sync,
    )


@app.get("/api/dashboard/employees", response_model=EmployeeListResponse, tags=["Dashboard"])
def list_employees_dashboard(
    search: str | None = Query(default=None),
    perusahaan: str | None = Query(default=None),
    sub_divisi: str | None = Query(default=None),
    limit: int = Query(default=5000, ge=1, le=10000),
    offset: int = Query(default=0, ge=0),
    _: User = Depends(get_current_user),
):
    return _query_employees_from_sheet(search, perusahaan, sub_divisi, None, limit, offset)


@app.post("/api/dashboard/sync", response_model=SyncResponse, tags=["Dashboard"])
def trigger_sheet_sync(_: User = Depends(get_current_user)):
    try:
        rows, fetched_dt = get_employees_from_sheet(force_refresh=True)
        return SyncResponse(
            status="success",
            rows_synced=len(rows),
            message=f"Berhasil memuat {len(rows)} data karyawan langsung dari Google Sheet.",
            synced_at=fetched_dt,
        )
    except Exception as exc:
        from datetime import datetime, timezone

        return SyncResponse(
            status="error",
            rows_synced=0,
            message=str(exc),
            synced_at=datetime.now(timezone.utc),
        )


@app.post("/api/dashboard/seed-sample", response_model=SyncResponse, tags=["Dashboard"])
def load_sample_data(
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    log = seed_sample_employees(db)
    return SyncResponse(
        status=log.status,
        rows_synced=log.rows_synced,
        message=log.message,
        synced_at=log.synced_at,
    )


@app.get("/api/dashboard/keys", response_model=list[ApiKeyOut], tags=["Dashboard"])
def list_api_keys(
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    try:
        keys = db.scalars(select(ApiKey).order_by(desc(ApiKey.created_at))).all()
        return [ApiKeyOut.model_validate(k) for k in keys]
    except Exception as exc:
        logger.warning("List API keys unavailable: %s", exc)
        return []


@app.post(
    "/api/dashboard/keys",
    response_model=ApiKeyCreateResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Dashboard"],
)
def create_api_key(
    payload: ApiKeyCreate,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    try:
        Base.metadata.create_all(bind=engine, checkfirst=True)
        raw_key, key_prefix, key_hash = generate_api_key()
        api_key = ApiKey(
            name=payload.name.strip(),
            key_prefix=key_prefix,
            key_hash=key_hash,
            is_active=True,
        )
        db.add(api_key)
        db.commit()
        db.refresh(api_key)
        return ApiKeyCreateResponse(
            api_key=raw_key,
            key_info=ApiKeyOut.model_validate(api_key),
        )
    except Exception as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Database PostgreSQL belum terhubung atau error: {exc}",
        )


@app.patch("/api/dashboard/keys/{key_id}/toggle", response_model=ApiKeyOut, tags=["Dashboard"])
def toggle_api_key(
    key_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    api_key = db.get(ApiKey, key_id)
    if not api_key:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="API key tidak ditemukan.")
    api_key.is_active = not api_key.is_active
    db.commit()
    db.refresh(api_key)
    return ApiKeyOut.model_validate(api_key)


@app.delete("/api/dashboard/keys/{key_id}", status_code=status.HTTP_204_NO_CONTENT, tags=["Dashboard"])
def delete_api_key(
    key_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    api_key = db.get(ApiKey, key_id)
    if not api_key:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="API key tidak ditemukan.")
    db.delete(api_key)
    db.commit()


# ==============================================================================
# Superadmin User Management Endpoints
# ==============================================================================
@app.get("/api/dashboard/users", response_model=list[UserOut], tags=["User Management"])
def list_users(
    db: Session = Depends(get_db),
    _: User = Depends(require_superadmin),
):
    users = db.scalars(select(User).order_by(desc(User.created_at))).all()
    return [UserOut.model_validate(u) for u in users]


@app.post(
    "/api/dashboard/users",
    response_model=UserOut,
    status_code=status.HTTP_201_CREATED,
    tags=["User Management"],
)
def create_user(
    payload: UserCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_superadmin),
):
    username = payload.username.strip().lower()
    existing = db.scalar(select(User).where(User.username == username))
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Username '{username}' sudah terdaftar.",
        )

    user = User(
        username=username,
        password_hash=hash_password(payload.password),
        role=payload.role,
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return UserOut.model_validate(user)


@app.patch("/api/dashboard/users/{user_id}/toggle", response_model=UserOut, tags=["User Management"])
def toggle_user(
    user_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_superadmin),
):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User tidak ditemukan.")
    if user.id == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Tidak dapat menonaktifkan akun Anda sendiri.",
        )
    user.is_active = not user.is_active
    db.commit()
    db.refresh(user)
    return UserOut.model_validate(user)


@app.delete("/api/dashboard/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT, tags=["User Management"])
def delete_user(
    user_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_superadmin),
):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User tidak ditemukan.")
    if user.id == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Tidak dapat menghapus akun Anda sendiri.",
        )
    db.delete(user)
    db.commit()
