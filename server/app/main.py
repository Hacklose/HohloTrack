"""Stage 01: local HTTP API with independent liveness and readiness."""

import asyncio
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app.database import DatabaseUnavailable, check_database
from app.v1 import sessions, storage
from app.v1.channel import router as v1_channel_router
from app.v1.diagnostics import router as v1_diagnostics_router
from app.v1.files import router as v1_files_router
from app.v1.routes import router as v1_router
from app.v1.session_routes import router as v1_session_router
from app.v1.signaling import router as v1_signaling_router
from app.v1.telemetry_routes import router as v1_telemetry_router


class HealthOk(BaseModel):
    status: Literal["ok"] = "ok"


class HealthUnavailable(BaseModel):
    status: Literal["unavailable"] = "unavailable"


async def _sweep_loop() -> None:
    """Periodically end support sessions whose activity anchor is past the TTL."""
    while True:
        try:
            await asyncio.to_thread(storage.expire_stale_sessions, sessions.SESSION_TTL_SECONDS)
            await asyncio.to_thread(storage.expire_stale_pending_sessions, sessions.PENDING_SESSION_TTL_SECONDS)
        except DatabaseUnavailable:
            pass
        except Exception:
            pass
        await asyncio.sleep(sessions.SWEEP_INTERVAL_SECONDS)


@asynccontextmanager
async def lifespan(app: FastAPI):
    task = asyncio.create_task(_sweep_loop())
    yield
    task.cancel()
    try:
        await task
    except asyncio.CancelledError:
        pass


app = FastAPI(title="Android Device Companion API", version="0.1.0", lifespan=lifespan)
app.include_router(v1_router)
app.include_router(v1_telemetry_router)
app.include_router(v1_channel_router)
app.include_router(v1_session_router)
app.include_router(v1_signaling_router)
app.include_router(v1_diagnostics_router)
app.include_router(v1_files_router)


@app.exception_handler(DatabaseUnavailable)
async def database_unavailable_handler(request: Request, exc: DatabaseUnavailable) -> JSONResponse:
    return JSONResponse(status_code=503, content={"detail": "Database unavailable"})


@app.get("/health/live", response_model=HealthOk, tags=["health"])
def live() -> HealthOk:
    """Check only whether the API can answer an HTTP request."""
    return HealthOk()


@app.get(
    "/health/ready",
    response_model=HealthOk,
    responses={503: {"model": HealthUnavailable, "description": "Database unavailable"}},
    tags=["health"],
)
def ready() -> HealthOk | JSONResponse:
    """Check whether the API can execute a short query in PostgreSQL."""
    try:
        check_database()
    except DatabaseUnavailable:
        # Return a raw JSON response to bypass the success-only response model.
        return JSONResponse(status_code=503, content={"status": "unavailable"})
    return HealthOk()
