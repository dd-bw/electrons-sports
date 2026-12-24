# electrons-sports（电子竞技 · 化学对战）

一个基于 Cloudflare 部署的网页联机化学对战小游戏。玩家围成一圈，在二维台面上用「电子式 + 质子数」合成粒子，粒子之间按电荷相互吸引/排斥并发生反应。

## 玩法

- 玩家围成一圈，台面为二维平面；每名玩家有左右两个炮台。
- 选台：`Z` / `X` / `A` 选中左炮台，`M` / `N` / `K` 选中右炮台。
- 台面下方文本框输入**电子式**；文本框左侧的圆圈显示**质子数**（小球数量）：
  - `+` 加一个质子，`-` 减一个质子。
- 按 `Enter` 在台面上创造一个粒子（带符号的小球，如 `Na+`）：
  - 必须是合法的原子/粒子，不合法则跳过；
  - 无论成功与否，都清空质子数与电子式。
- 电子式输入规则：
  - 从 K 层开始，按 `Tab` 切换到下一轨道，顺序为
    `1s → 2s → 2p → 3s → 3p → 4s → 3d → 4p → 5s → 4d → 5p → 6s → 4f`（最大到 4f）；
  - 选中轨道后输入数字即设定该轨道电子数，不合法（超出容量）则变为空。
- 粒子在台面上正负吸引、同类排斥，并按规则反应（如生成气体上浮消散）。
- 台面右上角显示当前温度，默认 **25 ℃**。

## 联机

通过 Cloudflare Workers + Durable Objects 的 WebSocket 房间实现多端同步（房间内广播玩家位置与粒子状态）。

## 部署（Cloudflare）

仓库根目录已配置好 `wrangler.toml`（Worker 入口 + Durable Object + 静态资源托管 `game/`），整个仓库推到 GitHub 后，在 Cloudflare 两种方式都可以直接部署，无需进入任何子目录：

- **Git 集成**：Cloudflare Dashboard → Workers & Pages → 创建 → 连接本 GitHub 仓库，构建命令留空即可；
- **命令行**：`npx wrangler deploy`。

静态页面（`game/`）由 Workers 静态资源自动托管在根路径，联机房间走 `/ws?room=<房间名>` 的 WebSocket。

## 目录结构

```
game/       游戏前端（HTML/JS，可直接本地打开或托管到 Pages）
worker/     Cloudflare Worker 联机房间（Durable Object + WebSocket）
test/       本地测试（git 忽略，不入库）
server/     本地模拟 Cloudflare 服务器的 Python 脚本（git 忽略）
```

## 本地开发

```bash
# 打开 game/index.html 即可本地试玩（单机）
# 运行本地模拟服务器（模拟 Cloudflare 房间转发）：
python server/server.py
```
