return {
  name: 'message-delete',
  apply(ctx) {
    function forkUndo(seq, sessionId) {
      const sessions = ctx.get('sessions');
      if (!sessions || typeof sessions.fork !== 'function' || typeof sessions.open !== 'function') {
        return Promise.reject(new Error('当前环境缺少会话 fork 能力'));
      }
      return sessions.fork({ sessionId: sessionId, atSeq: seq, increaseTitle: true })
        .then(function (childId) {
          sessions.open(childId);
          return childId;
        });
    }

    function UndoButton(props) {
      const [armed, setArmed] = React.useState(false);
      const [busy, setBusy] = React.useState(false);
      const [error, setError] = React.useState(null);
      const timer = ctx.get('timer');
      React.useEffect(() => {
        if (!armed) return undefined;
        if (timer && typeof timer.timeout === 'function') {
          return timer.timeout(function () { setArmed(false); }, 4000);
        }
        return undefined;
      }, [armed]);
      function onClick() {
        if (busy) return;
        if (!armed) { setArmed(true); setError(null); return; }
        setBusy(true);
        setError(null);
        forkUndo(props.seq, props.sessionId).catch(function (e) {
          setBusy(false);
          setArmed(false);
          setError(e && e.message ? e.message : String(e));
        });
      }
      return React.createElement('span', { className: 'msgdel-wrap', title: props.title },
        React.createElement('button', {
          type: 'button',
          className: 'msgdel-btn' + (armed ? ' msgdel-armed' : '') + (busy ? ' msgdel-busy' : ''),
          onClick: onClick,
        }, busy ? '⏳ 撤销中…' : armed ? '确认撤销?' : props.label),
        error ? React.createElement('span', { className: 'msgdel-err' }, error) : null,
      );
    }

    function TurnTailUndo(props) {
      const matched = props.matched;
      if (!matched || typeof matched.seq !== 'number') return null;
      return React.createElement(UndoButton, {
        seq: matched.seq,
        sessionId: props.sessionId,
        label: '⏪ 撤销到这里',
        title: '撤销此回合之后的全部对话：以分支方式实现，原会话保留在会话列表，新会话从这里继续',
      });
    }

    function AssistantUndo(props) {
      const messageId = props.messageId;
      const seq = props.useSession(function (snap) {
        const chat = snap && snap.chat;
        if (!chat || !chat.nodes || typeof chat.nodes.values !== 'function') return undefined;
        const nodes = chat.nodes.values();
        for (let i = 0; i < nodes.length; i++) {
          const node = nodes[i];
          if (!node || node.kind !== 'turn-tail') continue;
          const closing = node.data && node.data.closing;
          if (closing && closing.finalNode && closing.finalNode.messageId === messageId) {
            return closing.finalNode.seq;
          }
        }
        return undefined;
      });
      if (typeof seq !== 'number') return null;
      return React.createElement(UndoButton, {
        seq: seq,
        sessionId: props.sessionId,
        label: '↩ 撤销此回复及之后',
        title: '删除这条回复及其后的对话：以分支方式实现，原会话保留，新会话从这条回复之前继续',
      });
    }

    const slots = ctx.get('slots');
    if (slots === undefined) return;
    slots.inject('conversation.chat.turnTail', () => slots.register(
      {
        name: 'conversation.chat.turnTail',
        select: function (owner) {
          return owner && typeof owner.seq === 'number' ? { seq: owner.seq } : null;
        },
      },
      (props) => TurnTailUndo(props),
    ));
    slots.inject('conversation.chat.assistant-actions', () => slots.register(
      { name: 'conversation.chat.assistant-actions', id: 'msgdel-undo', order: 20, label: '撤销' },
      (props) => AssistantUndo(props),
    ));

    styles.insert('.msgdel-wrap { display: inline-flex; align-items: center; gap: 6px; } .msgdel-btn { background: none; border: 1px solid rgba(224, 108, 108, 0.55); color: rgba(240, 160, 160, 0.95); border-radius: 6px; font-size: 11px; line-height: 1.4; padding: 2px 8px; cursor: pointer; } .msgdel-btn:hover { background: rgba(224, 108, 108, 0.12); } .msgdel-armed { background: rgba(224, 108, 108, 0.25); border-color: #e06c6c; color: #ffd7d7; } .msgdel-busy { opacity: 0.7; cursor: wait; } .msgdel-err { font-size: 11px; color: #f3b8b8; }');
  },
};
