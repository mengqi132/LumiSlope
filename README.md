# 雪境流光 · LumiSlope

一款穿越六种光影、支持第一／第三人称的 3D 滑雪游戏。选择雪道，换刃避开树木、岩石与屋顶设备，借助跳台腾空，穿过蓝门延续 Flow，在无尽滑行中刷新最远距离，或在 75 秒内完成 1200 米挑战。

## 在线体验

- **开始游戏**：<https://mengqi132.github.io/LumiSlope/>
- **开源仓库**：<https://github.com/mengqi132/LumiSlope>

滑行与渲染完全在浏览器中运行，无需登录或安装。配置可选云端后，会自动创建匿名游客身份并提供全球排行榜、每日／每周同图挑战与个人云纪录；云端不可用或尚未配置时，本地游戏始终可玩。首次点击或按键后浏览器才允许播放声音。支持电脑键盘和手机横屏触控；手机竖屏时会提示旋转设备并暂停滑行。

## 游戏内容

### 两种模式

- **无尽滑行**：雪道持续生成，碰撞后结算，按场景保存本地最远距离。
- **限时挑战**：初始 75 秒，实际滑行 1200 米即获胜；穿过蓝门增加 1.5 秒，时间最多累计至 90 秒。

每局先显示 3、2、1 倒计时，倒计时期间位置、距离和挑战计时完全冻结。每局随机选择起点与横向位置，首个障碍距起点至少约 50 米。

### 滑行与计分

- 距离每米提供 10 分。
- 穿门获得 `250 × 当前 Flow` 分，并提升连穿倍率，最高 ×5；漏门会重置倍率。
- 跳台或主动起跳后，落地按腾空时间奖励分数。
- 低栏横跨雪道，必须提前起跳；成功越过获得 `150 × 当前 Flow` 分。低栏在前期固定教学出现一次，后续仅以低概率生成。
- 贴近普通障碍但安全通过可获得近失误奖励。
- 撞上树、岩石、倒木、低栏或屋顶设备会结束本次滑行。
- 设置与本地最佳成绩始终保存在当前浏览器的 `localStorage`；配置云端后，个人纪录还会保存到 PostgreSQL。
- 游客身份无需邮箱或密码，明文令牌只保存在当前浏览器，数据库只保存其 SHA-256 哈希。清除浏览器站点数据会丢失该游客身份，第一阶段不提供跨浏览器找回。

### 六个场景

| 编号 | 场景 | 视觉与路线特点 |
| --- | --- | --- |
| 01 | 晨曦雪岭 | 开阔雪谷、暖晨光、疏林与粉雪，适合熟悉换刃 |
| 02 | 雾松秘径 | 深松绿、青灰雾、加宽雪带与连续缓弯 |
| 03 | 琉璃冰谷 | 冰青与钴蓝、低摩擦雪面、赛道外侧的冰拱地标 |
| 04 | 灯雪村 | 蓝调雪夜、暖窗木屋、桥梁地标与柔和路线灯 |
| 05 | 绯霞山口 | 红岩晚霞、大起伏、岩拱与更陡的长坡 |
| 06 | 霓光雪都 | 深紫夜空、真实楼体、霓青导航线与屋顶设备障碍 |

赛道两侧均有贴合地形、匹配场景材质的围栏。树木、楼体、冰拱和岩拱等非障碍装饰只生成在赛道外；出界后提供温和回正辅助，不会持续卡速。

## 第一阶段云端功能

云端是可选增强，不在逐帧循环中发起网络请求，也不会阻止开局、暂停、重开或本地结算。

- **匿名游客**：首次连接自动创建身份，可在排行榜弹窗修改唯一昵称。
- **全球排行榜**：按六个场景与两种模式拆分，支持总榜、日榜、周榜；同一玩家只保留最好成绩。
- **每日／每周同图**：按 UTC 周期生成固定场景、种子、起点与横向位置；所有玩家面对相同障碍序列，重开保持同一配置。
- **个人云纪录**：保存 12 种场景／模式组合的最佳距离、得分与挑战完成时间。
- **断网降级**：纯离线局最多暂存 20 条，联网后只同步个人纪录，不进入校验榜；若在线开局成功但结算断网，则保留 `runId`，恢复后补交原在线结算，仍有资格计榜。
- **基础校验**：校验配置、幂等性、时间、平均速度和分数下限。这不是完整反作弊；第一阶段没有幽灵回放、WebSocket 房间或实时多人。

后端使用 FastAPI、SQLAlchemy 与 PostgreSQL，完整接口契约见 `backend/phase-1-requirements.md`。未设置 `VITE_API_BASE_URL` 时，前端显示“本机模式”，不会产生虚假的待同步成绩。

### 本地运行后端

```bash
cd server
python -m venv ../.venv
../.venv/Scripts/python -m pip install -r requirements-dev.txt
../.venv/Scripts/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

默认使用 `server/data/lumislope.db` SQLite，方便本地开发；生产必须设置 `DATABASE_URL` 为 PostgreSQL 连接串。另开终端，在仓库根目录以 `VITE_API_BASE_URL=http://127.0.0.1:8000 npm run dev -- --host 0.0.0.0 --port 7100` 启动前端。

### 免自购服务器的公开部署

1. **Supabase**：用 GitHub 登录并创建免费项目，保存数据库密码，在 Database / Connect 中复制 PostgreSQL URI。密码只放入服务端环境变量，不要写入前端或仓库。
2. **Render**：用 GitHub 登录，创建 Web Service 并选择本仓库。Root Directory 填 `server`，Build Command 填 `pip install -r requirements.txt`，Start Command 填 `uvicorn app.main:app --host 0.0.0.0 --port $PORT`，Instance Type 选择 Free；添加环境变量 `DATABASE_URL=<Supabase PostgreSQL URI>`。无需购买 Render PostgreSQL，也无需安装 Docker。
3. 部署后访问 `https://<你的服务>.onrender.com/api/health`，确认返回 `status: ok`。
4. **GitHub**：进入仓库 Settings → Secrets and variables → Actions → Variables，新建非机密变量 `VITE_API_BASE_URL=https://<你的服务>.onrender.com`（不带末尾斜杠），重新运行 Pages 工作流。

Render 免费服务可能休眠，首次请求会有冷启动；游戏会在后台重试并保持离线可玩。Supabase／Render 的免费额度与休眠政策以各自平台当前说明为准。

## 操作

### 电脑

| 按键 | 行为 |
| --- | --- |
| `A` / `←`、`D` / `→` | 左右换刃，调整轨迹 |
| `W` / `↑` | 收板加速 |
| `S` / `↓` | 刹车控速 |
| `Space` | 滑行中起跳；封面开始；暂停后继续；结算后重开 |
| `C` | 第一／第三人称自由切换，也可点击顶部视角按钮 |
| `Esc` | 暂停／继续，或关闭弹窗 |
| `M` | 静音／恢复声音 |

### 手机横屏

- 在雪面左右滑动：换刃；上滑：加速；下滑：刹车。
- 左下两个按钮：左右换刃；右下按钮：刹车、起跳。
- 顶部按钮：声音、双视角、设置、暂停。
- 滑到雪坡跳台会自动获得更强的起跳。

## 画面与声音

- Three.js WebGL2 实时渲染，物理天空、PMREM 环境反射、雾、方向光阴影与 PBR 材质。
- 渲染顺序为场景 → 高画质档 GTAO → 克制的 UnrealBloom → 色彩与暗角 → ACES → SMAA。
- 连续地形分块流送、多峰远山、雪地细纹、双板雪痕、喷雪与环境飘雪。
- 自动画质会依据帧率调整内部渲染分辨率；精细档在桌面启用 GTAO；流畅档降低像素比、阴影和粒子开销。
- 配乐、风声、穿门、跳跃、落地与碰撞音效均由 Web Audio 实时合成，无外部音频文件。

渲染设计参考了 [Ponlai](https://github.com/HuberyLL/ponlai) 公开的物理画面与后处理理念，但本项目保留独立的 WebGL2 实现；没有复制其渲染器代码、游戏场景或美术资产。

## 12 项正式资产

`public/assets/models/` 中已包含由所有者通过 Tripo／Blender 制作并优化的 12 个 GLB：滑雪者、云杉、三岩群、倒木、跳台、蓝门架、冰拱、岩拱、木桥、雪村民宿、未来塔楼和屋顶通风机组。

- 加载器使用 `GLTFLoader` 与 Meshopt 解码。
- 模型使用嵌入式 WebP 贴图，并按真实高度统一比例。
- 几何和材质在克隆实例间共享；离屏对象进入对象池复用。
- 当前角色源模型是静态 GLB，没有骨骼或动画剪辑。换刃倾斜、压缩、腾空和落地由程序驱动，而不是伪装成骨骼动画。

如需从原始模型重新生成优化版本，可在 Git Bash 中运行：

```bash
./scripts/optimize-assets.sh "/path/to/original-models"
```

该命令需要 Node.js，并通过 `npx @gltf-transform/cli` 执行简化、Meshopt 压缩和 WebP 贴图转换。原始中文文件名映射见脚本；正常运行游戏不需要原始 PNG 或 Blender 工程。

## 本地运行

需要 Node.js 22 或更新版本，以及支持 WebGL2 的现代浏览器。

```bash
npm ci
npm run dev -- --host 0.0.0.0 --port 7100
```

生产构建与本地预览：

```bash
npm run build
npm run preview
```

## 验证

```bash
npm run build
node scripts/verify-game.mjs
node scripts/inspect-ui.mjs
cd server && ../.venv/Scripts/python -m pytest -q
```

真实后端与浏览器联调（先用 `VITE_API_BASE_URL=http://127.0.0.1:43127 npm run build` 构建）：

```bash
node scripts/verify-online.mjs
```

脚本优先使用 `CHROMIUM_PATH`，也会尝试本机 Chrome／Edge；必要时可执行 `npx playwright install chromium`。

- `verify-game.mjs`：倒计时冻结、随机安全起点、W／A／S／D、双视角、跳跃高度、暂停冻结、普通障碍与低栏碰撞、低栏跳跃通过、失败重开、实际跨过 1200 米终点、城市繁忙场景、静音、控制台错误与资源 404。
- `inspect-ui.mjs`：六场景封面全景与实际进入、两种模式、全部设置、关于、桌面高画质 AO、手机真实触摸四向滑动／按钮／跳跃／双视角及横竖屏暂停。
- `verify-online.mjs`：启动临时 uvicorn 与静态服务器，验证真实游客、昵称、挑战固定配置、在线结算、榜单、云纪录、断网续玩和待同步；结束时关闭所有测试进程。
- 后端 pytest：鉴权、两名游客、幂等开局／结算、越权、排行去重、离线排除、挑战一致性、胜利与速度校验、CORS 实际 GET／POST／PUT、SQLite 重启持久化。
- 软件渲染较慢时，可用 `LUMI_TEST_PART=controls`、`collisions` 或 `finish` 拆分核心规则回归；界面测试可用 `LUMI_TEST_PART=mobile` 或 `desktop`，并以 `LUMI_SCENE_START=0 LUMI_SCENE_END=1` 这类环境变量分批检查场景（编号从 0 开始）。
- 验证截图写入 `verification-shots/`，该目录被 Git 忽略。
- 自动化环境可能使用 SwiftShader 软件 WebGL；其帧率不代表真实手机或独立显卡性能，仍建议发布前在目标设备实测。

## GitHub Pages 部署

仓库包含 `.github/workflows/deploy.yml`。推送到 `main` 或手动运行工作流时，会执行 `npm ci`、`npm run build`，并将 `dist/` 发布到 GitHub Pages。工作流从非机密仓库变量 `VITE_API_BASE_URL` 读取可选后端地址；未配置时发布为本机模式。

在仓库 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。Vite 使用相对资源路径，因此项目页无需额外配置 `base`。

## 技术栈

前端：React 19、TypeScript、Vite、Three.js、Meshoptimizer、Lucide、Web Audio。

后端与验证：FastAPI、SQLAlchemy、PostgreSQL／本地 SQLite、Pytest、Playwright。

## 当前边界

- 第一阶段没有实时多人、WebSocket 房间、幽灵回放、账号找回或手柄支持；在线校验是基础校验，不等同于完整反作弊。
- 游客身份绑定当前浏览器；清除站点数据后无法找回原身份。云端未配置或不可用时不影响本地游玩。
- 碰撞采用适合本玩法的轻量盒体／门槛判断，并非通用刚体物理引擎。
- 自动档优先保证可用性；实际帧率取决于设备、浏览器、分辨率和场景复杂度。

## 许可

代码以 [MIT License](./LICENSE) 开源。模型来源、渲染参考与依赖说明见 [CREDITS.md](./CREDITS.md)。参考游戏截图只用于设计沟通，未包含在仓库中。
