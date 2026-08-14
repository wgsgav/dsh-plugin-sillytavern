return {
  name: 'tavern-mvp-host',
  apply(ctx) {
    const CARDS_FILE = '.dsh-st-cards.json';
    const ACTIVE_FILE = '.dsh-st-active.json';
    const BRANCH_FILE = '.dsh-st-branches.json';

    let cache = {};
    let activeCache = null;
    let cacheLoaded = false;
    let loadPromise = null;

    function base64ToBytes(b64) {
      const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
      const lookup = {};
      for (let i = 0; i < chars.length; i++) lookup[chars[i]] = i;
      const clean = String(b64).replace(/[^A-Za-z0-9+/=]/g, '');
      const out = [];
      let buffer = 0, bits = 0;
      for (let i = 0; i < clean.length; i++) {
        const ch = clean[i];
        if (ch === '=') break;
        buffer = (buffer << 6) | lookup[ch];
        bits += 6;
        if (bits >= 8) {
          bits -= 8;
          out.push((buffer >> bits) & 0xff);
        }
      }
      return new Uint8Array(out);
    }

    async function readJsonFile(fs, path) {
      try {
        const t = await fs.resolve(path);
        const info = await fs.stat(t);
        if (!info) return null;
        const raw = await fs.readText(t);
        return JSON.parse(raw.replace(/^\uFEFF/, ''));
      } catch (e) {
        return null;
      }
    }

    async function writeJsonFile(fs, path, value) {
      const t = await fs.resolve(path);
      await fs.writeText(t, JSON.stringify(value, null, 2));
    }

    function buildPrompt(card) {
      if (!card) return '';
      const lines = [];
      lines.push('【角色扮演模式】你现在扮演以下角色，以该角色的身份和口吻与我对话：');
      if (card.name) lines.push('角色名：' + card.name);
      if (card.description) lines.push('角色描述：' + card.description);
      if (card.personality) lines.push('性格：' + card.personality);
      if (card.scenario) lines.push('当前场景：' + card.scenario);
      if (card.mes_example) lines.push('对话风格示例：' + card.mes_example);
      if (card.first_mes) lines.push('角色开场白（供参考）：' + card.first_mes);
      if (card.system_prompt) lines.push(card.system_prompt);
      lines.push('始终以角色身份回应，不要跳出角色、不要说明你在扮演。');
      return lines.join('\n\n');
    }

    async function loadCache(fs) {
      if (cacheLoaded) return;
      if (loadPromise) return loadPromise;
      loadPromise = (async () => {
        const store = await readJsonFile(fs, CARDS_FILE);
        cache = store && store.cards && typeof store.cards === 'object' ? store.cards : {};
        const active = await readJsonFile(fs, ACTIVE_FILE);
        activeCache = active && typeof active.name === 'string' ? { name: active.name, prompt: '' } : null;
        if (activeCache && cache[activeCache.name]) activeCache.prompt = buildPrompt(cache[activeCache.name]);
        cacheLoaded = true;
      })();
      return loadPromise;
    }

    function extractCharaFromPng(bytes) {
      let pos = 8;
      const found = {};
      while (pos + 8 <= bytes.length) {
        const len = ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
        const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
        const dataStart = pos + 8;
        const dataEnd = dataStart + len;
        if (dataEnd > bytes.length) break;
        if (type === 'tEXt' || type === 'iTXt') {
          let i = dataStart;
          let keyword = '';
          while (i < dataEnd && bytes[i] !== 0) { keyword += String.fromCharCode(bytes[i]); i++; }
          i++;
          let textStart = i;
          if (type === 'iTXt') {
            if (i + 2 > dataEnd) { pos = dataEnd + 4; continue; }
            i += 2;
            while (i < dataEnd && bytes[i] !== 0) i++;
            i++;
            while (i < dataEnd && bytes[i] !== 0) i++;
            i++;
            textStart = i;
          }
          let text = '';
          for (let j = textStart; j < dataEnd; j++) text += String.fromCharCode(bytes[j]);
          if (keyword === 'chara' || keyword === 'ccv3') found[keyword] = text;
        } else if (type === 'IEND') {
          break;
        }
        pos = dataEnd + 4;
      }
      return found.ccv3 || found.chara || null;
    }

    function parseCardBytes(bytes) {
      try {
        const text = new TextDecoder().decode(bytes);
        const trimmed = text.trim().replace(/^\uFEFF/, '');
        if (trimmed.startsWith('{')) {
          const j = JSON.parse(trimmed);
          return j && typeof j === 'object' ? j : null;
        }
      } catch (e) { /* not JSON */ }
      const b64text = extractCharaFromPng(bytes);
      if (!b64text) throw new Error('PNG 中未找到角色卡数据（chara/ccv3 文本块）');
      const clean = b64text.replace(/\s+/g, '');
      const json = atob(clean);
      return JSON.parse(json);
    }

    async function importCard(fs, name, dataUrl) {
      if (!dataUrl || typeof dataUrl !== 'string') throw new Error('缺少角色卡内容');
      const comma = dataUrl.indexOf(',');
      const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
      let card = null;
      try {
        card = JSON.parse(atob(b64.replace(/\s+/g, '')));
      } catch (e) {
        card = parseCardBytes(base64ToBytes(b64));
      }
      if (!card || typeof card !== 'object') throw new Error('无法解析角色卡');
      const cardName = (card.name && String(card.name).trim()) || (typeof name === 'string' && name ? name.replace(/\.(png|json)$/i, '') : '未命名角色');
      await loadCache(fs);
      cache[cardName] = card;
      await writeJsonFile(fs, CARDS_FILE, { version: 1, cards: cache });
      return cardName;
    }

    async function readBranches(fs) {
      const store = await readJsonFile(fs, BRANCH_FILE);
      return store && Array.isArray(store.branches) ? store.branches : [];
    }

    harness.handle('st-list-cards', async () => {
      const fs = ctx.get('fs');
      if (!fs) return { ok: false, error: '缺少 fs 服务' };
      await loadCache(fs);
      const cards = Object.keys(cache).map(function (n) {
        const c = cache[n];
        return { name: n, description: (c && typeof c.description === 'string') ? c.description : '', active: !!(activeCache && activeCache.name === n) };
      });
      return { ok: true, cards: cards };
    });

    harness.handle('st-import-card', async (args) => {
      const fs = ctx.get('fs');
      if (!fs) return { ok: false, error: '缺少 fs 服务' };
      try {
        const name = await importCard(fs, args && args.name, args && args.dataUrl);
        return { ok: true, name: name };
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) };
      }
    });

    harness.handle('st-activate', async (args) => {
      const fs = ctx.get('fs');
      if (!fs) return { ok: false, error: '缺少 fs 服务' };
      try {
        await loadCache(fs);
        const name = args && typeof args.name === 'string' ? args.name : '';
        if (!cache[name]) return { ok: false, error: '角色不存在：' + name };
        await writeJsonFile(fs, ACTIVE_FILE, { name: name });
        activeCache = { name: name, prompt: buildPrompt(cache[name]) };
        return { ok: true, name: name };
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) };
      }
    });

    harness.handle('st-get-active', async () => {
      const fs = ctx.get('fs');
      if (!fs) return { ok: false, error: '缺少 fs 服务' };
      await loadCache(fs);
      return { ok: true, name: activeCache ? activeCache.name : null };
    });

    harness.handle('st-delete-card', async (args) => {
      const fs = ctx.get('fs');
      if (!fs) return { ok: false, error: '缺少 fs 服务' };
      try {
        await loadCache(fs);
        const name = args && typeof args.name === 'string' ? args.name : '';
        if (!cache[name]) return { ok: false, error: '角色不存在：' + name };
        delete cache[name];
        await writeJsonFile(fs, CARDS_FILE, { version: 1, cards: cache });
        if (activeCache && activeCache.name === name) {
          activeCache = null;
          await writeJsonFile(fs, ACTIVE_FILE, { name: '' });
        }
        return { ok: true };
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) };
      }
    });

    harness.handle('st-branch-add', async (args) => {
      const fs = ctx.get('fs');
      if (!fs) return { ok: false, error: '缺少 fs 服务' };
      try {
        const branches = await readBranches(fs);
        branches.unshift({
          parentId: args && args.parentId ? String(args.parentId) : '',
          childId: args && args.childId ? String(args.childId) : '',
          label: args && args.label ? String(args.label) : '分支',
          atSeq: typeof args.atSeq === 'number' ? args.atSeq : null,
          time: new Date().toISOString().slice(5, 16).replace('T', ' '),
        });
        await writeJsonFile(fs, BRANCH_FILE, { version: 1, branches: branches.slice(0, 100) });
        return { ok: true };
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) };
      }
    });

    harness.handle('st-branch-list', async () => {
      const fs = ctx.get('fs');
      if (!fs) return { ok: false, error: '缺少 fs 服务' };
      try {
        const branches = await readBranches(fs);
        return { ok: true, branches: branches };
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) };
      }
    });

    const sysp = ctx.get('systemPrompt');
    if (sysp && typeof sysp.section === 'function') {
      sysp.section({
        name: 'tavern:character',
        order: 90,
        text: function () {
          return activeCache && activeCache.prompt ? activeCache.prompt : '';
        },
      });
      const fs = ctx.get('fs');
      if (fs) loadCache(fs).catch(function () {});
    }
  },
};
