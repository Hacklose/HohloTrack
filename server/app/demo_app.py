"""Separate ASGI entrypoint used only by the explicit Compose demo profile."""
from fastapi import FastAPI
from app.main import live, ready, HealthOk, HealthUnavailable
from app.demo.routes import router

app = FastAPI(title='Android Device Companion — Synthetic Demo', version='0.1.0')
app.add_api_route('/health/live', live, methods=['GET'], response_model=HealthOk)
app.add_api_route('/health/ready', ready, methods=['GET'], response_model=HealthOk,
                  responses={503: {'model': HealthUnavailable}})
app.include_router(router)
