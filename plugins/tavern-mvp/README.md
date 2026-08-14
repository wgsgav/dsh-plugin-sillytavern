# tavern-mvp — 酒馆 MVP 插件

SillyTavern 式角色扮演的最小可用版：PNG(v2/v3)/JSON 角色卡导入、角色激活并注入系统提示词、酒馆气泡聊天视图。

## 安装

- `code.host` = 本目录 `host.js`
- `code.client` = 本目录 `client.js`
- idPrefix 建议：`tavmvp`

## 使用

1. 设置 → 角色卡 → 「📥 导入角色卡」选择 PNG（SillyTavern v2 `chara` 或 v3 `ccv3` 文本块）或 JSON 卡；
2. 点「激活」选定角色（写入工作区 `.dsh-st-active.json`）；
3. 会话页切到「酒馆」页签，用普通输入框对话——角色人设（描述/性格/场景/开场白/对话示例/system_prompt）已注入系统提示词。

## 实现要点

- PNG 角色卡解析：纯 JS 遍历 PNG chunk，读 `tEXt`/`iTXt` 块中的 `chara`/`ccv3` base64 JSON（无需 zlib）；
- 存储：工作区 `.dsh-st-cards.json`（全部角色）+ `.dsh-st-active.json`（当前角色）；
- 提示词注入：`systemPrompt.section('tavern:character', order: 90)`，按组装时同步读内存缓存；
- 酒馆视图：`conversation.view` 新增「酒馆」页签，从 `ConversationSnapshot.chat` 渲染 user/assistant 气泡。

## 依赖

- Host 服务：`fs`、`systemPrompt`
- Client Slot：`settings.section`、`conversation.view`
- 已知限制：角色全局唯一（非按会话）；暂不支持世界书/预设/群聊/表情立绘（路线图见根 README）。
