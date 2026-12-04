from datetime import datetime
from typing import Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, field_validator

SceneId = Literal['dawn-range', 'mist-pines', 'glass-glacier', 'lantern-village', 'scarlet-pass', 'neon-summit']
Mode = Literal['endless', 'challenge']
PhysicsVersion = Literal['2026-12-04.v1']


class ContractModel(BaseModel):
    model_config = ConfigDict(extra='forbid', allow_inf_nan=False)


class GuestRequest(ContractModel):
    nickname: str | None = None

    @field_validator('nickname')
    @classmethod
    def valid_nickname(cls, value):
        if value is None:
            return None
        value = value.strip()
        if len(value) < 2 or len(value) > 16 or any(ord(char) < 32 for char in value):
            raise ValueError('昵称需为 2～16 个可见字符')
        return value


class NicknameRequest(ContractModel):
    nickname: str

    @field_validator('nickname')
    @classmethod
    def valid_nickname(cls, value):
        value = value.strip()
        if len(value) < 2 or len(value) > 16 or any(ord(char) < 32 for char in value):
            raise ValueError('昵称需为 2～16 个可见字符')
        return value


class StartRunRequest(ContractModel):
    clientRunId: UUID
    sceneId: SceneId
    mode: Mode
    seed: int = Field(ge=0, le=4294967295)
    startZ: int = Field(ge=-180, le=0)
    startLane: float = Field(ge=-0.22, le=0.22)
    physicsVersion: PhysicsVersion
    challengeId: str | None = None
    startedAt: datetime | None = None


class FinishRunRequest(ContractModel):
    clientRunId: UUID
    finishedAt: datetime
    durationMs: int = Field(gt=0, le=7200000)
    distance: float = Field(ge=0, le=100000)
    score: int = Field(ge=0, le=100000000)
    gates: int = Field(ge=0, le=100000)
    result: Literal['gameover', 'victory']


class OfflineRunRequest(ContractModel):
    clientRunId: UUID
    sceneId: SceneId
    mode: Mode
    challengeId: str | None = None
    seed: int = Field(ge=0, le=4294967295)
    startZ: int = Field(ge=-180, le=0)
    startLane: float = Field(ge=-0.22, le=0.22)
    physicsVersion: PhysicsVersion
    startedAt: datetime
    finishedAt: datetime
    durationMs: int = Field(gt=0, le=7200000)
    distance: float = Field(ge=0, le=100000)
    score: int = Field(ge=0, le=100000000)
    gates: int = Field(ge=0, le=100000)
    result: Literal['gameover', 'victory']
