return {
  name: 'image-drop-host',
  apply(ctx) {
    const SAVE_HELPER = String.raw`'use strict';
var fs = require('fs');
var path = require('path');
function fail(msg) {
  try { process.stdout.write(JSON.stringify({ ok: false, error: String(msg) })); } catch (e) {}
  process.exitCode = 1;
}
var dir = process.argv[2];
var name = process.argv[3];
var chunks = [];
process.stdin.on('data', function (c) { chunks.push(c); });
process.stdin.on('end', function () {
  try {
    var s = Buffer.concat(chunks).toString('utf8');
    var comma = s.indexOf(',');
    var b64 = comma >= 0 ? s.slice(comma + 1) : s;
    var data = Buffer.from(b64.replace(/\s+/g, ''), 'base64');
    var base = path.basename(String(name || '').replace(/[\\/:*?"<>|]/g, '_').trim());
    if (!base || base === '.' || base === '..') base = 'dropped-file';
    var candidate = path.join(dir, base);
    var n = 1;
    while (fs.existsSync(candidate)) {
      var ext = path.extname(base);
      var stem = path.basename(base, ext);
      candidate = path.join(dir, stem + '-' + n + ext);
      n += 1;
    }
    fs.writeFileSync(candidate, data);
    process.stdout.write(JSON.stringify({ ok: true, path: candidate, name: path.basename(candidate), size: data.length }));
  } catch (e) {
    fail(e.message);
  }
});
process.stdin.on('error', function (e) { fail('stdin error: ' + e.message); });`;

    const PRESETS = {
      qwen: { baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-vl-max' },
      glm: { baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4v-plus' },
    };

    let nodePath = null;
    let helperPath = null;
    let wsRoot = null;

    async function workspaceRoot(fs) {
      if (wsRoot) return wsRoot;
      const sp = ctx.get('sandboxPolicy');
      if (sp && typeof sp.workspaceRoot === 'string' && sp.workspaceRoot) {
        wsRoot = sp.workspaceRoot;
      } else {
        const t = await fs.resolve('.');
        wsRoot = fs.processPath(t);
      }
      return wsRoot;
    }

    async function ensureSaveHelper(fs, subprocess) {
      if (nodePath && helperPath) return { nodePath: nodePath, helperPath: helperPath };
      nodePath = await subprocess.resolveExecutable('node');
      const target = await fs.resolve('.dsh-save-file.cjs');
      await fs.writeText(target, SAVE_HELPER);
      helperPath = fs.processPath(target);
      return { nodePath: nodePath, helperPath: helperPath };
    }

    async function readVisionConfig(fs) {
      try {
        const t = await fs.resolve('vision-config.json');
        const info = await fs.stat(t);
        if (!info) return {};
        const raw = await fs.readText(t);
        const cleaned = raw.replace(/^\uFEFF/, '');
        const parsed = JSON.parse(cleaned);
        return parsed && typeof parsed === 'object' ? parsed : {};
      } catch (e) {
        return {};
      }
    }

    harness.handle('save-file', async (args) => {
      const fs = ctx.get('fs');
      const subprocess = ctx.get('subprocess');
      if (!fs || !subprocess) return { ok: false, error: '当前环境缺少 fs/subprocess 服务' };
      try {
        if (!args || typeof args.dataUrl !== 'string' || args.dataUrl.length < 22) return { ok: false, error: '无效的文件内容' };
        if (args.dataUrl.length > 36 * 1024 * 1024) return { ok: false, error: '文件过大(最大约 25MB)' };
        const name = typeof args.name === 'string' && args.name ? args.name : 'dropped-file';
        const root = await workspaceRoot(fs);
        const helper = await ensureSaveHelper(fs, subprocess);
        const handle = subprocess.spawn({
          argv: [helper.nodePath, helper.helperPath, root, name],
          cwd: root,
          stdio: {
            stdin: { data: args.dataUrl },
            stdout: { maxBytes: 64 * 1024 },
            stderr: { maxBytes: 64 * 1024 },
          },
          graceMs: 10000,
        });
        const outcome = await handle.done;
        const outText = handle.collected.stdout ? handle.collected.stdout.readFrom(0).text : '';
        const errText = handle.collected.stderr ? handle.collected.stderr.readFrom(0).text : '';
        if (outcome.exitCode !== 0) return { ok: false, error: '保存失败: ' + (errText || ('exit ' + outcome.exitCode)) };
        let parsed;
        try { parsed = JSON.parse(outText); } catch (e) { return { ok: false, error: '保存输出解析失败' }; }
        if (!parsed.ok) return { ok: false, error: parsed.error || '保存失败' };
        let display = parsed.path;
        if (typeof parsed.path === 'string' && parsed.path.indexOf(root) === 0) {
          display = parsed.path.slice(root.length).replace(/^[\\/]+/, '');
        }
        return { ok: true, path: display, name: parsed.name, size: parsed.size };
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) };
      }
    });

    harness.handle('read-vision-config', async () => {
      const fs = ctx.get('fs');
      if (!fs) return { ok: false, error: '当前环境缺少 fs 服务' };
      try {
        const cfg = await readVisionConfig(fs);
        return {
          ok: true,
          config: {
            apiKey: typeof cfg.apiKey === 'string' ? cfg.apiKey : '',
            model: typeof cfg.model === 'string' ? cfg.model : '',
            baseUrl: typeof cfg.baseUrl === 'string' ? cfg.baseUrl : '',
          },
        };
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) };
      }
    });

    harness.handle('write-vision-config', async (args) => {
      const fs = ctx.get('fs');
      if (!fs) return { ok: false, error: '当前环境缺少 fs 服务' };
      try {
        if (!args || typeof args !== 'object') return { ok: false, error: '无效的配置参数' };
        const provider = typeof args.provider === 'string' ? args.provider : '';
        let model = typeof args.model === 'string' ? args.model.trim() : '';
        let baseUrl = typeof args.baseUrl === 'string' ? args.baseUrl.trim() : '';
        const apiKey = typeof args.apiKey === 'string' ? args.apiKey.trim() : '';
        const preset = PRESETS[provider];
        if (!baseUrl && preset) baseUrl = preset.baseUrl;
        if (!model && preset) model = preset.model;
        const existing = await readVisionConfig(fs);
        const next = {};
        if (existing && typeof existing === 'object') {
          for (const k of Object.keys(existing)) next[k] = existing[k];
        }
        next.baseUrl = baseUrl;
        next.model = model;
        if (apiKey) next.apiKey = apiKey;
        else if (next.apiKey === undefined) next.apiKey = '';
        const target = await fs.resolve('vision-config.json');
        await fs.writeText(target, JSON.stringify(next, null, 2));
        return { ok: true };
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) };
      }
    });
  },
};
