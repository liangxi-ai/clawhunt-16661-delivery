# 验收索引 · 霓虹航道 NEON DRIFT 1.1.0

交付类别：**多人联机 · 可运行游戏工程**，中等规模。自动化测试从根目录用 `node --test tests/*.test.mjs` 一次运行，只用 Node.js 标准库与本机回环接口。

| 验收标准 | 对应交付物 | 验证 |
|---|---|---|
| 1. 交付一套可运行工程并附结构与格式说明 | `README.md` 交付结构表；`server.mjs`、`lib/`、`public/`；`assets/`；`docs/` | `tests/delivery.test.mjs` 的 `playable project` 核对文件与版本；`tests/http.test.mjs` 的 `web delivery` 核对全部浏览器依赖、元素标识和静态文件白名单 |
| 2. 工程能运行，多人规则可靠 | `server.mjs`、`lib/race.mjs`、`lib/lobby.mjs` | `tests/http.test.mjs` 的 `actual HTTP streams` 以两条真实事件流完成建房、加入、操控、统一结算、复赛和退出；`tests/race.test.mjs` 验证计分与终局；`tests/lobby.test.mjs` 验证配对、双人投票复赛、12 秒断线恢复、判胜和回收 |
| 3. 写明可供量 | `README.md` 首段：**1 套**，每房 2 人 | `tests/delivery.test.mjs` 的 `stated supply` |
| 4. 附来源与授权说明 | `docs/RIGHTS.md`、`assets/MANIFEST_MEDIA.json` | `tests/delivery.test.mjs` 的 `traceable packaged media` 逐项核对清单、实物格式、来源和许可范围；`every packaged asset is used` 确认没有闲置素材 |

## 1.1.0 升级项

| 升级项 | 实现 | 验证 |
|---|---|---|
| 画面 | `public/flight.mjs`、`fx.mjs`、`icons.mjs`：透视光轨、双喷口离子尾焰、换道侧倾、超频护盾与速度线、冲击波、连击与得分浮字、EMP 电弧与轻震、领先王冠 | `tests/flight.test.mjs`；`docs/QA.md` 的双端整局记录 |
| 声音 | `public/audio.mjs`：5 条中文语音按优先级播放且互不重叠，128 BPM 合成器循环，换道、拾取、超频与 EMP 等短音效，统一静音，隐藏标签页时暂停 | `tests/audio.test.mjs` 的 `voiceovers` 与 `synthwave loop` |
| 界面 | `public/index.html`、`style.css`：深色玻璃面板、等宽数字、桌面与竖屏布局 | `docs/QA.md` 的七种视口越界与重叠检查 |
| 后台补绘 | `public/app.mjs` 在首包及新局同步绘制，动画停更时随比赛快照补绘，返回前台或尺寸变化时立即重绘 | `tests/flight.test.mjs` 的 `background race`、`visibilitychange`、`zero layout` |

## 手动复验步骤

在根目录运行 `node server.mjs`，开两个标签页访问 `http://127.0.0.1:8080/`。场景编号对应 `docs/DESIGN.md`。

1. **L1 / 双人**：A 创建房间，B 先输入 000000，应提示不存在，再输入 A 的六位房间号。也可在两端分别点击快速匹配。
2. **F1 / 后台开局**：保持 B 在前台至倒计时结束，切回 A，应立即看到五条航道和双车。缩放窗口或旋转设备，画面随尺寸重绘；双方航线、比分和倒计时一致。
3. **F2–F3 / 操控**：用方向键、屏幕按钮或滑动换道，穿满 3 环后按空格，检查能量清空、护盾、速度线、星晶翻倍和 EMP 抵消。
4. **声音**：开赛、超频、连击、反超和夺冠各有中文语音，同一时刻只有一条；切换标签页后静默，返回后恢复；喇叭按钮同时关闭语音、音乐与音效。
5. **R1 / 结果**：倒计时结束后对照双方结算，两人分别确认再战，新局分数清零。任一方确认退出，另一方应收到判胜并可返回大厅。
6. **断线边界**：保持页面不刷新，断开一方网络，比赛应暂停；服务器检测断开 12 秒内恢复则继续，超时判另一方胜。
