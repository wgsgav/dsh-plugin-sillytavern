return {
  name: 'tavern-mvp',
  apply(ctx) {
    const store = {
      open: false,
      cards: [],
      activeCard: null,
      branches: [],
      status: '',
      busy: false,
    };
    const listeners = [];
    function subscribe(fn) { listeners.push(fn); return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); }; }
    function notify() { for (const fn of listeners.slice()) fn(); }
    function useStore() {
      const [tick, setTick] = React.useState(0);
      React.useEffect(() => subscribe(function () { setTick(function (t) { return t + 1; }); }), []);
      return store;
    }

    function refreshCards() {
      host.call('st-list-cards', {}).then(function (res) {
        if (res && res.ok) store.cards = res.cards || [];
        notify();
      }).catch(function () {});
      host.call('st-get-active', {}).then(function (res) {
        if (res && res.ok) store.activeCard = res.name;
        notify();
      }).catch(function () {});
      host.call('st-branch-list', {}).then(function (res) {
        if (res && res.ok) store.branches = res.branches || [];
        notify();
      }).catch(function () {});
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

    function buildRows(snap) {
      const rows = [];
      if (!snap || !snap.chat || !snap.chat.order) return rows;
      for (const key of snap.chat.order) {
        const node = snap.chat.nodes.get(key);
        if (!node || !node.data) continue;
        if (node.kind === 'user') {
          const text = textOfBlocks(node.data.content);
          if (text) rows.push({ role: 'user', text: text, seq: node.data.seq });
        } else if (node.kind === 'assistant-step') {
          const text = textOfBlocks(node.data.blocks);
          if (text) rows.push({ role: 'assistant', text: text, seq: node.data.seq, turn: node.data.turn });
        }
      }
      return rows;
    }

    function useBindingSnapshot(props, sessionId) {
      const [tick, setTick] = React.useState(0);
      React.useEffect(() => {
        if (!sessionId) return undefined;
        const sessions = ctx.get('sessions');
        const binding = sessions && typeof sessions.binding === 'function' ? sessions.binding(sessionId) : undefined;
        if (!binding || !binding.session || typeof binding.session.subscribe !== 'function') return undefined;
        return binding.session.subscribe(function () { setTick(function (t) { return t + 1; }); });
      }, [sessionId]);
      if (!sessionId) return null;
      const sessions = ctx.get('sessions');
      const binding = sessions && typeof sessions.binding === 'function' ? sessions.binding(sessionId) : undefined;
      if (!binding || !binding.session || typeof binding.session.getSnapshot !== 'function') return null;
      return binding.session.getSnapshot();
    }

    function forkSwitch(sessionId, boundarySeq, label, resendText) {
      const sessions = ctx.get('sessions');
      if (!sessions || typeof sessions.fork !== 'function') return Promise.reject(new Error('缺少会话 fork 能力'));
      return sessions.fork({ sessionId: sessionId, atSeq: boundarySeq, increaseTitle: true })
        .then(function (childId) {
          sessions.open(childId);
          host.call('st-branch-add', { parentId: sessionId, childId: childId, label: label, atSeq: boundarySeq }).catch(function () {});
          if (resendText) {
            return sendInSession(childId, resendText).catch(function (e) {
              console.error('tavern re-roll send failed:', e);
            }).then(function () { return childId; });
          }
          return childId;
        });
    }

    function sendInSession(sessionId, text) {
      const sessions = ctx.get('sessions');
      const timer = ctx.get('timer');
      let attempts = 0;
      function trySend() {
        const actx = sessions && typeof sessions.scope === 'function' ? sessions.scope(sessionId) : undefined;
        const conv = actx && typeof actx.get === 'function' ? actx.get('conversation') : undefined;
        if (conv && typeof conv.send === 'function') return conv.send(text);
        attempts += 1;
        if (attempts > 30) return Promise.reject(new Error('新会话未就绪'));
        const wait = timer && typeof timer.timeout === 'function' ? timer.timeout(500) : new Promise(function (r) { r(); });
        return wait.then(trySend);
      }
      return trySend();
    }

    function doReRoll(sessionId, snap) {
      const rows = buildRows(snap);
      const userRows = rows.filter(function (r) { return r.role === 'user'; });
      const lastUser = userRows[userRows.length - 1];
      if (!lastUser) return Promise.reject(new Error('没有可重roll的对话'));
      const turnEnds = snap && snap.turnEnds ? snap.turnEnds : null;
      let lastTurn = 0;
      if (turnEnds) {
        for (const t of turnEnds.keys()) if (typeof t === 'number' && t > lastTurn) lastTurn = t;
      }
      if (lastTurn >= 2 && turnEnds && turnEnds.has(lastTurn - 1)) {
        return forkSwitch(sessionId, turnEnds.get(lastTurn - 1), '重roll', lastUser.text);
      }
      // 只有一轮: 直接再次发送同一段话(模型会重新生成)
      return sendInSession(sessionId, lastUser.text);
    }

    function doBranch(sessionId, seq, label) {
      return forkSwitch(sessionId, seq, label || '分支', null);
    }

    function TavernButton(props) {
      const s = useStore();
      const wide = props && props.wide;
      return React.createElement('button', {
        className: 'tavern-toggle',
        title: '打开酒馆',
        onClick: function () { store.open = !store.open; if (store.open) refreshCards(); notify(); },
      }, wide ? '🍺 酒馆' : '🍺');
    }

    function CardPanel(props) {
      const s = useStore();
      function importCard() {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.png,.json,image/png,application/json';
        input.onchange = function () {
          const file = input.files && input.files[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = function () {
            store.busy = true; store.status = '导入中…'; notify();
            host.call('st-import-card', { name: file.name, dataUrl: reader.result }).then(function (res) {
              store.busy = false;
              if (res && res.ok) { store.status = '✅ 已导入: ' + res.name; refreshCards(); }
              else store.status = '⚠ ' + (res && res.error ? res.error : '导入失败');
              notify();
            }).catch(function (e) { store.busy = false; store.status = '⚠ ' + (e && e.message ? e.message : String(e)); notify(); });
          };
          reader.onerror = function () { store.status = '⚠ 读取文件失败'; store.busy = false; notify(); };
          reader.readAsDataURL(file);
        };
        input.click();
      }
      function activate(name) {
        store.status = '切换中…'; notify();
        host.call('st-activate', { name: name }).then(function (res) {
          if (res && res.ok) { store.status = '✅ 已选择角色: ' + name; store.activeCard = name; refreshCards(); }
          else store.status = '⚠ ' + (res && res.error ? res.error : '激活失败');
          notify();
        }).catch(function (e) { store.status = '⚠ ' + (e && e.message ? e.message : String(e)); notify(); });
      }
      return React.createElement('div', { className: 'tavern-side' },
        React.createElement('div', { className: 'tavern-side-title' }, '角色卡'),
        React.createElement('button', { className: 'tavern-import', onClick: importCard, disabled: s.busy }, s.busy ? '导入中…' : '📥 导入角色卡'),
        s.cards.length === 0
          ? React.createElement('div', { className: 'tavern-side-empty' }, '还没有角色卡')
          : s.cards.map(function (c) {
              const active = c.name === s.activeCard;
              return React.createElement('div', {
                key: c.name,
                className: 'tavern-card' + (active ? ' tavern-card-active' : ''),
                onClick: function () { activate(c.name); },
                title: (c.description || '').slice(0, 80),
              },
                React.createElement('div', { className: 'tavern-card-avatar' }, (c.name || '?').slice(0, 1)),
                React.createElement('div', { className: 'tavern-card-meta' },
                  React.createElement('div', { className: 'tavern-card-title' }, c.name),
                  React.createElement('div', { className: 'tavern-card-sub' }, active ? '游玩中' : '点击选择'),
                ),
              );
            }),
        React.createElement('div', { className: 'tavern-side-title tavern-side-title-gap' }, '分支'),
        s.branches.length === 0
          ? React.createElement('div', { className: 'tavern-side-empty' }, '暂无分支')
          : s.branches.slice(0, 30).map(function (b, i) {
              return React.createElement('div', {
                key: b.childId + '-' + i,
                className: 'tavern-branch',
                title: '点击回到该分支',
                onClick: function () { const sessions = ctx.get('sessions'); if (sessions && sessions.open) sessions.open(b.childId); },
              }, '↪ ' + (b.label || '分支') + ' ' + (b.time || ''));
            }),
        React.createElement('div', { className: 'tavern-side-status' }, s.status),
      );
    }

    function TavernPanel(props) {
      const s = useStore();
      const sessionId = props.useSessions(function (st) { return st && st.current; });
      const snap = useBindingSnapshot(props, sessionId);
      const [draft, setDraft] = React.useState('');
      React.useEffect(() => { if (s.open) refreshCards(); }, [s.open]);
      if (!s.open) return null;
      const rows = buildRows(snap);
      const isLast = function (i) { return i === rows.length - 1; };
      function sendDraft() {
        const text = draft.trim();
        if (!text || !sessionId) return;
        setDraft('');
        sendInSession(sessionId, text).catch(function (e) {
          store.status = '⚠ ' + (e && e.message ? e.message : String(e));
          notify();
        });
      }
      return React.createElement('div', { className: 'tavern-overlay' },
        React.createElement('div', { className: 'tavern-window' },
          React.createElement('div', { className: 'tavern-topbar' },
            React.createElement('div', { className: 'tavern-topbar-title' }, '🍺 酒馆 — ' + (s.activeCard || '未选择角色')),
            React.createElement('button', { className: 'tavern-close', onClick: function () { store.open = false; notify(); } }, '✕ 关闭'),
          ),
          React.createElement('div', { className: 'tavern-body' },
            React.createElement(CardPanel, null),
            React.createElement('div', { className: 'tavern-main' },
              React.createElement('div', { className: 'tavern-chat' },
                rows.length === 0
                  ? React.createElement('div', { className: 'tavern-empty' }, s.activeCard ? '和 ' + s.activeCard + ' 开始对话吧' : '先在左侧导入并选择角色卡')
                  : rows.map(function (r, i) {
                      return React.createElement('div', { key: i, className: 'tavern-row tavern-' + r.role },
                        React.createElement('div', { className: 'tavern-name-tag' }, r.role === 'user' ? '你' : (s.activeCard || '角色')),
                        React.createElement('div', { className: 'tavern-bubble' }, r.text),
                        r.role === 'assistant' ? React.createElement('div', { className: 'tavern-actions' },
                          React.createElement('button', { title: '从这条回复处开一个分支并切换过去(原会话保留在分支列表)', onClick: function () { doBranch(sessionId, r.seq, '分支').catch(function (e) { store.status = '⚠ ' + (e && e.message ? e.message : String(e)); notify(); }); } }, '分支到这里'),
                          isLast(i) ? React.createElement('button', { title: '重新生成最后这段剧情', onClick: function () { doReRoll(sessionId, snap).catch(function (e) { store.status = '⚠ ' + (e && e.message ? e.message : String(e)); notify(); }); } }, '🎲 重roll') : null,
                        ) : null,
                      );
                    }),
              ),
              React.createElement('div', { className: 'tavern-inputbar' },
                React.createElement('textarea', {
                  className: 'tavern-input',
                  value: draft,
                  placeholder: sessionId ? '输入内容, 回车发送…' : '请先在左侧打开一个会话(主界面选择一个会话)',
                  rows: 2,
                  onChange: function (e) { setDraft(e.target.value); },
                  onKeyDown: function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendDraft(); } },
                }),
                React.createElement('button', { className: 'tavern-send', onClick: sendDraft, disabled: !draft.trim() }, '发送'),
              ),
            ),
          ),
        ),
      );
    }

    const slots = ctx.get('slots');
    if (slots === undefined) return;
    slots.inject('sidebar.footer.action', () => slots.register({ name: 'sidebar.footer.action', id: 'tavern-open', order: 5, label: '酒馆' }, (props) => TavernButton(props)));
    slots.inject('shell.overlay', () => slots.register({ name: 'shell.overlay', id: 'tavern-panel', order: 10 }, (props) => TavernPanel(props)));

    styles.insert('.tavern-toggle { background: none; border: none; color: inherit; opacity: 0.85; cursor: pointer; font-size: 13px; padding: 4px 8px; border-radius: 6px; } .tavern-toggle:hover { opacity: 1; background: rgba(128, 150, 180, 0.15); } .tavern-overlay { position: fixed; inset: 0; z-index: 99990; background: rgba(8, 11, 16, 0.72); display: flex; align-items: center; justify-content: center; pointer-events: auto; } .tavern-window { width: min(1100px, 94vw); height: min(720px, 92vh); background: #141a24; border: 1px solid rgba(128, 150, 180, 0.35); border-radius: 12px; display: flex; flex-direction: column; overflow: hidden; color: #dfe7f2; } .tavern-topbar { display: flex; align-items: center; justify-content: space-between; padding: 10px 14px; border-bottom: 1px solid rgba(128, 150, 180, 0.25); } .tavern-topbar-title { font-size: 15px; font-weight: 600; } .tavern-close { background: none; border: 1px solid rgba(128, 150, 180, 0.4); color: inherit; border-radius: 6px; padding: 4px 12px; cursor: pointer; font-size: 12px; } .tavern-body { flex: 1; min-height: 0; display: flex; } .tavern-side { width: 230px; flex: none; border-right: 1px solid rgba(128, 150, 180, 0.2); overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 8px; } .tavern-side-title { font-size: 12px; font-weight: 700; opacity: 0.75; } .tavern-side-title-gap { margin-top: 10px; } .tavern-import { padding: 7px 10px; font-size: 13px; border: 1px solid #4a90e2; border-radius: 6px; background: rgba(74, 144, 226, 0.15); color: inherit; cursor: pointer; } .tavern-side-empty { font-size: 12px; opacity: 0.5; padding: 4px 2px; } .tavern-card { display: flex; gap: 8px; align-items: center; padding: 7px 8px; border: 1px solid rgba(128, 150, 180, 0.25); border-radius: 8px; cursor: pointer; } .tavern-card:hover { background: rgba(128, 150, 180, 0.1); } .tavern-card-active { border-color: #4a90e2; background: rgba(74, 144, 226, 0.14); } .tavern-card-avatar { width: 30px; height: 30px; border-radius: 50%; background: rgba(74, 144, 226, 0.3); display: flex; align-items: center; justify-content: center; font-weight: 700; flex: none; } .tavern-card-meta { min-width: 0; } .tavern-card-title { font-size: 13px; font-weight: 600; } .tavern-card-sub { font-size: 11px; opacity: 0.6; } .tavern-branch { font-size: 12px; padding: 6px 8px; border-radius: 6px; cursor: pointer; opacity: 0.85; } .tavern-branch:hover { background: rgba(128, 150, 180, 0.12); opacity: 1; } .tavern-side-status { font-size: 11px; opacity: 0.7; margin-top: auto; line-height: 1.5; } .tavern-main { flex: 1; min-width: 0; display: flex; flex-direction: column; } .tavern-chat { flex: 1; min-height: 0; overflow-y: auto; padding: 14px; display: flex; flex-direction: column; gap: 12px; } .tavern-row { display: flex; flex-direction: column; gap: 4px; max-width: 80%; } .tavern-user { align-self: flex-end; align-items: flex-end; } .tavern-assistant { align-self: flex-start; } .tavern-name-tag { font-size: 11px; opacity: 0.6; padding: 0 4px; } .tavern-bubble { border-radius: 12px; padding: 9px 13px; font-size: 13.5px; line-height: 1.65; white-space: pre-wrap; word-break: break-word; } .tavern-user .tavern-bubble { background: rgba(74, 144, 226, 0.25); } .tavern-assistant .tavern-bubble { background: rgba(128, 150, 180, 0.16); } .tavern-actions { display: flex; gap: 6px; padding: 0 4px; } .tavern-actions button { background: none; border: 1px solid rgba(128, 150, 180, 0.4); color: inherit; opacity: 0.8; border-radius: 6px; font-size: 11px; padding: 2px 8px; cursor: pointer; } .tavern-actions button:hover { opacity: 1; background: rgba(128, 150, 180, 0.12); } .tavern-empty { text-align: center; opacity: 0.6; font-size: 13px; padding: 40px 0; } .tavern-inputbar { display: flex; gap: 8px; padding: 10px 14px; border-top: 1px solid rgba(128, 150, 180, 0.2); } .tavern-input { flex: 1; resize: none; background: rgba(0, 0, 0, 0.25); border: 1px solid rgba(128, 150, 180, 0.35); border-radius: 8px; color: inherit; padding: 8px 10px; font-size: 13.5px; line-height: 1.5; } .tavern-send { padding: 8px 18px; border: 1px solid #4a90e2; border-radius: 8px; background: rgba(74, 144, 226, 0.2); color: inherit; cursor: pointer; font-size: 13px; } .tavern-send:disabled { opacity: 0.5; cursor: default; }');
  },
};
