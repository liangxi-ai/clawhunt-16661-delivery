# 验收索引 · 暮海疾风 APEX HORIZON 2.0.0

交付类别：**多人联机 · 可运行游戏工程**，中等规模。自动化测试从根目录用 `node --test tests/*.test.mjs` 一次运行，只用 Node.js 标准库与本机回环接口。

| 验收标准 | 对应交付物 | 验证 |
|---|---|---|
| 1. 交付一套可运行工程并附结构与格式说明 | `README.md` 交付结构表；`server.mjs`、`lib/`、`public/`；`assets/`；`docs/` | `tests/delivery.test.mjs` 的 `playable project` 核对文件与版本；`tests/http.test.mjs` 的 `web delivery` 核对全部浏览器依赖、元素标识和静态文件白名单 |
| 2. 工程能运行，多人规则可靠 | `server.mjs`、`lib/race.mjs`、`lib/lobby.mjs` | `tests/http.test.mjs` 的 `actual HTTP streams` 以两条真实事件流完成建房、加入、操控、统一结算、复赛和退出；`tests/race.test.mjs` 验证计分与终局；`tests/lobby.test.mjs` 验证配对、双人投票复赛、12 秒断线恢复、判胜和回收 |
| 3. 写明可供量 | `README.md` 首段：**1 套**，每房 2 人 | `tests/delivery.test.mjs` 的 `stated supply` |
| 4. 附来源与授权说明 | `docs/RIGHTS.md`、`assets/MANIFEST_MEDIA.json` | `tests/delivery.test.mjs` 的 `traceable packaged media` 逐项核对清单、实物格式、来源和许可范围；`every packaged asset is used` 确认没有闲置素材 |

## 2.0.0 升级项

| 升级项 | 实现 | 验证 |
|---|---|---|
| 旧贴图清零 | 移除旧版赛车贴图、天空图与字标，重绘 `assets/pin.svg` | `tests/delivery.test.mjs` 的 `v2 leaves no retired artwork` |
| 三维公路 | `spline3d.mjs`、`world3d.mjs`：Catmull-Rom 样条、弯道倾斜、起伏、桥梁、护栏、山体与海岸，首尾无缝循环 | `tests/scene.test.mjs` 的 `spline highway`、`baked road`、`coast bakes` |
| 三维赛车与道具 | `meshes3d.mjs`：细分曲面车身，棱镜、拱门、EMP 雷、领航标 | `tests/scene.test.mjs` 的 `cars and track objects` |
| 光照与后期 | `shaders.mjs`、`surfaces.mjs`、`webgl2.mjs`：大气散射天空、菲涅尔海面、湿路面反射、接触阴影、HDR 泛光、ACES 色调映射 | `docs/QA.md` 的无界面 Chromium 逐帧截图 |
| 无 WebGL2 时可玩 | `canvas2d.mjs` 使用同一样条、相机与网格 | `tests/flight.test.mjs` 全部用例均在此路径运行 |
| 声音 | `audio.mjs`：5 条中文语音按优先级播放且互不重叠，118 BPM 程序合成音乐随速度开合滤波，涡轮与风声 | `tests/audio.test.mjs` |
| 界面 | `index.html`、`style.css`：大厅为实时三维画面，石墨中性色阶与单一国际橙 | `tests/delivery.test.mjs` 的样式检查；`docs/QA.md` 的七种视口检查 |

## 手动复验步骤

在根目录运行 `node server.mjs`，开两个标签页访问 `http://127.0.0.1:8080/`。场景编号对应 `docs/DESIGN.md`。

1. **L1 / 双人**：大厅应显示两车沿海岸巡航的实时画面。A 创建房间，B 先输入 000000，应提示不存在，再输入 A 的六位房间号。也可在两端分别点击快速匹配。
2. **F1 / 后台开局**：保持 B 在前台至倒计时结束，切回 A，应立即看到五条车道和双车。缩放窗口或旋转设备，画面随尺寸重绘；双方航线、比分和倒计时一致。
3. **F2–F3 / 操控**：用方向键、屏幕按钮或滑动换道，车身应随之侧倾并回正。穿过 3 座拱门后按空格，检查能量清空、尾焰伸长、视野变宽、棱镜翻倍和 EMP 抵消。
4. **声音**：开赛、超频、连击、反超和获胜各有中文语音，同一时刻只有一条，播放时音乐压低；切换标签页后静默，返回后恢复；喇叭按钮同时关闭语音、音乐与音效。
5. **R1 / 结果**：倒计时结束后对照双方结算，两人分别确认再战，新局分数清零。任一方确认退出，另一方应收到判胜并可返回大厅。
6. **断线边界**：保持页面不刷新，断开一方网络，比赛应暂停；服务器检测断开 12 秒内恢复则继续，超时判另一方胜。
7. **真机画质与帧率**：在目标显卡和手机上各跑一局，确认画面流畅。此项未在交付环境中测量，原因见 `docs/QA.md`。
