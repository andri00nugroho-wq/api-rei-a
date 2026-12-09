from datetime import datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field


class EmployeeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    nip: str
    nama: str
    cabang: str
    perusahaan: str
    sub_divisi: str
    posisi_jabatan: str
    kategori_jabatan: str
    updated_at: datetime


class EmployeeListResponse(BaseModel):
    total: int
    limit: int
    offset: int
    data: list[EmployeeOut]


class ApiKeyCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)


class ApiKeyOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    key_prefix: str
    is_active: bool
    request_count: int
    last_used_at: datetime | None
    created_at: datetime


class ApiKeyCreateResponse(BaseModel):
    api_key: str
    key_info: ApiKeyOut


class SyncResponse(BaseModel):
    status: str
    rows_synced: int
    message: str
    synced_at: datetime


class DashboardStats(BaseModel):
    total_employees: int
    total_companies: int
    active_api_keys: int
    total_api_requests: int
    last_sync: SyncResponse | None


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=2, max_length=64)
    password: str = Field(..., min_length=1, max_length=128)


class UserCreate(BaseModel):
    username: str = Field(..., min_length=3, max_length=64, pattern=r"^[a-zA-Z0-9._-]+$")
    password: str = Field(..., min_length=6, max_length=128)
    role: Literal["user", "superadmin"] = "user"


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    role: str
    is_active: bool
    last_login_at: datetime | None
    created_at: datetime


class AuthResponse(BaseModel):
    user: UserOut
