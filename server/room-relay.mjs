import { WebSocketServer } from 'ws';
import http from 'node:http';
import { URL } from 'node:url';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_TTL_MS = 30 * 60 * 1000;
const MAX_PAYLOAD_BYTES = 64 * 1024;
const MAX_ROOMS = 500;
const MIN_ROOM_PLAYERS = 2;
const MAX_ROOM_PLAYERS = 10;

function clampMaxPlayers(raw) {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n)) return MIN_ROOM_PLAYERS;
  return Math.max(MIN_ROOM_PLAYERS, Math.min(MAX_ROOM_PLAYERS, n));
}

function generateCode(existing) {
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    if (!existing.has(code)) return code;
  }
  throw new Error('Could not allocate unique room code');
}

function normalizeCode(raw) {
  if (typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

function sanitizeLabel(raw, fallback = 'Player') {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .replace(/[<>&"'`]/g, '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16);
  return cleaned.length >= 2 ? cleaned : fallback;
}

function sendJson(ws, payload) {
  if (ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

/**
 * Attach the room WebSocket relay to an existing Node HTTP server.
 * Used by both Vite dev server middleware and standalone `npm run relay`.
 */
export function attachRoomRelay(server, path = '/ws/rooms') {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_PAYLOAD_BYTES,
  });

  /** @type {Map<string, { code: string, maxPlayers: number, hostId: string, hostName: string, phase: string, createdAt: number, lastActivity: number, peers: Map<string, { ws: any, role: 'player'|'spectator', name: string }> }>} */
  const rooms = new Map();

  function pruneExpiredRooms() {
    const now = Date.now();
    for (const [code, room] of rooms) {
      if (room.peers.size === 0 && now - room.lastActivity > ROOM_TTL_MS) {
        rooms.delete(code);
      } else if (now - room.lastActivity > ROOM_TTL_MS * 2) {
        for (const peer of room.peers.values()) {
          sendJson(peer.ws, { type: 'error', reason: 'expired', message: 'This desk closed due to inactivity.' });
          peer.ws.close();
        }
        rooms.delete(code);
      }
    }
  }

  const pruneTimer = setInterval(pruneExpiredRooms, 60_000);
  if (typeof pruneTimer.unref === 'function') pruneTimer.unref();

  function broadcastToRoom(room, payload, excludePeerId = null) {
    const encoded = JSON.stringify(payload);
    for (const [peerId, peer] of room.peers) {
      if (peerId !== excludePeerId && peer.ws.readyState === 1) {
        peer.ws.send(encoded);
      }
    }
  }

  function listOpenRooms() {
    const now = Date.now();
    const list = [];
    for (const room of rooms.values()) {
      const playerCount = [...room.peers.values()].filter((p) => p.role === 'player').length;
      if (room.phase === 'lobby' && playerCount > 0 && playerCount < room.maxPlayers && now - room.lastActivity < ROOM_TTL_MS) {
        list.push({
          code: room.code,
          hostName: room.hostName,
          maxPlayers: room.maxPlayers,
          playerCount,
          createdAt: room.createdAt,
        });
      }
    }
    return list.slice(0, 12);
  }

  const onUpgrade = (req, socket, head) => {
    try {
      const parsed = new URL(req.url ?? '/', 'http://localhost');
      if (parsed.pathname !== path) return;
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  };

  server.on('upgrade', onUpgrade);

  wss.on('connection', (ws) => {
    let activeRoomCode = null;
    let activePeerId = null;

    function detachCurrent() {
      if (!activeRoomCode || !activePeerId) return;
      const room = rooms.get(activeRoomCode);
      if (room) {
        const peer = room.peers.get(activePeerId);
        if (peer && peer.ws === ws) {
          room.peers.delete(activePeerId);
          room.lastActivity = Date.now();
          broadcastToRoom(room, {
            type: 'peer_left',
            code: room.code,
            peerId: activePeerId,
            role: peer.role,
          });
          if (room.peers.size === 0) {
            room.lastActivity = Date.now();
          }
        }
      }
      activeRoomCode = null;
      activePeerId = null;
    }

    ws.on('message', (rawBuf) => {
      let msg;
      try {
        msg = JSON.parse(rawBuf.toString('utf8'));
      } catch {
        sendJson(ws, { type: 'error', reason: 'bad_json', message: 'Invalid message format.' });
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      switch (msg.type) {
        case 'ping': {
          sendJson(ws, { type: 'pong', ts: Date.now() });
          break;
        }
        case 'list_open_rooms': {
          sendJson(ws, { type: 'open_rooms', rooms: listOpenRooms() });
          break;
        }
        case 'create_room': {
          pruneExpiredRooms();
          if (rooms.size >= MAX_ROOMS) {
            sendJson(ws, { type: 'error', reason: 'capacity', message: 'Too many active desks right now.' });
            return;
          }
          detachCurrent();
          const maxPlayers = clampMaxPlayers(msg.maxPlayers);
          const peerId = typeof msg.peerId === 'string' ? msg.peerId.slice(0, 64) : '';
          if (!peerId) {
            sendJson(ws, { type: 'error', reason: 'bad_peer', message: 'Missing player ID.' });
            return;
          }
          const hostName = sanitizeLabel(msg.name, 'Host');
          const requestedCode = normalizeCode(msg.code);
          const code = requestedCode && requestedCode.length === 6 && !rooms.has(requestedCode)
            ? requestedCode
            : generateCode(rooms);
          const room = {
            code,
            maxPlayers,
            hostId: peerId,
            hostName,
            phase: 'lobby',
            createdAt: Date.now(),
            lastActivity: Date.now(),
            peers: new Map(),
          };
          room.peers.set(peerId, { ws, role: 'player', name: hostName });
          rooms.set(code, room);
          activeRoomCode = code;
          activePeerId = peerId;
          sendJson(ws, {
            type: 'room_joined',
            code,
            hostId: peerId,
            maxPlayers,
            role: 'player',
            isHost: true,
            peers: [...room.peers.entries()].map(([id, p]) => ({ id, role: p.role, name: p.name })),
          });
          break;
        }
        case 'join_room': {
          const code = normalizeCode(msg.code);
          const peerId = typeof msg.peerId === 'string' ? msg.peerId.slice(0, 64) : '';
          const role = msg.role === 'spectator' ? 'spectator' : 'player';
          const name = sanitizeLabel(msg.name, role === 'spectator' ? 'Viewer' : 'Player');
          if (!code || !peerId) {
            sendJson(ws, { type: 'error', reason: 'invalid_code', message: 'Enter a valid 6-character room code.' });
            return;
          }
          const room = rooms.get(code);
          if (!room) {
            sendJson(ws, { type: 'error', reason: 'not_found', message: 'This desk is full or has closed. Open a fresh desk to play.' });
            return;
          }
          const existingPeer = room.peers.get(peerId);
          const playerCount = [...room.peers.values()].filter((p) => p.role === 'player').length;
          if (role === 'player' && !existingPeer && playerCount >= room.maxPlayers && room.phase === 'lobby') {
            sendJson(ws, { type: 'error', reason: 'full', message: 'This desk is full or has closed. Open a fresh desk to play.' });
            return;
          }
          // Allow reconnecting players mid-match even if room phase is playing
          detachCurrent();
          room.peers.set(peerId, { ws, role, name });
          room.lastActivity = Date.now();
          activeRoomCode = code;
          activePeerId = peerId;
          sendJson(ws, {
            type: 'room_joined',
            code: room.code,
            hostId: room.hostId,
            maxPlayers: room.maxPlayers,
            role,
            isHost: room.hostId === peerId,
            peers: [...room.peers.entries()].map(([id, p]) => ({ id, role: p.role, name: p.name })),
          });
          broadcastToRoom(
            room,
            {
              type: 'peer_joined',
              code: room.code,
              peerId,
              role,
              name,
            },
            peerId,
          );
          break;
        }
        case 'room_meta': {
          if (!activeRoomCode) return;
          const room = rooms.get(activeRoomCode);
          if (!room || room.hostId !== activePeerId) return;
          if (typeof msg.phase === 'string') room.phase = msg.phase;
          if (typeof msg.hostName === 'string') room.hostName = sanitizeLabel(msg.hostName, room.hostName);
          if (msg.maxPlayers !== undefined) room.maxPlayers = clampMaxPlayers(msg.maxPlayers);
          room.lastActivity = Date.now();
          break;
        }
        case 'broadcast': {
          if (!activeRoomCode || !activePeerId) return;
          const room = rooms.get(activeRoomCode);
          if (!room) return;
          room.lastActivity = Date.now();
          const out = {
            type: 'room_event',
            code: room.code,
            fromId: activePeerId,
            event: msg.event,
            payload: msg.payload,
          };
          broadcastToRoom(room, out, msg.includeSelf ? null : activePeerId);
          break;
        }
        case 'leave_room': {
          detachCurrent();
          break;
        }
        default:
          break;
      }
    });

    ws.on('close', detachCurrent);
    ws.on('error', detachCurrent);
  });

  return {
    close() {
      clearInterval(pruneTimer);
      server.off('upgrade', onUpgrade);
      wss.close();
    },
  };
}

// Run standalone if invoked directly
const isDirect = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'));
if (isDirect) {
  const port = Number(process.env.PORT ?? 8787);
  const server = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });
  attachRoomRelay(server, '/ws/rooms');
  server.listen(port, '0.0.0.0', () => {
    console.log(`[PenFight Relay] listening on ws://0.0.0.0:${port}/ws/rooms`);
  });
}
