# message-delete — 消息撤销插件

在对话中按消息撤销/删除：每回合尾部有「⏪ 撤销到这里」按钮，每条 AI 回复操作区有「↩ 撤销此回复及之后」按钮（点击两次确认）。

## 安装

- 无 Host；`code.client` = 本目录 `client.js`
- idPrefix 建议：`msgdel`

## 语义

DSH 会话日志只追加，无法原地删除。本插件用 DSH 原生的会话分支(fork)机制实现撤销：
- 以目标消息的 seq 为边界 fork 出子会话并自动打开；
- 原会话完整保留在会话列表，可随时切回。
- 若目标消息所在回合尚未结束，fork 会失败并就地显示错误。

## 依赖

- Client 服务：`sessions`（`fork`/`open`）、`timer`（可选，确认态 4 秒自动取消）
- Slot：`conversation.chat.turnTail`（链槽）、`conversation.chat.assistant-actions`（列表槽）
