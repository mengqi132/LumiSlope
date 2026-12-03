# 雪境流光 · LumiSlope

一场穿越六种光影的 3D 滑雪旅程。当前仓库是 **场景与交互预览版**：封面、场景选择、程序化环境、漫游镜头、生成配乐和正式 GLB 资产接口已经就绪，角色与滑雪玩法将在资产接入后加入。

> 当前版本不包含最终角色模型、滑雪动作、碰撞、挑战目标或距离计分。“进入雪境”会进入明确标注的场景预览，而不是伪装成可玩的正式关卡。

## 在线体验

- GitHub Pages：<https://mengqi132.github.io/LumiSlope/>
- 开源仓库：<https://github.com/mengqi132/LumiSlope>

首次点击或按键后浏览器才会允许播放声音。手机请横屏使用；竖屏会显示旋转提示。

## 已实现

- 完整封面、雪票式场景选择与版本说明。
- 六个实时 Three.js 场景：晨曦雪岭、雾松秘径、琉璃冰谷、灯雪村、绯霞山口、霓光雪都。
- 程序化地形、雪面纹理、远山、星空、飘雪与场景专属环境轮廓。
- 自动漫游和自由观景镜头；电脑键盘／鼠标与手机双指区域触控。
- 无尽滑行／限时挑战选择，当前仅保存选择并影响配乐节奏。
- 纯 Web Audio 生成配乐、风声和界面音效，无外部音频文件。
- 画质、音量、静音、减少动态效果、环境飘雪、全屏与暂停交互。
- `public/assets/manifest.json` GLB 资产注册与分场景放置接口。
- 电脑与手机横屏响应式布局，竖屏提示及基础无障碍标签。

## 场景

| 编号 | 场景 | 视觉关键词 | 当前程序化环境 |
| --- | --- | --- | --- |
| 01 | 晨曦雪岭 | 开阔雪谷、暖晨光、粉雪 | 雪岭、疏林、晨光雾带 |
| 02 | 雾松秘径 | 深松绿、青灰雾、连续缓弯 | 分层雪松树冠、密林、浓雾 |
| 03 | 琉璃冰谷 | 冰青、钴蓝、透明高光 | 冰河、冰晶、双冰拱 |
| 04 | 灯雪村 | 蓝调雪夜、暖灯、安静街巷 | 雪屋顶、窗光、灯杆 |
| 05 | 绯霞山口 | 红岩、晚霞、长坡与侧风 | 岩柱、雪顶、风线 |
| 06 | 霓光雪都 | 深紫夜空、霓青、城市天际线 | 楼体、窗光、霓虹导航线 |

这些环境是可替换的程序化底景，不代表 Tripo／Blender 正式资产的最终精度。

## 操作

### 电脑

- `Space`：从封面进入场景；暂停后继续。
- `Esc`：暂停／继续；关闭弹窗。
- `WASD` 或方向键：自由观景时移动。
- 鼠标拖动：环视。
- 滚轮：调整观景距离。
- `M`：静音／恢复声音。

### 手机横屏

- 左半屏拖动：移动。
- 右半屏拖动：环视。
- 底部控件：切换自动漫游／自由观景和前后场景。
- 顶部控件：声音、设置与暂停。

## 本地运行

需要 Node.js 22 或更新版本。

```bash
npm ci
npm run dev -- --host 0.0.0.0 --port 7100
```

生产构建：

```bash
npm run build
npm run preview
```

## 验证

```bash
npm run build
node scripts/verify-game.mjs
node scripts/inspect-ui.mjs
```

如果本机没有 Playwright 浏览器，可先执行 `npx playwright install chromium`，或通过 `CHROMIUM_PATH` 指定 Chrome／Edge 可执行文件。

- `verify-game.mjs`：检查 WebGL 画面、进入预览、W／D 方向、暂停和控制台错误。
- `inspect-ui.mjs`：检查六场景、模式、设置、镜头、移动端横竖屏与资源 404。
- 验证截图写入 `verification-shots/`，该目录不会进入版本库。

## 接入正式 GLB 资产

### 1. 放置模型

将 GLB 文件放入 `public/assets/models/`。当前加载器使用 Three.js `GLTFLoader`，请优先导出标准、自包含的 `.glb`，不要默认依赖外部贴图或 Draco 解码器。

Blender 建议：

- 使用米制单位；角色和道具按真实尺寸建模。
- 应用位置、旋转与缩放，统一朝向后再导出。
- 导出格式选择 glTF Binary (`.glb`)，打包贴图。
- 保留合理材质数量，移动端优先使用精简 PBR 材质与 LOD。
- 角色动画可在后续接入 AnimationMixer；当前预览只负责静态放置。

### 2. 注册 URL 和场景插槽

编辑 `public/assets/manifest.json`：

```json
{
  "version": 1,
  "assets": {
    "skier": "./assets/models/skier.glb",
    "pine": "./assets/models/pine.glb"
  },
  "slots": [
    {
      "id": "dawn-pine-01",
      "asset": "pine",
      "scene": "dawn-range",
      "position": [18, 0, -42],
      "rotation": [0, 1.57, 0],
      "scale": 1,
      "collision": "none",
      "role": "set-dressing"
    }
  ]
}
```

`scene` 可选值：`dawn-range`、`mist-pines`、`glass-glacier`、`lantern-village`、`scarlet-pass`、`neon-summit`。

- `position`：Three.js 世界坐标 `[x, y, z]`，当前需要显式给出高度。
- `rotation`：弧度制欧拉角。
- `scale`：统一数值或 `[x, y, z]`。
- `collision`：预留 `box`／`capsule`／`convex`／`none` 元数据；当前不执行碰撞。
- `role`：预留 `player`／`obstacle`／`landmark`／`set-dressing`。

空清单不会请求任何模型。单个模型加载失败不会阻断程序化场景；资产清单本身读取失败会显示明确错误。

## GitHub Pages

仓库包含 `.github/workflows/deploy.yml`。推送到 `main` 或手动运行工作流时，会执行 `npm ci && npm run build` 并发布 `dist/`。

首次使用时，在仓库 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。项目页使用相对资源路径，无需额外修改 Vite base。

## 技术栈

React 19、TypeScript、Vite、Three.js、Lucide、Web Audio、Playwright。

## 后续路线

1. 接入不超过 12 个正式 GLB 资产，统一比例、材质与光照。
2. 加入角色状态机、滑雪／转向／起跳／落地动画和第三人称跟随镜头。
3. 接入连续雪道、障碍与雪坡碰撞、距离计分和挑战目标。
4. 增加移动端虚拟控制、触觉反馈、性能分档和真实设备测试。
5. 完善教程、暂停／重开、排行榜与可访问性。

## 许可与说明

代码以 [MIT License](./LICENSE) 开源。资产与声音来源说明见 [CREDITS.md](./CREDITS.md)。参考游戏截图仅用于设计沟通，不包含在仓库中。
