return {
  name: 'message-delete',
  apply(ctx) {
    function deleteFrom(seq, sessionId) {
      const sessions = ctx.get('sessions');
      if (!sessions || typeof sessions.fork !== 'function' || typeof sessions.open !== 'function') {
        return Promise.reject(new Error('当前环境缺少会话 fork 能力'));
      }
      return sessions.fork({ sessionId: sessionId, atSeq: seq, increaseTitle: true })
        .then(function (childId) {
          sessions.open(childId);
          const workspaces = ctx.get('workspaces');
          if (workspaces && typeof workspaces.archiveSession === 'function') {
            workspaces.archiveSession(sessionId).catch(function () {});
          }
          return childId;
        });
    }

    function DeleteButton(props) {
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
        deleteFrom(props.seq, props.sessionId).catch(function (e) {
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
        }, busy ? '⏳ 删除中…' : armed ? '确认删除?' : props.label),
        error ? React.createElement('span', { className: 'msgdel-err' }, error) : null,
      );
    }

    function TurnTailDelete(props) {
      const matched = props.matched;
      if (!matched || typeof matched.seq !== 'number') return null;
      return React.createElement(DeleteButton, {
        seq: matched.seq,
        sessionId: props.sessionId,
        label: '🗑 删除到此',
        title: '直接删除此回合之后的全部对话：原会话将被移除(不可恢复), 当前会话从这里继续',
      });
    }

    function AssistantDelete(props) {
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
      return React.createElement(DeleteButton, {
        seq: seq,
        sessionId: props.sessionId,
        label: '🗑 删除此回复及之后',
        title: '直接删除这条回复及其后的对话：原会话将被移除(不可恢复), 当前会话从这条回复之前继续',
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
      (props) => TurnTailDelete(props),
    ));
    slots.inject('conversation.chat.assistant-actions', () => slots.register(
      { name: 'conversation.chat.assistant-actions', id: 'msgdel-delete', order: 20, label: '删除' },
      (props) => AssistantDelete(props),
    ));

    styles.insert('.msgdel-wrap { display: inline-flex; align-items: center; gap: 6px; } .msgdel-btn { background: none; border: 1px solid rgba(224, 108, 108, 0.55); color: rgba(240, 160, 160, 0.95); border-radius: 6px; font-size: 11px; line-height: 1.4; padding: 2px 8px; cursor: pointer; } .msgdel-btn:hover { background: rgba(224, 108, 108, 0.12); } .msgdel-armed { background: rgba(224, 108, 108, 0.25); border-color: #e06c6c; color: #ffd7d7; } .msgdel-busy { opacity: 0.7; cursor: wait; } .msgdel-err { font-size: 11px; color: #f3b8b8; }');
  },
};
