# Credits

## 项目创作

- 《雪境流光 · LumiSlope》的界面、玩法、程序化地形、远山、雪痕、粒子、天空、夜景导航、渲染管线和交互代码在本仓库中实现。
- 配乐、风声、界面与滑行反馈音效由 Web Audio 实时合成，没有捆绑第三方录音或音乐文件。
- 六张场景缩略图由内联 SVG 绘制；没有使用对标游戏截图作为游戏素材。
- 界面字体使用系统字体栈，不请求外部字体服务。

## 12 项模型资产

以下原始模型由仓库所有者提供，使用 Tripo 生成并以 Blender 整理，随后通过 glTF Transform 优化为自包含 GLB。游戏内文件名为括号中的名称。

1. 原创单板滑雪者（`skier.glb`）
2. 高山覆雪云杉（`pine.glb`）
3. 雪覆三岩花岗岩群（`rocks.glb`）
4. 高山覆雪冷杉倒木（`log.glb`）
5. 高山宽缓雪坡起跳台（`ramp.glb`）
6. 雪脊蓝门架（`gate.glb`）
7. 巨型蓝冰天然拱门（`ice-arch.glb`）
8. 绯红积雪天然岩门（`rock-arch.glb`）
9. 雪地浅拱木桥（`bridge.glb`）
10. 两层高山雪村木石民宿（`chalet.glb`）
11. 未来雪城平顶塔楼（`tower.glb`）
12. 雪城未来屋顶通风机组（`hvac.glb`）

这些模型随项目发布，但其权利状态不因为代码采用 MIT 而自动改变。再利用、二次分发或商用时，请同时遵守 Tripo 的适用服务条款，并确认模型作者授权。仓库没有包含任何 Ponlai 模型、贴图、字体或场景。

## 渲染参考

[Ponlai](https://github.com/HuberyLL/ponlai) 提供了物理光照、环境反射、环境光遮蔽、HDR 后处理和画面验证方面的设计参考。

LumiSlope 使用独立编写的 Three.js WebGL2 管线，没有复制 Ponlai 的渲染器源代码、岛屿、游戏逻辑或创意资产，因此不宣称集成了 Ponlai 完整渲染器。Ponlai 自身采用分层许可，具体以其仓库的 `LICENSE`、`CREDITS.md` 和逐文件声明为准。

## 主要开源依赖

- [Three.js](https://threejs.org/) — WebGL 渲染、后处理与 GLTF 加载，MIT。
- [meshoptimizer](https://github.com/zeux/meshoptimizer) — 运行时 Meshopt 解码，MIT。
- [glTF Transform](https://gltf-transform.dev/) — 模型优化与压缩工具，MIT。
- [React](https://react.dev/) — 界面壳层，MIT。
- [Vite](https://vite.dev/) — 本地开发与生产构建，MIT。
- [Lucide](https://lucide.dev/) — 界面图标，ISC。
- [Playwright](https://playwright.dev/) — 浏览器自动验证，Apache-2.0。
- [TypeScript](https://www.typescriptlang.org/) — 类型检查，Apache-2.0。

各依赖的完整许可证文本保留在其 npm 包中。新增模型、贴图、字体或音频时，应在此文件补充作者、来源和许可证；未确认授权的资产不应提交到仓库。
