# tavern-mvp — 酒馆 MVP 插件

SillyTavern 式角色扮演：独立全屏酒馆面板（不占用对话页签），PNG(v2/v3)/JSON 角色卡导入、选卡游玩、气泡聊天、剧情重roll 与分支。

## 安装

- `code.host` = 本目录 `host.js`
- `code.client` = 本目录 `client.js`
- idPrefix 建议：`tavmvp`

## 使用

1. 侧栏底部点「🍺 酒馆」打开独立全屏面板；
2. 面板左侧「📥 导入角色卡」选择 PNG（SillyTavern v2 `chara` / v3 `ccv3` 文本块）或 JSON 卡；
3. 点击某张角色卡即开始游玩（人设注入系统提示词，全局生效）；
4. 在右侧气泡区对话（回车发送）；
5. 每条 AI 回复下方：「分支到这里」——从该点开分支并切换（原会话保留在左侧分支列表，可点回）；最后一条回复还有「🎲 重roll」——在上一轮末尾开分支并自动重发上一条消息，重新生成剧情。

## 实现要点

- 独立 UI：`sidebar.footer.action` 按钮 + `shell.overlay` 全屏面板；根作用域通过 `useSessions(s=>s.current)` + `sessions.binding(id).session`（getSnapshot/subscribe）订阅当前会话快照；
- PNG 角色卡解析：纯 JS 遍历 PNG chunk，读 `tEXt`/`iTXt` 块的 `chara`/`ccv3` base64 JSON（无需 zlib）；
- 存储：`.dsh-st-cards.json`（角色）/ `.dsh-st-active.json`（当前角色）/ `.dsh-st-branches.json`（分支记录）；
- 提示词注入：`systemPrompt.section('tavern:character', order: 90)`；
- 重roll 语义：多轮时 fork 到上一轮末尾并自动重发；只有一轮时直接重发同一段话。

## 依赖

- Host 服务：`fs`、`systemPrompt`
- Client 服务：`sessions`（binding/fork/open/scope）、`timer`；Slot：`sidebar.footer.action`、`shell.overlay`
- 已知限制：角色全局唯一（非按会话）；暂不支持世界书/预设/群聊/表情立绘（路线图见根 README）。
