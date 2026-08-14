# image-drop — 拖放发送插件

把图片/文件拖到页面任意位置（含输入框）即自动保存到工作区并发送进对话；图片会自动附带调用 `pixel_analyze` 识图的指示。

## 安装

- `code.host` = 本目录 `host.js`
- `code.client` = 本目录 `client.js`
- idPrefix 建议：`dropin`

## 功能

- 全页拖放监听（capture 阶段接管，与 composer 自带 drop 不冲突）
- 拖拽时显示极简浮层「🖼 松开发送」
- 设置 → 拖放识图：配置视觉供应商/模型/API Key（写入工作区 `vision-config.json`）、自动识图开关、浮层开关
- 约束：一次 ≤5 个文件、单个 ≤25MB；png/jpg/gif/bmp/webp 触发识图

## 依赖

- Host 服务：`fs`、`subprocess`；首次使用写入助手脚本 `.dsh-save-file.cjs`
- Client 服务：`sessions`（通过 `conversation.send` 发送消息）；Slot：`shell.overlay`、`settings.section`
- 联动：`pixel-vision` 插件的 `pixel_analyze` 工具（需配置 API Key）
