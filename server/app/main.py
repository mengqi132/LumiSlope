import hashlib
import math
import secrets
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import case, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .db import Base, PersonalRecord, Player, Run, engine, get_db
from .schemas import FinishRunRequest, GuestRequest, NicknameRequest, OfflineRunRequest, StartRunRequest

SCENES = ['dawn-range', 'mist-pines', 'glass-glacier', 'lantern-village', 'scarlet-pass', 'neon-summit']
SCENE_NAMES = ['晨曦雪岭', '雾松秘径', '琉璃冰谷', '灯雪村', '绯霞山口', '霓光雪都']
MODES = ['endless', 'challenge']
PHYSICS_VERSION = '2026-12-04.v1'


def utcnow():
    return datetime.now(timezone.utc)


def as_utc(value: datetime):
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def iso(value: datetime | None):
    if value is None:
        return None
    return as_utc(value).isoformat().replace('+00:00', 'Z')


@asynccontextmanager
async def lifespan(_app):
    Base.metadata.create_all(engine)
    yield


app = FastAPI(
    title='LumiSlope API', version='1.0.0', lifespan=lifespan,
    # This service uses ordinary Uvicorn logs; avoid optional OTEL provider conflicts on hosts.
    telemetry={'tracing': False, 'metrics': False, 'logs': False, 'operation_spans': False, 'auto_configure': False},
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=['https://mengqi132.github.io', 'http://localhost:7100', 'http://127.0.0.1:7100'],
    allow_methods=['GET', 'POST', 'PUT', 'OPTIONS'],
    allow_headers=['Content-Type', 'Authorization'],
    allow_credentials=False,
)

rate_buckets: dict[str, list[float]] = {}


@app.middleware('http')
async def guard_requests(request: Request, call_next):
    length = request.headers.get('content-length')
    if length and int(length) > 65536:
        return JSONResponse(status_code=413, content={'error': {'code': 'body_too_large', 'message': '请求体不能超过 64 KiB'}})
    if request.method != 'OPTIONS':
        key = f'{request.client.host if request.client else "unknown"}:{request.url.path}'
        now = time.monotonic()
        bucket = [stamp for stamp in rate_buckets.get(key, []) if now - stamp < 60]
        allowed = 20 if request.url.path == '/api/v1/guests' else 180
        if len(bucket) >= allowed:
            return JSONResponse(status_code=429, content={'error': {'code': 'rate_limited', 'message': '请求过于频繁，请稍后重试'}})
        bucket.append(now)
        rate_buckets[key] = bucket
    return await call_next(request)


@app.exception_handler(HTTPException)
async def http_error(_request, error: HTTPException):
    detail = error.detail if isinstance(error.detail, dict) else {'code': 'request_failed', 'message': str(error.detail)}
    return JSONResponse(status_code=error.status_code, content={'error': detail})


@app.exception_handler(RequestValidationError)
async def validation_error(_request, error: RequestValidationError):
    first = error.errors()[0] if error.errors() else {}
    location = '.'.join(str(part) for part in first.get('loc', [])[1:])
    message = first.get('msg', '请求格式错误')
    return JSONResponse(status_code=422, content={'error': {'code': 'validation_error', 'message': f'{location}: {message}' if location else message}})


def fail(status: int, code: str, message: str):
    raise HTTPException(status_code=status, detail={'code': code, 'message': message})


def token_hash(token: str):
    return hashlib.sha256(token.encode('utf-8')).hexdigest()


def current_player(authorization: str | None = Header(default=None), db: Session = Depends(get_db)):
    if not authorization or not authorization.startswith('Bearer '):
        fail(401, 'unauthorized', '需要有效的 Bearer 游客令牌')
    player = db.scalar(select(Player).where(Player.token_hash == token_hash(authorization[7:].strip())))
    if not player:
        fail(401, 'unauthorized', '游客令牌无效或已失效')
    return player


def player_out(player: Player):
    return {'id': player.id, 'nickname': player.nickname, 'createdAt': iso(player.created_at), 'updatedAt': iso(player.updated_at)}


def record_out(record: PersonalRecord):
    return {
        'sceneId': record.scene_id, 'mode': record.mode,
        'bestDistance': math.floor(record.best_distance), 'bestScore': record.best_score,
        'bestTimeMs': record.best_time_ms, 'bestRunId': record.best_run_id,
        'verification': record.verification, 'updatedAt': iso(record.updated_at),
    }


def empty_record(player_id: str, scene_id: str, mode: str):
    return PersonalRecord(
        player_id=player_id, scene_id=scene_id, mode=mode,
        best_distance=0, best_score=0, best_time_ms=None,
        best_run_id=None, verification=None, updated_at=None,
    )


def profile_out(db: Session, player: Player):
    existing = {(row.scene_id, row.mode): row for row in db.scalars(select(PersonalRecord).where(PersonalRecord.player_id == player.id))}
    records = [record_out(existing.get((scene, mode)) or empty_record(player.id, scene, mode)) for scene in SCENES for mode in MODES]
    stats = db.execute(
        select(
            func.count(Run.id),
            func.coalesce(func.sum(Run.distance), 0),
            func.coalesce(func.sum(case((Run.result == 'victory', 1), else_=0)), 0),
        ).where(Run.player_id == player.id, Run.status == 'finished')
    ).one()
    return {
        'player': player_out(player),
        'stats': {'totalRuns': stats[0], 'totalDistance': round(stats[1], 1), 'victories': stats[2]},
        'records': records,
    }


def make_challenge(period: Literal['daily', 'weekly'], start: datetime):
    start = as_utc(start)
    if period == 'daily':
        start = start.replace(hour=0, minute=0, second=0, microsecond=0)
        challenge_id = f'daily-{start:%Y-%m-%d}'
        end = start + timedelta(days=1)
    else:
        start = (start - timedelta(days=start.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
        challenge_id = f'weekly-{start:%G-W%V}'
        end = start + timedelta(days=7)
    digest = hashlib.sha256(f'LumiSlope:{challenge_id}'.encode()).digest()
    scene_id = SCENES[digest[6] % len(SCENES)]
    return {
        'id': challenge_id, 'period': period,
        'title': f'{"今日" if period == "daily" else "本周"}同图 · {SCENE_NAMES[SCENES.index(scene_id)]}',
        'sceneId': scene_id, 'mode': 'challenge',
        'seed': int.from_bytes(digest[:4], 'big'), 'startZ': -(digest[4] % 181),
        'startLane': round(((digest[5] / 255) - 0.5) * 0.44, 4),
        'targetDistance': 1200, 'baseTimeSec': 75, 'physicsVersion': PHYSICS_VERSION,
        'startsAt': iso(start), 'endsAt': iso(end),
    }


def current_challenges(now: datetime | None = None):
    now = now or utcnow()
    return [make_challenge('daily', now), make_challenge('weekly', now)]


def challenge_by_id(challenge_id: str):
    try:
        if challenge_id.startswith('daily-'):
            start = datetime.strptime(challenge_id[6:], '%Y-%m-%d').replace(tzinfo=timezone.utc)
            return make_challenge('daily', start)
        if challenge_id.startswith('weekly-'):
            start = datetime.strptime(f'{challenge_id[7:]}-1', '%G-W%V-%u').replace(tzinfo=timezone.utc)
            return make_challenge('weekly', start)
    except ValueError:
        pass
    return None


def validate_challenge(payload, challenge_id: str | None, require_current: bool):
    if not challenge_id:
        return None
    challenge = challenge_by_id(challenge_id)
    if not challenge:
        fail(404, 'challenge_not_found', '挑战不存在')
    if require_current:
        now = utcnow()
        if not datetime.fromisoformat(challenge['startsAt'].replace('Z', '+00:00')) <= now < datetime.fromisoformat(challenge['endsAt'].replace('Z', '+00:00')):
            fail(409, 'challenge_expired', '该挑战已不在进行时间内')
    fields = {'sceneId': payload.sceneId, 'mode': payload.mode, 'seed': payload.seed, 'startZ': payload.startZ, 'startLane': payload.startLane, 'physicsVersion': payload.physicsVersion}
    expected = {key: challenge[key] for key in fields}
    if fields != expected:
        fail(409, 'challenge_mismatch', '开局配置与服务端挑战不一致')
    return challenge


def validate_result(mode: str, result, started_at: datetime | None = None):
    seconds = result.durationMs / 1000
    if result.distance / seconds > 42:
        fail(422, 'impossible_speed', '距离与有效滑行时间不匹配')
    minimum_score = max(0, math.floor(result.distance) * 10)
    if result.score < minimum_score:
        fail(422, 'invalid_score', '分数低于距离基础分')
    if mode == 'challenge' and result.result == 'victory' and result.distance < 1200:
        fail(422, 'invalid_victory', '挑战胜利必须实际达到 1200 米')
    if mode == 'endless' and result.result == 'victory':
        fail(422, 'invalid_result', '无尽模式没有终点胜利状态')
    if started_at and as_utc(result.finishedAt) < as_utc(started_at):
        fail(422, 'invalid_time', '结束时间不能早于开始时间')


def start_out(run: Run):
    return {'runId': run.id, 'clientRunId': run.client_run_id, 'startedAt': iso(run.started_at), 'verification': run.verification, 'challengeId': run.challenge_id}


def update_record(db: Session, run: Run):
    record = db.get(PersonalRecord, (run.player_id, run.scene_id, run.mode))
    if not record:
        record = empty_record(run.player_id, run.scene_id, run.mode)
        db.add(record)
        db.flush()
    improved = False
    if run.distance > record.best_distance:
        record.best_distance = run.distance
        record.best_run_id = run.id
        record.verification = run.verification
        improved = True
    if run.score > record.best_score:
        record.best_score = run.score
        improved = True
    if run.mode == 'challenge' and run.result == 'victory' and (record.best_time_ms is None or run.duration_ms < record.best_time_ms):
        record.best_time_ms = run.duration_ms
        improved = True
    if improved:
        record.updated_at = utcnow()
    db.flush()
    return record, improved


def leaderboard_data(db: Session, player: Player, scene_id: str, mode: str, period: str, challenge_id: str | None, limit: int):
    filters = [Run.scene_id == scene_id, Run.mode == mode, Run.status == 'finished', Run.verification == 'basic']
    if mode == 'challenge':
        filters.append(Run.result == 'victory')
    if challenge_id:
        filters.append(Run.challenge_id == challenge_id)
    elif period != 'all':
        now = utcnow()
        start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        if period == 'weekly':
            start -= timedelta(days=start.weekday())
        filters.append(Run.finished_at >= start)
    runs = list(db.scalars(select(Run).where(*filters)))
    if mode == 'challenge':
        runs.sort(key=lambda run: (run.duration_ms, -run.score, -run.distance, run.finished_at))
    else:
        runs.sort(key=lambda run: (-run.distance, -run.score, run.duration_ms, run.finished_at))
    best_by_player = {}
    for run in runs:
        best_by_player.setdefault(run.player_id, run)
    ranked = list(best_by_player.values())
    players = {row.id: row for row in db.scalars(select(Player).where(Player.id.in_(best_by_player)))} if best_by_player else {}

    def entry(run: Run, rank: int):
        return {
            'rank': rank, 'playerId': run.player_id, 'nickname': players[run.player_id].nickname,
            'distance': math.floor(run.distance), 'score': run.score, 'durationMs': run.duration_ms,
            'gates': run.gates, 'finishedAt': iso(run.finished_at),
        }

    entries = [entry(run, index + 1) for index, run in enumerate(ranked[:limit])]
    own = best_by_player.get(player.id)
    me = entry(own, ranked.index(own) + 1) if own else None
    return {'sceneId': scene_id, 'mode': mode, 'period': period, 'challengeId': challenge_id, 'entries': entries, 'me': me}


def finish_response(db: Session, run: Run, record: PersonalRecord, personal_best: bool):
    ranked = run.verification == 'basic' and (run.mode != 'challenge' or run.result == 'victory')
    rank = None
    if ranked:
        board = leaderboard_data(db, current_player_from_id(db, run.player_id), run.scene_id, run.mode, 'all', run.challenge_id, 100)
        rank = board['me']['rank'] if board['me'] else None
    return {
        'runId': run.id, 'accepted': True, 'verification': run.verification,
        'ranked': ranked, 'rank': rank, 'personalBest': personal_best, 'record': record_out(record),
    }


def current_player_from_id(db: Session, player_id: str):
    return db.get(Player, player_id)


@app.get('/')
def root():
    return {'service': 'LumiSlope API', 'version': '1.0.0', 'docs': '/docs'}


@app.get('/api/health')
def health(db: Session = Depends(get_db)):
    db.execute(select(1))
    return {'status': 'ok', 'version': '1.0.0'}


@app.post('/api/v1/guests', status_code=201)
def create_guest(payload: GuestRequest, db: Session = Depends(get_db)):
    now = utcnow()
    nickname = payload.nickname
    if not nickname:
        for _attempt in range(10):
            candidate = f'雪友-{secrets.token_hex(2).upper()}'
            if not db.scalar(select(Player).where(Player.nickname == candidate)):
                nickname = candidate
                break
    token = secrets.token_urlsafe(32)
    player = Player(id=str(uuid.uuid4()), nickname=nickname, token_hash=token_hash(token), created_at=now, updated_at=now)
    db.add(player)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        fail(409, 'nickname_taken', '昵称已被使用')
    return {'player': player_out(player), 'token': token, 'tokenType': 'Bearer'}


@app.get('/api/v1/players/me')
def get_me(player: Player = Depends(current_player), db: Session = Depends(get_db)):
    return profile_out(db, player)


@app.put('/api/v1/players/me')
def update_me(payload: NicknameRequest, player: Player = Depends(current_player), db: Session = Depends(get_db)):
    player.nickname = payload.nickname
    player.updated_at = utcnow()
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        fail(409, 'nickname_taken', '昵称已被使用')
    return player_out(player)


@app.post('/api/v1/runs/start', status_code=201)
def start_run(payload: StartRunRequest, player: Player = Depends(current_player), db: Session = Depends(get_db)):
    data = payload.model_dump(mode='json')
    existing = db.scalar(select(Run).where(Run.player_id == player.id, Run.client_run_id == str(payload.clientRunId)))
    if existing:
        if existing.start_payload != data:
            fail(409, 'client_run_conflict', '同一 clientRunId 不能用于不同开局')
        return start_out(existing)
    validate_challenge(payload, payload.challengeId, True)
    run = Run(
        id=str(uuid.uuid4()), player_id=player.id, client_run_id=str(payload.clientRunId),
        scene_id=payload.sceneId, mode=payload.mode, challenge_id=payload.challengeId,
        physics_version=payload.physicsVersion, seed=payload.seed, start_z=payload.startZ,
        start_lane=payload.startLane, started_at=utcnow(), verification='basic', status='started',
        start_payload=data,
    )
    db.add(run)
    db.commit()
    return start_out(run)


@app.post('/api/v1/runs/{run_id}/finish')
def finish_run(run_id: str, payload: FinishRunRequest, player: Player = Depends(current_player), db: Session = Depends(get_db)):
    run = db.scalar(select(Run).where(Run.id == run_id, Run.player_id == player.id))
    if not run or run.verification != 'basic':
        fail(404, 'run_not_found', '在线开局不存在')
    data = payload.model_dump(mode='json')
    if run.status == 'finished':
        if run.finish_payload != data or not run.response_payload:
            fail(409, 'finish_conflict', '同一局不能提交不同结算内容')
        return run.response_payload
    if run.client_run_id != str(payload.clientRunId):
        fail(409, 'client_run_conflict', '结算与开局的 clientRunId 不一致')
    if run.challenge_id:
        challenge = challenge_by_id(run.challenge_id)
        if not challenge or utcnow() >= datetime.fromisoformat(challenge['endsAt'].replace('Z', '+00:00')):
            fail(409, 'challenge_expired', '挑战已结束，成绩不能计入该挑战榜')
    validate_result(run.mode, payload)
    run.finished_at = utcnow()
    run.duration_ms = payload.durationMs
    run.distance = payload.distance
    run.score = payload.score
    run.gates = payload.gates
    run.result = payload.result
    run.status = 'finished'
    run.finish_payload = data
    record, personal_best = update_record(db, run)
    response = finish_response(db, run, record, personal_best)
    run.response_payload = response
    db.commit()
    return response


@app.post('/api/v1/runs/offline')
def offline_run(payload: OfflineRunRequest, player: Player = Depends(current_player), db: Session = Depends(get_db)):
    data = payload.model_dump(mode='json')
    existing = db.scalar(select(Run).where(Run.player_id == player.id, Run.client_run_id == str(payload.clientRunId)))
    if existing:
        if existing.start_payload != data or not existing.response_payload:
            fail(409, 'client_run_conflict', '同一 clientRunId 不能用于不同离线成绩')
        return existing.response_payload
    validate_challenge(payload, payload.challengeId, False)
    validate_result(payload.mode, payload, payload.startedAt)
    run = Run(
        id=str(uuid.uuid4()), player_id=player.id, client_run_id=str(payload.clientRunId),
        scene_id=payload.sceneId, mode=payload.mode, challenge_id=payload.challengeId,
        physics_version=payload.physicsVersion, seed=payload.seed, start_z=payload.startZ,
        start_lane=payload.startLane, started_at=as_utc(payload.startedAt), finished_at=as_utc(payload.finishedAt),
        duration_ms=payload.durationMs, distance=payload.distance, score=payload.score, gates=payload.gates,
        result=payload.result, verification='offline', status='finished', start_payload=data,
        finish_payload=data,
    )
    db.add(run)
    db.flush()
    record, personal_best = update_record(db, run)
    response = finish_response(db, run, record, personal_best)
    response['ranked'] = False
    response['rank'] = None
    run.response_payload = response
    db.commit()
    return response


@app.get('/api/v1/leaderboards')
def leaderboard(
    sceneId: str, mode: Literal['endless', 'challenge'], period: Literal['all', 'daily', 'weekly'] = 'all',
    challengeId: str | None = None, limit: int = Query(default=20, ge=1, le=100),
    player: Player = Depends(current_player), db: Session = Depends(get_db),
):
    if sceneId not in SCENES:
        fail(422, 'invalid_scene', '未知场景')
    return leaderboard_data(db, player, sceneId, mode, period, challengeId, limit)


@app.get('/api/v1/challenges/current')
def challenges(_player: Player = Depends(current_player)):
    return {'serverTime': iso(utcnow()), 'challenges': current_challenges()}
