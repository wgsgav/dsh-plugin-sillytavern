return {
  name: 'vision-recognizer',
  inject: ['tools'],
  apply(ctx) {
    const HELPER = String.raw`'use strict';
var fs = require('fs');
function fail(msg) {
  try { process.stdout.write(JSON.stringify({ ok: false, error: String(msg) })); } catch (e) {}
  process.exitCode = 1;
}
function mimeOf(buf) {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 6 && buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return 'image/gif';
  if (buf.length >= 2 && buf[0] === 0x42 && buf[1] === 0x4d) return 'image/bmp';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return 'image/png';
}
async function loadImage(cfg) {
  var buf, mime;
  if (cfg.imageMode === 'file') {
    buf = fs.readFileSync(cfg.imagePath);
    mime = mimeOf(buf);
  } else if (cfg.imageMode === 'b64') {
    var s = String(cfg.image).trim();
    if (/^data:/i.test(s)) {
      var comma = s.indexOf(',');
      var head = s.slice(0, comma);
      var m = /^data:([^;,]+)/i.exec(head);
      mime = m ? m[1] : 'image/png';
      s = s.slice(comma + 1);
      buf = Buffer.from(s.replace(/\s+/g, ''), 'base64');
    } else {
      buf = Buffer.from(s.replace(/\s+/g, ''), 'base64');
      mime = mimeOf(buf);
    }
  } else if (cfg.imageMode === 'url') {
    var resp = await fetch(cfg.image, { signal: AbortSignal.timeout(60000) });
    if (!resp.ok) throw new Error('download failed HTTP ' + resp.status);
    buf = Buffer.from(await resp.arrayBuffer());
    mime = mimeOf(buf);
  } else {
    throw new Error('unknown imageMode ' + cfg.imageMode);
  }
  return 'data:' + mime + ';base64,' + buf.toString('base64');
}
var chunks = [];
process.stdin.on('data', function (c) { chunks.push(c); });
process.stdin.on('end', async function () {
  try {
    var cfg = JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, ''));
    var dataUrl = await loadImage(cfg);
    var body = {
      model: cfg.model,
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: cfg.prompt },
          { type: 'image_url', image_url: { url: dataUrl } },
        ],
      }],
      max_tokens: cfg.maxTokens || 1024,
    };
    var base = String(cfg.baseUrl).replace(/\/+$/, '');
    var url = base + '/chat/completions';
    var resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + cfg.apiKey,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(cfg.timeoutMs || 120000),
    });
    var text = await resp.text();
    var parsed = null;
    try { parsed = JSON.parse(text); } catch (e) {}
    if (!resp.ok) {
      var errMsg = parsed && parsed.error && parsed.error.message ? parsed.error.message : (text.slice(0, 300) || ('HTTP ' + resp.status));
      throw new Error('HTTP ' + resp.status + ': ' + errMsg);
    }
    var choice = parsed && parsed.choices && parsed.choices[0];
    if (!choice || !choice.message) throw new Error('response missing choices[0].message');
    var content = choice.message.content;
    if (typeof content !== 'string') {
      if (Array.isArray(content)) {
        content = content.map(function (p) { return p && typeof p.text === 'string' ? p.text : (typeof p === 'string' ? p : ''); }).join('');
      } else {
        content = String(content == null ? '' : content);
      }
    }
    process.stdout.write(JSON.stringify({
      ok: true,
      content: content,
      finishReason: choice.finish_reason || null,
      usage: parsed.usage || null,
    }));
  } catch (e) {
    fail(e.message);
  }
});
process.stdin.on('error', function (e) { fail('stdin error: ' + e.message); });`;

    let helperPath = null;
    let nodePath = null;
    let cwdPath = null;
    async function ensureHelper(fs, subprocess) {
      if (helperPath && nodePath && cwdPath) return { helperPath: helperPath, nodePath: nodePath, cwd: cwdPath };
      nodePath = await subprocess.resolveExecutable('node');
      const sp = ctx.get('sandboxPolicy');
      let cwd;
      if (sp && typeof sp.workspaceRoot === 'string' && sp.workspaceRoot) {
        cwd = sp.workspaceRoot;
      } else {
        const t = await fs.resolve('.');
        cwd = fs.processPath(t);
      }
      const helperTarget = await fs.resolve('.dsh-vision-call.cjs');
      await fs.writeText(helperTarget, HELPER);
      helperPath = fs.processPath(helperTarget);
      cwdPath = cwd;
      return { helperPath: helperPath, nodePath: nodePath, cwd: cwdPath };
    }

    const PRESETS = {
      qwen: { baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-vl-max' },
      glm: { baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4v-plus' },
    };

    async function readConfig(fs, args) {
      const cfg = { apiKey: null, baseUrl: null, model: null };
      try {
        const t = await fs.resolve('vision-config.json');
        const info = await fs.stat(t);
        if (info) {
          const raw = await fs.readText(t);
          const cleaned = raw.replace(/^\uFEFF/, '').replace(/^\xEF\xBB\xBF/, '');
          const parsed = JSON.parse(cleaned);
          if (parsed && typeof parsed === 'object') {
            if (typeof parsed.apiKey === 'string' && parsed.apiKey) cfg.apiKey = parsed.apiKey;
            if (typeof parsed.baseUrl === 'string' && parsed.baseUrl) cfg.baseUrl = parsed.baseUrl;
            if (typeof parsed.model === 'string' && parsed.model) cfg.model = parsed.model;
          }
        }
      } catch (e) { /* 配置文件不存在或格式错误时忽略 */ }
      const provider = typeof args.provider === 'string' ? args.provider : 'qwen';
      const preset = PRESETS[provider];
      if (preset) {
        if (!cfg.baseUrl) cfg.baseUrl = preset.baseUrl;
        if (!cfg.model) cfg.model = preset.model;
      }
      if (typeof args.apiKey === 'string' && args.apiKey) cfg.apiKey = args.apiKey;
      if (typeof args.baseUrl === 'string' && args.baseUrl) cfg.baseUrl = args.baseUrl;
      if (typeof args.model === 'string' && args.model) cfg.model = args.model;
      return cfg;
    }

    function buildPrompt(question) {
      if (question && String(question).trim()) return String(question).trim();
      return '请详细识别这张图片: 1) 列出图中所有可辨认的元素(物体、人物、文字、按钮、图标、颜色区域等)及其位置关系; 2) 判断图片的类型(截图/UI界面/照片/图表/插画等); 3) 给出整体推理结论。';
    }

    harness.registerTool(ctx, harness.defineTool({
      name: 'pixel_analyze',
      description: '调用多模态视觉模型(通义千问 qwen-vl / 智谱 GLM-4V 等 OpenAI 兼容接口)识别图片内容并进行推理。image 参数可为本地图片路径、http(s) URL, 或 data:...;base64 数据 URL。默认 provider=qwen(通义千问 qwen-vl-max, DashScope OpenAI 兼容模式); provider=glm 切换智谱 GLM-4V。需要 API Key: 推荐在工作区根目录创建 vision-config.json 写入 {"apiKey":"...","model":"...","baseUrl":"..."}, 或用 apiKey 参数临时传入(注意: 参数内容会被记录到会话)。返回视觉模型对图片的识别描述与推理。适用于: 识别截图/UI、读取图中文字、理解照片与图表、回答关于图片内容的问题。',
      parameters: {
        image: { type: 'string', required: true, description: '图片: 本地文件路径、http(s) URL, 或 data:...;base64 数据 URL。' },
        question: { type: 'string', description: '针对图片的提问; 缺省时让模型做整体元素识别与推理。' },
        provider: { type: 'string', enum: ['qwen', 'glm'], description: '视觉模型供应商预设: qwen=通义千问, glm=智谱。默认 qwen。' },
        model: { type: 'string', description: '覆盖预设的模型名, 如 qwen-vl-plus / glm-4v-flash。' },
        baseUrl: { type: 'string', description: '覆盖 API 端点(OpenAI 兼容 base URL, 不含 /chat/completions)。' },
        apiKey: { type: 'string', description: '临时传入 API Key(会被记录到会话); 更推荐工作区根目录 vision-config.json。' },
        maxTokens: { type: 'integer', description: '模型最大输出 token 数, 默认 1024。' },
      },
      timeoutMs: 200000,
      output: {
        schema: { type: 'json' },
        render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
      },
      async execute(args, exec) {
        const fs = ctx.get('fs');
        const subprocess = ctx.get('subprocess');
        if (!fs || !subprocess) throw new Error('当前环境缺少 fs/subprocess 服务');
        const cfg = await readConfig(fs, args);
        if (!cfg.apiKey) throw new Error('缺少 API Key: 请在工作区根目录创建 vision-config.json 写入 {"apiKey":"你的Key"}, 或调用时传 apiKey 参数');
        if (!cfg.baseUrl) throw new Error('缺少 baseUrl');
        if (!cfg.model) throw new Error('缺少 model');
        let imageMode = null, imagePath = null, imageData = null;
        const img = args.image;
        if (typeof img === 'string' && img.indexOf('data:') === 0) {
          imageMode = 'b64'; imageData = img;
        } else if (typeof img === 'string' && /^https?:\/\//i.test(img)) {
          imageMode = 'url'; imageData = img;
        } else {
          imageMode = 'file';
          const target = await fs.resolve(img);
          imagePath = fs.processPath(target);
        }
        const payload = {
          imageMode: imageMode,
          imagePath: imagePath,
          image: imageData,
          apiKey: cfg.apiKey,
          baseUrl: cfg.baseUrl,
          model: cfg.model,
          prompt: buildPrompt(args.question),
          maxTokens: typeof args.maxTokens === 'number' ? Math.max(1, Math.min(8192, Math.floor(args.maxTokens))) : 1024,
          timeoutMs: 150000,
        };
        const helper = await ensureHelper(fs, subprocess);
        const handle = subprocess.spawn({
          argv: [helper.nodePath, helper.helperPath],
          cwd: helper.cwd,
          stdio: {
            stdin: { data: JSON.stringify(payload) },
            stdout: { maxBytes: 4 * 1024 * 1024 },
            stderr: { maxBytes: 256 * 1024 },
          },
          graceMs: 10000,
          signal: exec.signal,
        });
        const outcome = await handle.done;
        const outText = handle.collected.stdout ? handle.collected.stdout.readFrom(0).text : '';
        const errText = handle.collected.stderr ? handle.collected.stderr.readFrom(0).text : '';
        if (outcome.exitCode !== 0) {
          throw new Error('视觉调用失败(exit ' + outcome.exitCode + '): ' + (errText || '未知错误'));
        }
        let parsed;
        try { parsed = JSON.parse(outText); } catch (e) { throw new Error('视觉模型响应解析失败: ' + outText.slice(0, 300)); }
        if (!parsed.ok) throw new Error('视觉识别失败: ' + (parsed.error || '未知错误'));
        return {
          ok: true,
          model: cfg.model,
          baseUrl: cfg.baseUrl,
          question: args.question || null,
          content: parsed.content,
          finishReason: parsed.finishReason,
          usage: parsed.usage,
        };
      },
    }));
  },
};
