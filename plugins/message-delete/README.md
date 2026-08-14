# message-delete — 消息删除插件

在对话中直接删除某条回复及之后的全部对话。

## 安装

- 无 Host；`code.client` = 本目录 `client.js`
- idPrefix 建议：`msgdel`

## 行为

- 每回合尾部：「🗑 删除到此」；每条 AI 回复操作区：「🗑 删除此回复及之后」（点击两次确认）。
- 点击后：以该消息为边界 fork 出子会话并自动打开，**同时归档原会话**——原会话从会话列表消失，效果等同原地删除（不可恢复）。
- 若目标消息所在回合尚未结束，删除会失败并就地显示错误。
- 与"分支"的区别：本插件会移除原会话；酒馆插件的「分支到这里」保留原会话并记入分支列表。

## 依赖

- Client 服务：`sessions`（fork/open）、`workspaces`（archiveSession）、`timer`（可选，确认态 4 秒自动取消）
- Slot：`conversation.chat.turnTail`（链槽）、`conversation.chat.assistant-actions`（列表槽）
