from datetime import datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, ConfigDict, field_validator
from app.database import DatabaseUnavailable
from app.demo.storage import latest_snapshot, save_snapshot


class SyntheticInput(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    battery_percent: Literal[68]
    network: Literal['wifi']

    @field_validator('battery_percent', mode='before')
    @classmethod
    def integer_only(cls, value):
        if type(value) is not int:
            raise ValueError('Expected integer 68')
        return value


class Snapshot(BaseModel):
    id: UUID
    collected_at: datetime
    battery_percent: Literal[68]
    network: Literal['wifi']


router = APIRouter(prefix='/demo', tags=['synthetic-demo'])


@router.post('/snapshot', status_code=201, response_model=Snapshot)
def create_snapshot(payload: SyntheticInput, response: Response):
    response.headers['Cache-Control'] = 'no-store'
    try:
        return save_snapshot()
    except DatabaseUnavailable:
        raise HTTPException(503, 'Demo database unavailable') from None


@router.get('/snapshot', response_model=Snapshot)
def read_snapshot(response: Response):
    response.headers['Cache-Control'] = 'no-store'
    try:
        row = latest_snapshot()
    except DatabaseUnavailable:
        raise HTTPException(503, 'Demo database unavailable') from None
    if row is None:
        raise HTTPException(404, 'No synthetic snapshot', headers={'Cache-Control': 'no-store'})
    return row
