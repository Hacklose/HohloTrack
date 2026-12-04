"""Stage 01: local HTTP API with independent liveness and readiness."""

from typing import Literal

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app.database import DatabaseUnavailable, check_database
from app.v1.diagnostics import router as v1_diagnostics_router
from app.v1.routes import router as v1_router
from app.v1.session_routes import router as v1_session_router
from app.v1.signaling import router as v1_signaling_router
from app.v1.telemetry_routes import router as v1_telemetry_router


class HealthOk(BaseModel):
    status: Literal["ok"] = "ok"


class HealthUnavailable(BaseModel):
    status: Literal["unavailable"] = "unavailable"


app = FastAPI(title="Android Device Companion API", version="0.1.0")
app.include_router(v1_router)
app.include_router(v1_telemetry_router)
app.include_router(v1_session_router)
app.include_router(v1_signaling_router)
app.include_router(v1_diagnostics_router)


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
