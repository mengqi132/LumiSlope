# LumiSlope 第一阶段后端需求与 API 契约

## 目标

为现有浏览器 3D 滑雪游戏《雪境流光 · LumiSlope》构建独立、可部署的 FastAPI 后端。不要重建或修改前端 UI。第一阶段只包含：游客身份、云端个人纪录、全球排行榜、每日／每周同图挑战、在线成绩基础校验、离线成绩作为非校验个人纪录同步。幽灵回放与 WebSocket 房间属于后续阶段，本阶段不要实现。

后端必须提供真实业务行为和真实持久化存储，不得使用 mock、浏览器 localStorage 或仅内存数据替代。若部署环境不支持 FastAPI、持久化或某项 API 行为，明确指出，不要伪装成功。

## 前端与部署约束

- 前端是独立静态站，生产来源：`https://mengqi132.github.io`。
- 本地开发来源：`http://localhost:7100`、`http://127.0.0.1:7100`。
- 精确配置 CORS，允许 `Content-Type`、`Authorization`，支持 OPTIONS 和实际使用的 GET、POST、PUT。
- 不使用 Cookie。游客令牌通过 `Authorization: Bearer <token>` 发送。
- 数据库管理密钥只能位于服务端环境变量；前端永远不需要 privileged secret。
- 所有时间使用 ISO 8601 UTC。每日和每周挑战边界使用 UTC，周一为每周起点。
- 不需要账号密码、邮箱、OAuth、支付或第三方服务。
- 公开可访问不等于公开可修改；除健康和创建游客外，业务接口必须鉴权。
- 提供输入校验、请求大小限制、基础限流或等效滥用防护。昵称不允许控制字符，去除首尾空白，长度 2～16 个字符。
- 错误统一为：`{"error":{"code":"string","message":"string"}}`，正确使用 400、401、404、409、422、429。

## 固定游戏枚举

场景 ID：

- `dawn-range`
- `mist-pines`
- `glass-glacier`
- `lantern-village`
- `scarlet-pass`
- `neon-summit`

模式：`endless`、`challenge`。

结果：`gameover`、`victory`。

物理版本：`2026-12-04.v1`。

普通挑战规则：目标 1200 米，基础 75 秒，蓝门可加 1.5 秒，最多累计至 90 秒。挑战排行榜只接受 `victory`，按 `durationMs` 升序、再按 `score` 降序。无尽排行榜按 `distance` 降序、`score` 降序、`durationMs` 升序。

分数基础规则：`score = floor(distance) * 10 + bonusScore`。奖励包含穿门、跳跃、低栏与近失误，因此不要错误要求分数等于距离分。只做合理范围、时间／距离、字段和挑战配置校验，并明确这不是完全防作弊。

## 数据实体

### Player

- `id`：UUID 或等效唯一 ID。
- `nickname`：唯一昵称；创建游客时可省略，由服务端生成易读的“雪友-xxxx”。
- `createdAt`、`updatedAt`。
- 令牌使用加密安全随机值，数据库只保存令牌哈希，不保存明文。

### Run

- `id` / `runId`、`playerId`、`clientRunId`。
- `sceneId`、`mode`、`challengeId`（可空）、`physicsVersion`。
- `seed`：无符号 32 位整数。
- `startZ`：-180～0 的整数。
- `startLane`：-0.22～0.22 的浮点数，表示赛道半宽比例。
- `startedAt`、`finishedAt`、`durationMs`。
- `distance`、`score`、`gates`、`result`。
- `verification`：`basic` 或 `offline`。
- 同一玩家 + `clientRunId` 必须幂等且唯一。
- 只有在线执行 start 并完成 finish、通过基础校验的 `basic` 成绩进入排行榜。
- `offline` 成绩可进入玩家个人云端纪录与统计，但必须从所有全球／挑战排行榜排除。

### PersonalRecord

每个玩家、场景、模式最多一条：

- 最佳距离、最佳分数、挑战最佳完成时间。
- 对应最佳 runId、updatedAt。
- 允许 basic 与 offline 成绩更新个人纪录，响应中需能区分来源。

### Challenge

由服务端根据 UTC 周期确定，不需要人工定时任务：

- `id`：例如 `daily-2026-12-05`、`weekly-2026-W49`。
- `period`：`daily` 或 `weekly`。
- `title`、`sceneId`、`mode`（固定 `challenge`）。
- `seed`、`startZ`、`startLane`。
- `targetDistance`：1200。
- `baseTimeSec`：75。
- `physicsVersion`。
- `startsAt`、`endsAt`。
- 同一 period + id 必须始终返回相同配置。
- 周期结束后不接受该挑战的新在线成绩。

## HTTP API

### GET `/api/health`

无需鉴权。200：

```json
{"status":"ok","version":"1.0.0"}
```

### POST `/api/v1/guests`

无需鉴权。请求：

```json
{"nickname":"追雪者"}
```

昵称可省略。201 返回：

```json
{
  "player":{"id":"...","nickname":"雪友-7F3A","createdAt":"...","updatedAt":"..."},
  "token":"仅本次返回的明文游客令牌",
  "tokenType":"Bearer"
}
```

### GET `/api/v1/players/me`

需要 Bearer。200 返回：

```json
{
  "player":{"id":"...","nickname":"...","createdAt":"...","updatedAt":"..."},
  "stats":{"totalRuns":0,"totalDistance":0,"victories":0},
  "records":[
    {
      "sceneId":"dawn-range","mode":"endless","bestDistance":0,"bestScore":0,
      "bestTimeMs":null,"bestRunId":null,"verification":null,"updatedAt":null
    }
  ]
}
```

`records` 应覆盖全部 12 个场景／模式组合，即使尚无成绩。

### PUT `/api/v1/players/me`

需要 Bearer。请求 `{"nickname":"新昵称"}`。返回更新后的 player。昵称重复返回 409。

### POST `/api/v1/runs/start`

需要 Bearer。普通或挑战在线开局。请求：

```json
{
  "clientRunId":"浏览器生成的 UUID",
  "sceneId":"dawn-range",
  "mode":"endless",
  "seed":123456789,
  "startZ":-42,
  "startLane":0.12,
  "physicsVersion":"2026-12-04.v1",
  "challengeId":null
}
```

若 `challengeId` 非空，则 `mode` 必须为 `challenge`，且 scene、seed、startZ、startLane、physicsVersion 必须与服务端挑战完全一致；否则 409 或 422。

201 返回：

```json
{
  "runId":"...",
  "clientRunId":"...",
  "startedAt":"...",
  "verification":"basic",
  "challengeId":null
}
```

重复相同 `clientRunId` 和相同内容应返回同一次开局，不得创建重复记录；相同 ID 但内容不同返回 409。

### POST `/api/v1/runs/{runId}/finish`

需要 Bearer，只能完成属于当前玩家的 run。请求：

```json
{
  "clientRunId":"与 start 相同",
  "finishedAt":"...",
  "durationMs":58120,
  "distance":842.6,
  "score":10450,
  "gates":3,
  "result":"gameover"
}
```

校验：有限数值；durationMs > 0 且不超过 2 小时；distance >= 0；score >= 0 且为有限整数；gates 为 0～100000 的整数；挑战 victory 的距离必须至少 1200 米；平均速度出现明显不可能值时拒绝或标记为不计榜，并在响应中清楚说明。不要误伤跳跃、暂停不计时和门加时的合法玩法。

200 返回：

```json
{
  "runId":"...",
  "accepted":true,
  "verification":"basic",
  "ranked":true,
  "rank":4,
  "personalBest":true,
  "record":{"sceneId":"dawn-range","mode":"endless","bestDistance":842,"bestScore":10450,"bestTimeMs":null,"bestRunId":"...","verification":"basic","updatedAt":"..."}
}
```

重复 finish 相同内容必须幂等返回，不重复累计统计；不同内容返回 409。

### POST `/api/v1/runs/offline`

需要 Bearer。用于后端不可用时产生的本地成绩，只同步个人纪录与统计，绝不进入排行榜。请求：

```json
{
  "clientRunId":"原离线局 UUID",
  "sceneId":"dawn-range",
  "mode":"endless",
  "challengeId":null,
  "seed":123456789,
  "startZ":-42,
  "startLane":0.12,
  "physicsVersion":"2026-12-04.v1",
  "startedAt":"...",
  "finishedAt":"...",
  "durationMs":58120,
  "distance":842.6,
  "score":10450,
  "gates":3,
  "result":"gameover"
}
```

201 或 200 返回与 finish 相同结构，但固定 `verification:"offline"`、`ranked:false`、`rank:null`。同一玩家 + clientRunId 幂等。过期挑战可保存为个人纪录，但仍不可计榜。

### GET `/api/v1/leaderboards`

需要 Bearer。查询参数：

- `sceneId`：必填。
- `mode`：必填。
- `period`：`all`、`daily`、`weekly`，默认 `all`。
- `challengeId`：可选；提供时按该固定挑战排行，并忽略 period。
- `limit`：默认 20，范围 1～100。

只返回 `verification=basic` 的合格成绩；同一玩家在同一榜单只保留其最佳成绩。200：

```json
{
  "sceneId":"dawn-range","mode":"endless","period":"all","challengeId":null,
  "entries":[
    {"rank":1,"playerId":"...","nickname":"...","distance":1902,"score":25200,"durationMs":90320,"gates":8,"finishedAt":"..."}
  ],
  "me":{"rank":4,"playerId":"...","nickname":"...","distance":842,"score":10450,"durationMs":58120,"gates":3,"finishedAt":"..."}
}
```

玩家没有成绩时 `me:null`。空榜返回空数组，不是错误。

### GET `/api/v1/challenges/current`

需要 Bearer。200：

```json
{
  "serverTime":"...",
  "challenges":[
    {
      "id":"daily-2026-12-05","period":"daily","title":"今日同图 · 晨曦雪岭",
      "sceneId":"dawn-range","mode":"challenge","seed":123456789,"startZ":-42,"startLane":0.12,
      "targetDistance":1200,"baseTimeSec":75,"physicsVersion":"2026-12-04.v1",
      "startsAt":"...","endsAt":"..."
    }
  ]
}
```

数组必须同时包含当前 daily 与 weekly 两项。

## 验收测试

至少执行并报告以下真实测试：

1. 健康检查成功。
2. 无 Bearer 访问 `/api/v1/players/me` 返回 401。
3. 创建两名游客，读取 me，修改昵称；非法昵称与重复昵称被拒绝。
4. 创建一局在线成绩并 finish，再读回；重复 start／finish 不重复计数。
5. 第二名玩家不能 finish 第一名的 run。
6. 在线成绩出现在正确排行榜，排序正确，同一玩家只占一个最佳名次。
7. 离线成绩可更新个人纪录，但在全球榜和挑战榜均不可见。
8. 当前 daily／weekly 配置重复读取保持一致；错误挑战种子被拒绝。
9. 挑战 victory 不足 1200 米被拒绝；明显不可能的瞬时成绩不能计榜。
10. 对生产来源及本地来源执行 OPTIONS 预检，随后验证实际 GET、POST、PUT，而不只是 OPTIONS。
11. 空排行榜、limit 越界、未知场景、未知 runId、无效 JSON 均有正确错误结构。
12. 服务重启后玩家、成绩与挑战记录仍存在；若无法验证持久化，明确报告。

完成后保存一个可发布版本，返回版本信息、API 路径、认证契约、所需环境变量名称、数据库／持久化方式、验收结果和任何未支持项。不要声称已经公开部署；本地代理将在用户确认公开访问后发布并验证。
