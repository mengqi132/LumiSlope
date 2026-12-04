import os
import uuid
from datetime import datetime, timezone
from pathlib import Path

TEST_DB = Path(__file__).resolve().parents[1] / '.test-data' / 'acceptance.db'
TEST_DB.parent.mkdir(parents=True, exist_ok=True)
if TEST_DB.exists():
    TEST_DB.unlink()
os.environ['DATABASE_URL'] = f'sqlite:///{TEST_DB.as_posix()}'

from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)
state = {}


def now():
    return datetime.now(timezone.utc).isoformat()


def auth(number=1):
    return {'Authorization': f'Bearer {state[f"token{number}"]}'}


def config(number=1, **overrides):
    value = {
        'clientRunId': str(uuid.uuid4()), 'sceneId': 'dawn-range', 'mode': 'endless',
        'seed': 123456789, 'startZ': -42, 'startLane': 0.12,
        'physicsVersion': '2026-12-04.v1', 'challengeId': None, 'startedAt': now(),
    }
    value.update(overrides)
    return value


def finish(**overrides):
    value = {
        'finishedAt': now(), 'durationMs': 58120, 'distance': 842.6,
        'score': 10450, 'gates': 3, 'result': 'gameover',
    }
    value.update(overrides)
    return value


def test_complete_acceptance_flow():
    with client:
        response = client.get('/api/health')
        assert response.status_code == 200 and response.json()['status'] == 'ok'
        assert client.get('/api/v1/players/me').status_code == 401

        for number, nickname in [(1, '测试追雪者'), (2, '测试逐光者')]:
            response = client.post('/api/v1/guests', json={'nickname': nickname})
            assert response.status_code == 201, response.text
            body = response.json()
            state[f'token{number}'] = body['token']
            state[f'player{number}'] = body['player']
            assert len(body['token']) >= 32

        me = client.get('/api/v1/players/me', headers=auth())
        assert me.status_code == 200
        assert len(me.json()['records']) == 12
        assert me.json()['stats'] == {'totalRuns': 0, 'totalDistance': 0, 'victories': 0}
        assert client.get('/api/v1/players/me', headers={'Authorization': 'Bearer invalid'}).status_code == 401

        assert client.put('/api/v1/players/me', headers=auth(), json={'nickname': '追雪者一号'}).status_code == 200
        assert client.put('/api/v1/players/me', headers=auth(2), json={'nickname': '追雪者一号'}).status_code == 409
        assert client.put('/api/v1/players/me', headers=auth(), json={'nickname': 'x'}).status_code == 422

        challenges = client.get('/api/v1/challenges/current', headers=auth())
        assert challenges.status_code == 200
        assert challenges.json()['challenges'] == client.get('/api/v1/challenges/current', headers=auth()).json()['challenges']
        assert {item['period'] for item in challenges.json()['challenges']} == {'daily', 'weekly'}
        daily = challenges.json()['challenges'][0]
        state['daily'] = daily

        start = config()
        first = client.post('/api/v1/runs/start', headers=auth(), json=start)
        assert first.status_code == 201, first.text
        run_id = first.json()['runId']
        state['run1'] = run_id
        assert client.post('/api/v1/runs/start', headers=auth(), json=start).json()['runId'] == run_id
        assert client.post('/api/v1/runs/start', headers=auth(), json={**start, 'seed': 987654321}).status_code == 409

        result = {'clientRunId': start['clientRunId'], **finish()}
        finished = client.post(f'/api/v1/runs/{run_id}/finish', headers=auth(), json=result)
        assert finished.status_code == 200, finished.text
        assert finished.json()['ranked'] is True and finished.json()['rank'] == 1
        assert client.post(f'/api/v1/runs/{run_id}/finish', headers=auth(), json=result).json() == finished.json()
        assert client.post(f'/api/v1/runs/{run_id}/finish', headers=auth(), json={**result, 'score': 99999}).status_code == 409
        assert client.post(f'/api/v1/runs/{run_id}/finish', headers=auth(2), json=result).status_code == 404

        lower_start = config()
        lower_id = client.post('/api/v1/runs/start', headers=auth(), json=lower_start).json()['runId']
        lower_result = {'clientRunId': lower_start['clientRunId'], **finish(distance=300, score=3000)}
        assert client.post(f'/api/v1/runs/{lower_id}/finish', headers=auth(), json=lower_result).status_code == 200
        board = client.get('/api/v1/leaderboards?sceneId=dawn-range&mode=endless&period=all', headers=auth())
        assert board.status_code == 200
        assert len(board.json()['entries']) == 1
        assert board.json()['entries'][0]['distance'] == 842
        assert board.json()['me']['rank'] == 1

        offline = {**config(2), **finish(distance=500, score=5000)}
        offline_response = client.post('/api/v1/runs/offline', headers=auth(2), json=offline)
        assert offline_response.status_code == 200, offline_response.text
        assert offline_response.json()['verification'] == 'offline'
        assert offline_response.json()['ranked'] is False
        assert client.post('/api/v1/runs/offline', headers=auth(2), json=offline).json() == offline_response.json()
        other_record = client.get('/api/v1/players/me', headers=auth(2)).json()['records'][0]
        assert other_record['bestDistance'] == 500 and other_record['verification'] == 'offline'
        assert client.get('/api/v1/leaderboards?sceneId=dawn-range&mode=endless&period=all', headers=auth(2)).json()['me'] is None

        bad_challenge = config(challengeId=daily['id'], sceneId=daily['sceneId'], mode='challenge')
        assert client.post('/api/v1/runs/start', headers=auth(), json=bad_challenge).status_code == 409
        good_challenge = config(
            challengeId=daily['id'], sceneId=daily['sceneId'], mode='challenge', seed=daily['seed'],
            startZ=daily['startZ'], startLane=daily['startLane'],
        )
        challenge_id = client.post('/api/v1/runs/start', headers=auth(), json=good_challenge).json()['runId']
        invalid_victory = {'clientRunId': good_challenge['clientRunId'], **finish(distance=600, score=6000, result='victory')}
        assert client.post(f'/api/v1/runs/{challenge_id}/finish', headers=auth(), json=invalid_victory).status_code == 422
        valid_victory = {'clientRunId': good_challenge['clientRunId'], **finish(durationMs=60000, distance=1200, score=12000, result='victory')}
        victory = client.post(f'/api/v1/runs/{challenge_id}/finish', headers=auth(), json=valid_victory)
        assert victory.status_code == 200 and victory.json()['ranked'] is True
        challenge_board = client.get(f"/api/v1/leaderboards?sceneId={daily['sceneId']}&mode=challenge&challengeId={daily['id']}", headers=auth())
        assert len(challenge_board.json()['entries']) == 1
        offline_challenge = {
            **config(2, challengeId=daily['id'], sceneId=daily['sceneId'], mode='challenge', seed=daily['seed'], startZ=daily['startZ'], startLane=daily['startLane']),
            **finish(durationMs=61000, distance=1200, score=12000, result='victory'),
        }
        saved_offline_challenge = client.post('/api/v1/runs/offline', headers=auth(2), json=offline_challenge)
        assert saved_offline_challenge.status_code == 200 and saved_offline_challenge.json()['ranked'] is False
        assert len(client.get(f"/api/v1/leaderboards?sceneId={daily['sceneId']}&mode=challenge&challengeId={daily['id']}", headers=auth(2)).json()['entries']) == 1

        impossible_start = config()
        impossible_id = client.post('/api/v1/runs/start', headers=auth(), json=impossible_start).json()['runId']
        impossible = {'clientRunId': impossible_start['clientRunId'], **finish(durationMs=1000, distance=5000, score=50000)}
        assert client.post(f'/api/v1/runs/{impossible_id}/finish', headers=auth(), json=impossible).status_code == 422

        assert client.get('/api/v1/leaderboards?sceneId=unknown&mode=endless', headers=auth()).status_code == 422
        assert client.get('/api/v1/leaderboards?sceneId=dawn-range&mode=endless&limit=101', headers=auth()).status_code == 422
        assert client.get('/api/v1/leaderboards?sceneId=neon-summit&mode=endless', headers=auth()).json()['entries'] == []
        assert client.post(f'/api/v1/runs/{uuid.uuid4()}/finish', headers=auth(), json=result).status_code == 404
        invalid_json = client.post('/api/v1/runs/start', headers={**auth(), 'Content-Type': 'application/json'}, content='{bad')
        assert invalid_json.status_code == 422 and invalid_json.json()['error']['code'] == 'validation_error'

        origin = {'Origin': 'https://mengqi132.github.io'}
        preflight = client.options('/api/v1/runs/start', headers={**origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type'})
        assert preflight.status_code == 200
        assert preflight.headers['access-control-allow-origin'] == origin['Origin']
        actual = client.get('/api/v1/players/me', headers={**auth(), **origin})
        assert actual.status_code == 200 and actual.headers['access-control-allow-origin'] == origin['Origin']
        actual_put = client.put('/api/v1/players/me', headers={**auth(), **origin}, json={'nickname': '追雪者一号'})
        assert actual_put.status_code == 200 and actual_put.headers['access-control-allow-origin'] == origin['Origin']
        actual_post = client.post('/api/v1/runs/start', headers={**auth(), **origin}, json=config(seed=4294967295))
        assert actual_post.status_code == 201 and actual_post.headers['access-control-allow-origin'] == origin['Origin']
        denied = client.get('/api/v1/players/me', headers={**auth(), 'Origin': 'https://example.com'})
        assert 'access-control-allow-origin' not in denied.headers


def test_persistence_across_application_restart():
    with TestClient(app) as restarted:
        response = restarted.get('/api/v1/players/me', headers=auth())
        assert response.status_code == 200
        assert response.json()['stats']['totalRuns'] == 3
        assert response.json()['records'][0]['bestDistance'] == 842
        assert restarted.get('/api/v1/players/me', headers=auth(2)).json()['stats']['totalRuns'] == 2
