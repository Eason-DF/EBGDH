# 🃏 斗地主 — 多人联机卡牌游戏平台

基于 Node.js + Socket.IO 的实时多人斗地主游戏，支持 3 人对战 + 最多 3 人观战，Web 浏览器直接游玩。

## 快速开始

```bash
# 安装依赖
npm install

# 启动服务器
npm start

# 浏览器打开
# http://localhost:3000
```

## 玩法

1. **创建房间** — 输入昵称，点击创建
2. **邀请朋友** — 分享 4 位房间码
3. **准备** — 3 人全部点击「准备」
4. **叫地主** — 轮流叫 1/2/3 分，叫分最高者成为地主
5. **出牌** — 地主先出，逆时针轮转。可选牌型出牌或「不出」
6. **结算** — 先出完所有牌者获胜，根据炸弹、春天翻倍计分

## 牌型

| 牌型 | 说明 |
|------|------|
| 单张 | 1 张 |
| 对子 | 2 张同点数 |
| 三条 | 3 张同点数 |
| 三带一 | 3+1 |
| 三带二 | 3+2 |
| 顺子 | 5+ 张连续（3-A） |
| 连对 | 3+ 对连续（3-A） |
| 飞机 | 2+ 三连（3-A） |
| 飞机带单/双 | 飞机 + 等量单张/对子 |
| 炸弹 | 4 张同点数（可炸普通牌型） |
| 火箭 | 双王（通吃一切） |
| 四带二单/对 | 4+2 单/4+2 对 |

## 技术架构

- **后端**: Node.js + Socket.IO v4
- **前端**: 原生 HTML/CSS/JS (ES Modules)
- **依赖**: `socket.io`, `uuid`

## 项目结构

```
doudizhu-platform/
├── server.js                  # 入口
├── server/
│   ├── config.js              # 常量
│   ├── Card.js                # 牌模型
│   ├── Deck.js                # 牌堆操作
│   ├── HandAnalyzer.js        # 牌型识别引擎（核心）
│   ├── GameEngine.js          # 游戏状态机（核心）
│   ├── Player.js              # 玩家模型
│   ├── RoomManager.js         # 房间管理
│   └── socketHandlers.js      # Socket.IO 事件路由
├── public/
│   ├── index.html
│   ├── css/ (main, lobby, room, chat)
│   └── js/ (app, socket, lobby, room, game, cardRenderer, animations, chat, utils)
└── package.json
```
