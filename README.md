# dsh-plugin-sillytavern

一组面向 DeepSeek Harness (DSH) 的动态 Cordis 插件合集：在 DSH 中复刻 SillyTavern 式的角色扮演体验，并附带配套工具（视觉识图、拖放发送、消息撤销）。

## 插件清单

| 目录 | 插件 | 功能 | Host | Client |
| --- | --- | --- | --- | --- |
| `plugins/pixel-vision` | 像素/视觉识图 | `pixel_analyze` 工具：调用 qwen-vl / GLM-4V 等 OpenAI 兼容视觉模型识图并推理 | ✅ | - |
| `plugins/image-drop` | 拖放发送 | 拖图片/文件到页面任意位置即保存并发送，自动触发识图；设置页可配置视觉 API 与拖放行为 | ✅ | ✅ |
| `plugins/message-delete` | 消息删除 | 「删除到此 / 删除此回复及之后」按钮：直接删除之后的对话（fork 后归档原会话，效果等同原地删除） | - | ✅ |
| `plugins/tavern-mvp` | 酒馆 MVP | 独立全屏酒馆面板（侧栏按钮打开）：PNG(v2/v3)/JSON 角色卡导入、选卡游玩、气泡聊天、剧情重roll 与分支 | ✅ | ✅ |

## 安装

这些是 DSH 动态 Cordis 插件：在 DSH 会话中通过 `cordis_define` 工具安装。

1. 对每个插件目录，读取 `host.js`（若存在）作为 `code.host`，`client.js`（若存在）作为 `code.client`；
2. `cordis_define` 传入（新插件使用 `kind:"new"` + 3-6 位小写 idPrefix，如 `pixrec`、`dropin`、`msgdel`、`tavmvp`）；
3. `cordis_run` 激活（含 Client 代码的包需要在界面批准）；
4. 每个插件的 `README.md` 记录了功能细节、参数与依赖。

> 提示：动态插件是会话级、临时性的（进程重启后失效）。长期使用建议把插件源码固化进宿主组合（agent preset / plugin row）。

## 使用前配置

- **视觉识图**（`pixel-vision` / `image-drop`）：需要 API Key。在工作区根目录创建 `vision-config.json`：
  ```json
  {"apiKey": "你的Key", "model": "qwen-vl-max", "baseUrl": "https://dashscope.aliyuncs.com/compatible-mode/v1"}
  ```
  或换智谱：`{"apiKey":"...", "model":"glm-4v-plus", "baseUrl":"https://open.bigmodel.cn/api/paas/v4"}`。也可在 DSH 的 设置 → 拖放识图 页面里填写保存。
- **酒馆模式**（`tavern-mvp`）：侧栏「🍺 酒馆」打开独立面板，在面板内导入 PNG/JSON 角色卡、点选角色游玩；每条回复可「分支到这里」，最后一条回复可「🎲 重roll」重生成剧情。

## 说明

- 消息「删除」：DSH 会话日志只追加，无法原地改历史；本合集以 fork 到边界后**归档原会话**实现"直接删除"效果（原会话从列表消失）。「分支到这里 / 重roll」则保留原会话并记入酒馆分支列表，可随时切回。
- 角色卡数据保存在工作区 `.dsh-st-cards.json` / `.dsh-st-active.json`；拖放文件保存在工作区根目录。
- 这些插件在 Windows 上开发验证（Node 22 + PowerShell 7）。

## 目录结构

```
dsh-plugin-sillytavern/
├── LICENSE
├── README.md
└── plugins/
    ├── pixel-vision/
    │   ├── host.js
    │   └── README.md
    ├── image-drop/
    │   ├── host.js
    │   ├── client.js
    │   └── README.md
    ├── message-delete/
    │   ├── client.js
    │   └── README.md
    └── tavern-mvp/
        ├── host.js
        ├── client.js
        └── README.md
```

## License

MIT
