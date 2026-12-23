// Durable Object 房间：维护房间内玩家名单，转发消息给其他客户端
export class RoomDO {
  constructor(state) {
    this.state = state;
    this.sessions = new Set(); // 已接受的 WebSocket
    this.nextIndex = 0;        // 玩家序号分配
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname !== '/ws') {
      return new Response('not found', { status: 404 });
    }

    const pair = new WebSocketPair();
    this.state.acceptWebSocket(pair[1]);
    const client = pair[0];
    this.sessions.add(client);

    const myIndex = this.nextIndex++;

    const send = (ws, obj) => {
      try { ws.send(JSON.stringify(obj)); } catch (e) { /* 忽略 */ }
    };

    // 新玩家加入：告知名单变化
    const broadcastRoster = () => {
      const count = this.sessions.size;
      let i = 0;
      for (const ws of this.sessions) {
        send(ws, { type: 'roster', count, yourIndex: i++ });
      }
    };
    broadcastRoster();

    return new Response(null, { status: 101, webSocket: client });
  }

  // 由 Hibernation API 回调处理消息
  async webSocketMessage(ws, message) {
    let msg;
    try { msg = JSON.parse(message); } catch (e) { return; }

    if (msg.type === 'join') {
      // join 由 fetch 里 roster 覆盖
      return;
    }
    if (msg.type === 'ping') {
      try { ws.send(JSON.stringify({ type: 'pong' })); } catch (e) { /* 忽略 */ }
      return;
    }
    // 其余消息（spawn 等）转发给房间内其他客户端
    for (const other of this.sessions) {
      if (other === ws) continue;
      try { other.send(JSON.stringify(msg)); } catch (e) { /* 忽略 */ }
    }
  }

  async webSocketClose(ws) {
    this.sessions.delete(ws);
    const count = this.sessions.size;
    let i = 0;
    for (const other of this.sessions) {
      try {
        other.send(JSON.stringify({ type: 'roster', count, yourIndex: i++ }));
      } catch (e) { /* 忽略 */ }
    }
  }
}
