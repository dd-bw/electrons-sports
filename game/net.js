// 联机客户端：通过 WebSocket 连接房间（Cloudflare Worker DO 或本地 server.py 模拟）
const Net = (() => {
  let ws = null;
  let connected = false;
  let onMessage = null;
  let reconnectTimer = null;

  function wsUrl(room) {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    return `${proto}://${location.host}/ws?room=${encodeURIComponent(room)}`;
  }

  function connect(room, handler) {
    onMessage = handler;
    tryConnect(room);
    // 断线重连
    reconnectTimer = setInterval(() => {
      if (!connected) tryConnect(room);
    }, 3000);
  }

  function tryConnect(room) {
    if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
    try {
      ws = new WebSocket(wsUrl(room));
      ws.onopen = () => {
        connected = true;
        log('已连接到房间: ' + room);
        send({ type: 'join' });
      };
      ws.onclose = () => { connected = false; };
      ws.onerror = () => { connected = false; };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (onMessage) onMessage(msg);
        } catch (e) { /* 忽略非 JSON 消息 */ }
      };
    } catch (e) {
      connected = false;
    }
  }

  function send(obj) {
    if (connected && ws && ws.readyState === 1) {
      ws.send(JSON.stringify(obj));
    }
  }

  function isOnline() { return connected; }

  return { connect, send, isOnline };
})();
