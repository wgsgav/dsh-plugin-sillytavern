# pixel-vision — 视觉识图插件

调用多模态视觉模型（通义千问 qwen-vl / 智谱 GLM-4V，或其他 OpenAI 兼容端点）识别图片内容并推理。

## 安装

- `code.host` = 本目录 `host.js`（无 Client）
- idPrefix 建议：`pixrec`

## 工具：pixel_analyze

| 参数 | 说明 |
| --- | --- |
| `image`（必填） | 本地图片路径、http(s) URL，或 `data:...;base64` 数据 URL |
| `question` | 针对图片的提问；缺省时整体识别+推理 |
| `provider` | `qwen`（默认）/ `glm` 预设 |
| `model` / `baseUrl` | 覆盖预设模型与端点 |
| `apiKey` | 临时传 Key（会记录到会话） |
| `maxTokens` | 最大输出 token，默认 1024 |

## 配置

在工作区根目录创建 `vision-config.json`：

```json
{"apiKey": "你的Key", "model": "qwen-vl-max", "baseUrl": "https://dashscope.aliyuncs.com/compatible-mode/v1"}
```

## 依赖

- Host 服务：`fs`、`subprocess`（node 子进程执行 OpenAI 兼容请求）、`sandboxPolicy`（可选）
- 首次调用会在工作区写入助手脚本 `.dsh-vision-call.cjs`
