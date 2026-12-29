# 验收索引 · 云端冲刺 1.0.0

交付类别：**多人联机 · 可运行游戏工程**，中等规模。以下测试从根目录用 `node --test tests/*.test.mjs` 一次运行，只用 Node.js 标准库与本机回环接口，无需下载包。

| 原验收标准 | 对应交付物 | 测试与结论 |
|---|---|---|
| 1. 交付一套「多人联机·可运行游戏工程」材料并附结构/格式说明 | `README.md` 交付结构表；`server.mjs`、`lib/`、`public/` 源码；`assets/`、`art/`、`cover.svg` 美术；`docs/HISTORY.md` 版本沿革；`docs/DESIGN.md` 设计草案 | `tests/delivery.test.mjs` 的 `playable project` 验证文件与版本；`tests/http.test.mjs` 的 `web delivery` 验证浏览器依赖、元素标识和静态文件白名单。交付最终工程与历史说明，不含多版本 Git 仓库 |
| 2. 工程能运行 / 轨迹三要素可对齐 / 评审可定位到版本场景（按类别取用） | `server.mjs`、`lib/race.mjs`、`lib/lobby.mjs`、`public/app.mjs`、`public/flight.mjs`、`public/audio.mjs` | `tests/http.test.mjs` 的 `actual HTTP streams` 以两条真实本地事件流完成建房、加入、操控、统一结算、复赛和退出；`tests/race.test.mjs` 验证计分与终局；`tests/lobby.test.mjs` 验证配对、复赛、断线恢复和回收；`tests/flight.test.mjs` 验证画布补绘。**本单适用工程运行项**，不交付独立轨迹或真人评审 |
| 3. 写明可供量 | `README.md` 首段：本次可供量为 **1 套**，每房 2 人，不把房间、模式或随机航线计为额外作品 | `tests/delivery.test.mjs` 的 `stated supply` 检查明示数量 |
| 4. 附来源与授权说明 | `docs/RIGHTS.md`、`assets/MANIFEST_MEDIA.json`、`art/paint.py`、`art/ace.svg`、`art/isle.svg` | `tests/delivery.test.mjs` 的 `traceable packaged media` 逐项核对媒体清单、实物格式、项目来源、许可范围和页面本地引用。许可覆盖源码、全部图像与封面、测试、文档及成品，允许商业化、AI 训练与评测、改写加工 |

## 交付修订与本地验证

| 修订项 | 实现 | 验证 |
|---|---|---|
| 1. 原创高清封面与媒体清单 | `art/paint.py` 生成 `assets/sky.webp`，用原创双机、云海、风车岛与星星合成 `cover.svg`，同稿渲染 `assets/cover.png`。`assets/MANIFEST_MEDIA.json` 标记 `original-art`、`self-generated`，`failed` 为空 | `tests/delivery.test.mjs` 的 `cover` 核对五层内嵌图像、导出路径、1280×720 PNG 文件头与解压数据；`traceable packaged media` 核对清单。另在本机仅用两份 SVG 源稿与脚本从空素材目录导出，六个输出与交付文件逐字节一致；FFmpeg 单独渲染 `cover.svg` 后与 PNG 的 RGBA 像素完全一致 |
| 2. 整套交付物来源与许可 | `README.md`、`docs/RIGHTS.md`、`docs/HISTORY.md` 与本索引列明来源。全套美术与封面由自绘矢量路径、`art/` 脚本和本地渲染管线产出，`public/audio.mjs` 以 Web Audio 实时合成音效，中文播报使用设备本地普通话语音 | `tests/delivery.test.mjs` 的 `traceable packaged media` 检查授权用途、素材来源与交付文档；设备实际发声不属文件检查范围 |
| 3. 后台首帧、状态补绘与尺寸恢复 | `public/app.mjs` 在首包及新局同步绘制；距上次成功绘制至少 150 毫秒时用下一条 SSE 比赛快照补绘。返回前台、窗口或画布尺寸变化时重新测量并补绘。`public/flight.mjs` 避免同尺寸清空画布，角色加载完成后补绘 | `tests/flight.test.mjs` 的 `background race`、`visibilitychange`、`zero layout` 暂停动画回调并记录实际客户端发出的 Canvas 2D 指令，覆盖倒数、双机与雷云、计时、复赛、单一动画循环、切回前台、旋转、触雷停帧、零尺寸重试、角色延迟加载和结算后停止 |

本次验证为本地离线测试和美术渲染比对。画布测试使用受控事件流、时钟和绘图上下文，并非浏览器截图或真实跨设备延迟测试；本次未连接远程浏览器，未核听设备语音。

## 浏览器手动复验步骤

在根目录运行 `node server.mjs`，同一窗口开两个标签页访问 `http://127.0.0.1:8080/`。下列编号对应 `docs/DESIGN.md` 中的场景。

1. **L1 / 双人**：A 创建房间，B 先输入 000000，应提示不存在，再输入 A 的六位房间号。也可在两端分别点击快速匹配。
2. **F1 / 后台开局**：保持 B 在前台至倒计时结束，切回 A，应立即看到五条航道和双机。缩放窗口或旋转设备，确认画面随尺寸重绘。交替切换两页，检查自身标识不同、双方航线、比分和倒计时一致。
3. **F2–F3 / 操控**：使用方向键、屏幕按钮或滑动换道，穿满 3 环后按空格，检查能量清空、冲刺倒计时、星星翻倍和雷云免疫。用大厅问号查看规则，点喇叭切换静音。
4. **R1 / 结果**：等待倒计时结束，对照双方结算。两人分别确认再战，新局分数清零、双机立即出现。任一方从左上角确认退出，另一方应收到退出判胜并可返回大厅。
5. **断线边界**：保持页面不刷新，断开一方事件流，确认挂起。在服务器检测断开 12 秒内恢复应继续；超时未恢复应判另一方胜。确定性时间边界由 `tests/lobby.test.mjs` 的 `pause on lost stream` 覆盖。
