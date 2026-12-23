// Cloudflare Worker：联机房间（Durable Object + WebSocket）
// 部署后客户端连接 wss://<domain>/ws?room=<房间名>

import { RoomDO } from './room.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/ws') {
      const room = url.searchParams.get('room') || 'default';
      const id = env.ROOM.idFromName(room);
      const stub = env.ROOM.get(id);
      return stub.fetch(request);
    }

    return new Response('electrons-sports worker\n', {
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  },
};

export { RoomDO };
