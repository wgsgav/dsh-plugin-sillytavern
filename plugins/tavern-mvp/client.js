return {
  name: 'tavern-mvp',
  apply(ctx) {
    function TavernView(props) {
      const snap = props.useSession(function (s) { return s; });
      const [active, setActive] = React.useState(null);
      React.useEffect(() => {
        let alive = true;
        host.call('st-get-active', {}).then(function (res) {
          if (alive && res && res.ok) setActive(res.name);
        }).catch(function () {});
        return function () { alive = false; };
      }, []);
      const rows = [];
      if (snap && snap.chat && snap.chat.order) {
        for (const key of snap.chat.order) {
          const node = snap.chat.nodes.get(key);
          if (!node || !node.data) continue;
          if (node.kind === 'user') {
            const text = textOfBlocks(node.data.content);
            if (text) rows.push({ role: 'user', text: text });
          } else if (node.kind === 'assistant-step') {
            const text = textOfBlocks(node.data.blocks);
            if (text) rows.push({ role: 'assistant', text: text });
          }
        }
      }
      return React.createElement('div', { className: 'tavern-view' },
        React.createElement('div', { className: 'tavern-header' },
          React.createElement('div', { className: 'tavern-avatar' }, active ? active.slice(0, 1) : '✦'),
          React.createElement('div', { className: 'tavern-name' }, active || '未选择角色'),
        ),
        React.createElement('div', { className: 'tavern-scroll' },
          rows.length === 0
            ? React.createElement('div', { className: 'tavern-empty' }, '开始和角色对话吧 — 在 设置 → 角色卡 导入并激活角色')
            : rows.map(function (r, i) {
                return React.createElement('div', { key: i, className: 'tavern-row tavern-' + r.role },
                  React.createElement('div', { className: 'tavern-name-tag' }, r.role === 'user' ? '你' : (active || '角色')),
                  React.createElement('div', { className: 'tavern-bubble' }, r.text),
                );
              }),
        ),
      );
    }

    function textOfBlocks(blocks) {
      if (!blocks) return '';
      const parts = [];
      for (const b of blocks) {
        if (!b) continue;
        if (typeof b.text === 'string' && (b.type === 'text' || b.kind === 'text')) parts.push(b.text);
      }
      return parts.join('\n').trim();
    }

    function CardSettings(props) {
      const [cards, setCards] = React.useState([]);
      const [status, setStatus] = React.useState('');
      const [busy, setBusy] = React.useState(false);
      function refresh() {
        host.call('st-list-cards', {}).then(function (res) {
          if (res && res.ok) setCards(res.cards || []);
        }).catch(function () {});
      }
      React.useEffect(refresh, []);
      function pickFile() {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.png,.json,image/png,application/json';
        input.onchange = function () {
          const file = input.files && input.files[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = function () {
            setBusy(true);
            setStatus('导入中…');
            host.call('st-import-card', { name: file.name, dataUrl: reader.result }).then(function (res) {
              setBusy(false);
              if (res && res.ok) { setStatus('✅ 已导入角色: ' + res.name); refresh(); }
              else setStatus('⚠ ' + (res && res.error ? res.error : '导入失败'));
            }).catch(function (e) {
              setBusy(false);
              setStatus('⚠ ' + (e && e.message ? e.message : String(e)));
            });
          };
          reader.onerror = function () { setStatus('⚠ 读取文件失败'); setBusy(false); };
          reader.readAsDataURL(file);
        };
        input.click();
      }
      function activate(name) {
        setStatus('切换中…');
        host.call('st-activate', { name: name }).then(function (res) {
          if (res && res.ok) { setStatus('✅ 已激活角色: ' + name); refresh(); }
          else setStatus('⚠ ' + (res && res.error ? res.error : '激活失败'));
        }).catch(function (e) { setStatus('⚠ ' + (e && e.message ? e.message : String(e))); });
      }
      function remove(name) {
        host.call('st-delete-card', { name: name }).then(function (res) {
          if (res && res.ok) { setStatus('🗑 已删除: ' + name); refresh(); }
          else setStatus('⚠ ' + (res && res.error ? res.error : '删除失败'));
        }).catch(function (e) { setStatus('⚠ ' + (e && e.message ? e.message : String(e))); });
      }
      return React.createElement('div', { className: 'tavern-settings' },
        React.createElement('div', { className: 'tavern-settings-title' }, '角色卡管理'),
        React.createElement('div', { className: 'tavern-settings-desc' }, '导入 SillyTavern 角色卡(PNG v2/v3 或 JSON)，激活后角色设定会注入系统提示词；在会话页切换到「酒馆」视图对话。'),
        React.createElement('div', { className: 'tavern-settings-row' },
          React.createElement('button', { onClick: pickFile, disabled: busy }, busy ? '导入中…' : '📥 导入角色卡'),
          React.createElement('span', { className: 'tavern-settings-status' }, status),
        ),
        cards.length === 0
          ? React.createElement('div', { className: 'tavern-settings-empty' }, '还没有角色卡')
          : cards.map(function (c) {
              return React.createElement('div', { key: c.name, className: 'tavern-card-row' },
                React.createElement('div', { className: 'tavern-card-info' },
                  React.createElement('div', { className: 'tavern-card-name' }, c.name + (c.active ? ' (当前)' : '')),
                  React.createElement('div', { className: 'tavern-card-desc' }, (c.description || '').slice(0, 120)),
                ),
                React.createElement('div', { className: 'tavern-card-actions' },
                  !c.active ? React.createElement('button', { onClick: function () { activate(c.name); } }, '激活') : null,
                  React.createElement('button', { onClick: function () { remove(c.name); } }, '删除'),
                ),
              );
            }),
      );
    }

    const slots = ctx.get('slots');
    if (slots === undefined) return;
    slots.inject('settings.section', () => slots.register({ name: 'settings.section', id: 'tavern-cards', order: 24, label: '角色卡' }, (props) => CardSettings(props)));
    slots.inject('conversation.view', () => slots.register({ name: 'conversation.view', id: 'tavern', order: 20, label: '酒馆' }, (props) => TavernView(props)));

    styles.insert('.tavern-view { display: flex; flex-direction: column; height: 100%; min-height: 0; } .tavern-header { display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-bottom: 1px solid rgba(128, 150, 180, 0.25); } .tavern-avatar { width: 34px; height: 34px; border-radius: 50%; background: rgba(74, 144, 226, 0.25); color: #cfe3ff; display: flex; align-items: center; justify-content: center; font-size: 16px; font-weight: 600; } .tavern-name { font-size: 15px; font-weight: 600; } .tavern-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 16px; display: flex; flex-direction: column; gap: 14px; } .tavern-row { display: flex; flex-direction: column; gap: 4px; max-width: 82%; } .tavern-user { align-self: flex-end; align-items: flex-end; } .tavern-assistant { align-self: flex-start; } .tavern-name-tag { font-size: 11px; opacity: 0.6; padding: 0 4px; } .tavern-bubble { border-radius: 12px; padding: 10px 14px; font-size: 13.5px; line-height: 1.65; white-space: pre-wrap; word-break: break-word; } .tavern-user .tavern-bubble { background: rgba(74, 144, 226, 0.22); color: inherit; } .tavern-assistant .tavern-bubble { background: rgba(128, 150, 180, 0.14); color: inherit; } .tavern-empty { text-align: center; opacity: 0.6; font-size: 13px; padding: 40px 0; } .tavern-settings { padding: 4px 2px; display: flex; flex-direction: column; gap: 12px; max-width: 640px; } .tavern-settings-title { font-size: 16px; font-weight: 600; } .tavern-settings-desc { font-size: 12px; opacity: 0.72; line-height: 1.6; } .tavern-settings-row { display: flex; align-items: center; gap: 10px; } .tavern-settings-row button, .tavern-card-actions button { padding: 6px 14px; font-size: 13px; border: 1px solid #4a90e2; border-radius: 6px; background: rgba(74, 144, 226, 0.15); color: inherit; cursor: pointer; } .tavern-settings-status { font-size: 12px; opacity: 0.85; } .tavern-settings-empty { font-size: 12px; opacity: 0.55; } .tavern-card-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; border: 1px solid rgba(128, 150, 180, 0.3); border-radius: 8px; padding: 10px 12px; } .tavern-card-info { min-width: 0; flex: 1; } .tavern-card-name { font-size: 13px; font-weight: 600; } .tavern-card-desc { font-size: 12px; opacity: 0.65; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .tavern-card-actions { display: flex; gap: 6px; flex: none; }');
  },
};
