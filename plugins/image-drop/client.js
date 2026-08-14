return {
  name: 'image-drop-send',
  apply(ctx) {
    const store = {
      dragging: false,
      counter: 0,
      dragNames: [],
      phase: 'idle',
      message: '',
      sessionId: null,
      config: { autoRecognize: true, showOverlay: true },
    };
    const listeners = [];
    function subscribe(fn) {
      listeners.push(fn);
      return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
    }
    function notify() { for (const fn of listeners.slice()) fn(); }

    function hasFiles(e) {
      if (!e || !e.dataTransfer || !e.dataTransfer.types) return false;
      return Array.from(e.dataTransfer.types).indexOf('Files') >= 0;
    }

    function onDragEnter(e) {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      store.counter += 1;
      store.dragging = true;
      if (e.dataTransfer.files) store.dragNames = Array.from(e.dataTransfer.files).map(function (f) { return f.name; });
      notify();
    }
    function onDragOver(e) {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      if (e.dataTransfer.files) store.dragNames = Array.from(e.dataTransfer.files).map(function (f) { return f.name; });
      notify();
    }
    function onDragLeave(e) {
      if (!hasFiles(e)) return;
      e.stopPropagation();
      store.counter = Math.max(0, store.counter - 1);
      if (store.counter === 0) { store.dragging = false; store.dragNames = []; }
      notify();
    }
    function onWindowDragLeave(e) {
      if (e.relatedTarget === null) { store.counter = 0; store.dragging = false; store.dragNames = []; notify(); }
    }

    function readFileAsDataUrl(file) {
      return new Promise(function (resolve, reject) {
        const reader = new FileReader();
        reader.onload = function () { resolve(reader.result); };
        reader.onerror = function () { reject(new Error('读取文件失败: ' + file.name)); };
        reader.readAsDataURL(file);
      });
    }

    async function handleFiles(files) {
      const list = Array.from(files).slice(0, 5);
      if (list.length === 0) return;
      const sessionId = store.sessionId;
      store.dragging = false;
      store.counter = 0;
      store.dragNames = [];
      store.phase = 'saving';
      store.message = '正在保存并发送…';
      notify();
      try {
        if (!sessionId) throw new Error('当前没有打开的会话, 请先进入一个会话再拖入文件');
        const saved = [];
        for (const file of list) {
          if (file.size > 25 * 1024 * 1024) { saved.push({ name: file.name, path: null, error: '文件过大' }); continue; }
          const dataUrl = await readFileAsDataUrl(file);
          const res = await host.call('save-file', { name: file.name, dataUrl: dataUrl });
          if (res && res.ok) saved.push({ name: res.name || file.name, path: res.path, size: res.size });
          else saved.push({ name: file.name, path: null, error: res && res.error ? res.error : '保存失败' });
        }
        const okItems = saved.filter(function (s) { return s.path; });
        if (okItems.length === 0) throw new Error(saved[0] && saved[0].error ? saved[0].error : '保存失败');
        const images = okItems.filter(function (s) { return /\.(png|jpe?g|gif|bmp|webp)$/i.test(s.name); });
        let text = '用户将文件拖入对话, 已保存到工作区:\n' + okItems.map(function (s) { return '- ' + s.path + ' (' + s.size + ' 字节)'; }).join('\n');
        if (images.length > 0 && store.config.autoRecognize) {
          text += '\n\n请调用 pixel_analyze 工具识别其中的图片内容, 并进行总结与推理。';
        }
        const sessions = ctx.get('sessions');
        const actx = sessions && typeof sessions.scope === 'function' ? sessions.scope(sessionId) : undefined;
        const conv = actx && typeof actx.get === 'function' ? actx.get('conversation') : undefined;
        if (!conv || typeof conv.send !== 'function') throw new Error('找不到会话发送服务');
        await conv.send(text);
        store.phase = 'done';
        store.message = '已发送 ' + okItems.length + ' 个文件, 等待识图…';
        notify();
      } catch (e) {
        store.phase = 'error';
        store.message = e && e.message ? e.message : String(e);
        notify();
      }
    }

    function onDrop(e) {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      handleFiles(e.dataTransfer.files);
    }

    ctx.effect(() => {
      document.addEventListener('dragenter', onDragEnter, true);
      document.addEventListener('dragover', onDragOver, true);
      document.addEventListener('dragleave', onDragLeave, true);
      document.addEventListener('drop', onDrop, true);
      window.addEventListener('dragleave', onWindowDragLeave, true);
      return () => {
        document.removeEventListener('dragenter', onDragEnter, true);
        document.removeEventListener('dragover', onDragOver, true);
        document.removeEventListener('dragleave', onDragLeave, true);
        document.removeEventListener('drop', onDrop, true);
        window.removeEventListener('dragleave', onWindowDragLeave, true);
      };
    });

    function useStore() {
      const [tick, setTick] = React.useState(0);
      React.useEffect(() => subscribe(function () { setTick(function (t) { return t + 1; }); }), []);
      return store;
    }

    function DropOverlay() {
      const s = useStore();
      if (!s.dragging || !s.config.showOverlay) return null;
      return React.createElement('div', { className: 'imgdrop-overlay' },
        React.createElement('div', { className: 'imgdrop-overlay-card' },
          React.createElement('div', { className: 'imgdrop-overlay-icon' }, '🖼'),
          React.createElement('div', { className: 'imgdrop-overlay-title' }, '松开发送'),
        ),
      );
    }

    function SettingsRow(labelText, control) {
      return React.createElement('div', { className: 'imgdrop-settings-row' },
        React.createElement('label', null, labelText),
        control,
      );
    }

    function SettingsPage() {
      const s = useStore();
      const [provider, setProvider] = React.useState('qwen');
      const [model, setModel] = React.useState('');
      const [baseUrl, setBaseUrl] = React.useState('');
      const [apiKey, setApiKey] = React.useState('');
      const [status, setStatus] = React.useState('');
      React.useEffect(() => {
        let alive = true;
        host.call('read-vision-config', {}).then(function (res) {
          if (!alive || !res || !res.ok || !res.config) return;
          const c = res.config;
          if (typeof c.model === 'string') setModel(c.model);
          if (typeof c.baseUrl === 'string') setBaseUrl(c.baseUrl);
          if (typeof c.apiKey === 'string') setApiKey(c.apiKey);
          if (typeof c.baseUrl === 'string' && c.baseUrl.indexOf('dashscope') >= 0) setProvider('qwen');
          else if (typeof c.baseUrl === 'string' && c.baseUrl.indexOf('bigmodel') >= 0) setProvider('glm');
        }).catch(function () {});
        return function () { alive = false; };
      }, []);
      function applyPreset(p) {
        setProvider(p);
        if (p === 'qwen') { setBaseUrl('https://dashscope.aliyuncs.com/compatible-mode/v1'); setModel(function (m) { return m || 'qwen-vl-max'; }); }
        if (p === 'glm') { setBaseUrl('https://open.bigmodel.cn/api/paas/v4'); setModel(function (m) { return m || 'glm-4v-plus'; }); }
      }
      async function save() {
        setStatus('保存中…');
        try {
          const res = await host.call('write-vision-config', { provider: provider, model: model, baseUrl: baseUrl, apiKey: apiKey });
          if (res && res.ok) setStatus('✅ 已保存到工作区 vision-config.json');
          else setStatus('⚠ ' + (res && res.error ? res.error : '保存失败'));
        } catch (e) {
          setStatus('⚠ ' + (e && e.message ? e.message : String(e)));
        }
      }
      return React.createElement('div', { className: 'imgdrop-settings' },
        React.createElement('div', { className: 'imgdrop-settings-title' }, '拖放识图配置'),
        React.createElement('div', { className: 'imgdrop-settings-desc' }, '把图片/文件拖到界面或输入框任意位置即自动保存并发送; 图片由当前会话代理调用 pixel_analyze 视觉模型识图。'),
        React.createElement('div', { className: 'imgdrop-settings-section' }, '视觉识图(保存到 vision-config.json)'),
        SettingsRow('供应商', React.createElement('select', { value: provider, onChange: function (e) { applyPreset(e.target.value); } },
          React.createElement('option', { value: 'qwen' }, '通义千问 qwen-vl'),
          React.createElement('option', { value: 'glm' }, '智谱 GLM-4V'),
        )),
        SettingsRow('模型', React.createElement('input', { type: 'text', value: model, placeholder: 'qwen-vl-max / glm-4v-plus', onChange: function (e) { setModel(e.target.value); } })),
        SettingsRow('接口地址', React.createElement('input', { type: 'text', value: baseUrl, placeholder: 'OpenAI 兼容 base URL(不含 /chat/completions)', onChange: function (e) { setBaseUrl(e.target.value); } })),
        SettingsRow('API Key', React.createElement('input', { type: 'password', value: apiKey, placeholder: 'sk-…', onChange: function (e) { setApiKey(e.target.value); } })),
        React.createElement('div', { className: 'imgdrop-settings-row' },
          React.createElement('button', { onClick: save }, '保存配置'),
          React.createElement('span', { className: 'imgdrop-settings-status' }, status),
        ),
        React.createElement('div', { className: 'imgdrop-settings-section' }, '拖放行为(仅本次会话生效)'),
        SettingsRow('自动识图', React.createElement('input', { type: 'checkbox', checked: s.config.autoRecognize, onChange: function (e) { store.config.autoRecognize = e.target.checked; notify(); } })),
        SettingsRow('拖拽提示浮层', React.createElement('input', { type: 'checkbox', checked: s.config.showOverlay, onChange: function (e) { store.config.showOverlay = e.target.checked; notify(); } })),
        React.createElement('div', { className: 'imgdrop-settings-note' }, '注: 动态插件不持久化行为开关; 视觉配置写入工作区 vision-config.json, 重启后仍有效。'),
      );
    }

    const slots = ctx.get('slots');
    if (slots === undefined) return;
    slots.inject('shell.overlay', () => slots.register({ name: 'shell.overlay', id: 'image-drop-overlay', order: 0 }, () => DropOverlay));
    slots.inject('settings.section', () => slots.register({ name: 'settings.section', id: 'image-drop', order: 25, label: '拖放识图' }, (props) => SettingsPage(props)));

    styles.insert('.imgdrop-overlay { position: fixed; inset: 0; z-index: 99999; display: flex; align-items: center; justify-content: center; background: rgba(10, 14, 20, 0.45); pointer-events: auto; } .imgdrop-overlay-card { border: 2px dashed #4a90e2; border-radius: 14px; background: rgba(20, 26, 36, 0.95); color: #e8eef7; padding: 26px 44px; text-align: center; } .imgdrop-overlay-icon { font-size: 34px; line-height: 1; margin-bottom: 8px; } .imgdrop-overlay-title { font-size: 16px; font-weight: 600; } .imgdrop-settings { padding: 4px 2px; display: flex; flex-direction: column; gap: 12px; max-width: 560px; } .imgdrop-settings-title { font-size: 16px; font-weight: 600; } .imgdrop-settings-desc { font-size: 12px; opacity: 0.72; line-height: 1.6; } .imgdrop-settings-section { font-size: 13px; font-weight: 600; margin-top: 8px; } .imgdrop-settings-row { display: flex; align-items: center; gap: 10px; } .imgdrop-settings-row label { width: 96px; flex: none; font-size: 12px; opacity: 0.8; } .imgdrop-settings-row input, .imgdrop-settings-row select { flex: 1; min-width: 0; padding: 6px 8px; font-size: 13px; border: 1px solid rgba(128, 150, 180, 0.45); border-radius: 6px; background: transparent; color: inherit; } .imgdrop-settings-row button { padding: 7px 16px; font-size: 13px; border: 1px solid #4a90e2; border-radius: 6px; background: rgba(74, 144, 226, 0.15); color: inherit; cursor: pointer; } .imgdrop-settings-status { font-size: 12px; opacity: 0.85; } .imgdrop-settings-note { font-size: 11px; opacity: 0.55; line-height: 1.6; }');
  },
};
