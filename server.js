'use strict';
/* 泊位七 联机对战服务器：零依赖，Node 直接运行
 *   node server.js
 *   浏览器打开 http://localhost:8080/
 * 同时提供静态文件服务和 /ws WebSocket 房间/对战同步。 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '0.0.0.0';
const MAX_PLAYERS = 8;
const TARGET_KILLS = 10;
const TIME_LIMIT = 300; // 秒
const RESPAWN_MS = 2200;
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SPAWNS = [
  { x: 0, z: 23 }, { x: -23, z: 0 }, { x: 23, z: 0 }, { x: 0, z: -23 },
  { x: -23, z: 19 }, { x: 23, z: 19 }, { x: -23, z: -19 }, { x: 23, z: -19 }
];

const rooms = new Map();
const clients = new Set();
let nextId = 1;

/* ---------------- 静态文件 ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.ogg': 'audio/ogg',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8'
};

function sendStatic(req, res) {
  let urlPath;
  try { urlPath = decodeURIComponent((req.url || '/').split('?')[0]); } catch (e) { res.writeHead(400); res.end('Bad Request'); return; }
  if (urlPath === '/') urlPath = '/index.html';
  const filePath = path.resolve(ROOT, '.' + urlPath);
  if (!filePath.startsWith(ROOT + path.sep) && filePath !== ROOT) { res.writeHead(403); res.end('Forbidden'); return; }
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not found'); return; }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size, 'Cache-Control': 'no-cache'
    });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(filePath).on('error', () => res.destroy()).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end('Method Not Allowed'); return; }
  sendStatic(req, res);
});

/* ---------------- WebSocket（RFC6455 最小实现） ---------------- */
class Conn {
  constructor(socket) {
    this.socket = socket;
    this.buf = Buffer.alloc(0);
    this.fragments = null;
    this.fragOpcode = 0;
    this.closed = false;
    this.player = null;
    this.room = null;
    socket.setNoDelay(true);
    socket.on('data', d => this.onData(d));
    socket.on('close', () => this.onClose());
    socket.on('error', () => { try { socket.destroy(); } catch (e) {} });
  }
  send(text) {
    if (this.closed || this.socket.destroyed) return;
    this.rawFrame(1, Buffer.from(String(text), 'utf8'));
  }
  sendJSON(obj) { this.send(JSON.stringify(obj)); }
  rawFrame(opcode, payload) {
    if (this.closed || this.socket.destroyed) return;
    const len = payload.length;
    let header;
    if (len < 126) {
      header = Buffer.alloc(2); header[0] = 0x80 | opcode; header[1] = len;
    } else if (len < 65536) {
      header = Buffer.alloc(4); header[0] = 0x80 | opcode; header[1] = 126; header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10); header[0] = 0x80 | opcode; header[1] = 127; header.writeBigUInt64BE(BigInt(len), 2);
    }
    try { this.socket.write(Buffer.concat([header, payload])); } catch (e) { this.onClose(); }
  }
  ping() { this.rawFrame(9, Buffer.alloc(0)); }
  close(code) {
    if (this.closed) return;
    const p = Buffer.alloc(2); p.writeUInt16BE(code || 1000, 0);
    this.rawFrame(8, p);
    this.closed = true;
    try { this.socket.end(); } catch (e) {}
  }
  onData(data) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, data]) : Buffer.from(data);
    if (this.buf.length > 1024 * 1024) { this.close(1009); return; }
    while (true) {
      if (this.buf.length < 2) return;
      const b0 = this.buf[0], b1 = this.buf[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0F;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7F;
      let off = 2;
      if (len === 126) { if (this.buf.length < 4) return; len = this.buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (this.buf.length < 10) return; const hi = this.buf.readUInt32BE(2), lo = this.buf.readUInt32BE(6); len = hi * 4294967296 + lo; off = 10; if (len > 1024 * 1024) { this.close(1009); return; } }
      const maskLen = masked ? 4 : 0;
      if (this.buf.length < off + maskLen + len) return;
      let mask = null;
      if (masked) { mask = this.buf.subarray(off, off + 4); off += 4; }
      const payload = Buffer.from(this.buf.subarray(off, off + len));
      this.buf = this.buf.subarray(off + len);
      if (masked) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      this.onFrame(fin, opcode, payload);
      if (this.closed) return;
    }
  }
  onFrame(fin, opcode, payload) {
    if (opcode === 8) { this.close(1000); return; }
    if (opcode === 9) { this.rawFrame(10, payload); return; }
    if (opcode === 10) return;
    if (opcode === 1 || opcode === 2) {
      if (fin) { this.onMessage(opcode, payload); }
      else { this.fragments = [payload]; this.fragOpcode = opcode; }
      return;
    }
    if (opcode === 0 && this.fragments) {
      this.fragments.push(payload);
      if (fin) { const all = Buffer.concat(this.fragments); const op = this.fragOpcode; this.fragments = null; this.fragOpcode = 0; this.onMessage(op, all); }
      return;
    }
  }
  onMessage(opcode, payload) {
    if (opcode !== 1) return;
    let msg;
    try { msg = JSON.parse(payload.toString('utf8')); } catch (e) { return; }
    if (!msg || typeof msg !== 'object') return;
    try { handleMessage(this, msg); } catch (e) { console.error('handle error', e); this.sendJSON({ t: 'error', msg: '服务器处理消息失败' }); }
  }
  onClose() {
    if (this.closed && !this.player) { /* still clean below */ }
    this.closed = true;
    cleanupConn(this);
  }
}

server.on('upgrade', (req, socket) => {
  const url = (req.url || '').split('?')[0];
  if (url !== '/ws') { socket.destroy(); return; }
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n'
  );
  const conn = new Conn(socket);
  clients.add(conn);
});

/* ---------------- 房间逻辑 ---------------- */
function newId() { return 'p' + (nextId++); }
function makeCode() {
  for (let tries = 0; tries < 1000; tries++) {
    let c = '';
    for (let i = 0; i < 4; i++) c += CODE_CHARS[crypto.randomInt(0, CODE_CHARS.length)];
    if (!rooms.has(c)) return c;
  }
  return 'R' + Date.now().toString(36).slice(-3).toUpperCase();
}
function cleanName(v) {
  let s = String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 12);
  return s || ('特勤' + crypto.randomInt(10, 99));
}
function spawnYaw(s) { return Math.atan2(s.x, s.z); }
function playerList(room, forId) {
  return [...room.players.values()].map(p => ({
    id: p.id, name: p.name, kills: p.kills, deaths: p.deaths, host: p.id === room.hostId,
    present: p.present, alive: p.alive, hp: p.hp
  }));
}
function sendToRoom(room, obj, exceptConn) {
  for (const p of room.players.values()) {
    if (!p.conn || p.conn.closed || p.conn === exceptConn) continue;
    p.conn.sendJSON(obj);
  }
}
function roomPayload(room, conn) {
  const now = Date.now();
  return {
    t: 'room', youId: conn.playerId, code: room.code, hostId: room.hostId, state: room.state,
    targetKills: room.targetKills, timeLimit: room.timeLimit, maxPlayers: MAX_PLAYERS,
    players: playerList(room, conn.playerId),
    timeLeft: room.state === 'playing' ? Math.max(0, Math.ceil((room.endAt - now) / 1000)) : undefined,
    result: room.state === 'ended' ? room.endInfo : undefined
  };
}
function broadcastRoom(room) {
  for (const p of room.players.values()) {
    if (p.conn && !p.conn.closed) p.conn.sendJSON(roomPayload(room, p.conn));
  }
}
function leaveRoom(conn) {
  const room = conn.room;
  const p = conn.player;
  if (!room || !p) { conn.room = null; conn.player = null; return; }
  const wasHost = room.hostId === p.id;
  room.players.delete(p.id);
  conn.room = null; conn.player = null;
  if (room.players.size === 0) { rooms.delete(room.code); return; }
  if (wasHost) room.hostId = room.players.values().next().value.id;
  if (room.state === 'playing') {
    if (room.players.size < 2) endMatch(room, 'opponent_left');
    else broadcastRoom(room);
  } else {
    broadcastRoom(room);
  }
}
function cleanupConn(conn) {
  if (conn.player) leaveRoom(conn);
  clients.delete(conn);
}

function findSpawn(room, preferIndex) {
  const used = [];
  for (const p of room.players.values()) {
    if (p.present && p.alive && p.pos && p.pos[0] != null) used.push(p.pos);
  }
  const order = [];
  if (typeof preferIndex === 'number') for (let i = 0; i < SPAWNS.length; i++) order.push((preferIndex + i) % SPAWNS.length);
  else for (let i = 0; i < SPAWNS.length; i++) order.push((room.spawnCursor++ + i) % SPAWNS.length);
  for (const idx of order) {
    const s = SPAWNS[idx];
    let ok = true;
    for (const u of used) {
      if (Math.hypot(u[0] - s.x, u[2] - s.z) < 4) { ok = false; break; }
    }
    if (ok) return { idx, ...s };
  }
  const idx = (preferIndex == null ? room.spawnCursor++ : preferIndex) % SPAWNS.length;
  return { idx, ...SPAWNS[idx] };
}
function startMatch(room) {
  const now = Date.now();
  room.round = (room.round || 0) + 1;
  room.state = 'playing';
  room.startedAt = now; room.endAt = now + room.timeLimit * 1000;
  room.spawnCursor = room.round % SPAWNS.length;
  const spawns = {};
  const players = [...room.players.values()];
  // 按玩家顺序分配分散的出生点
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    const s = SPAWNS[(room.spawnCursor + i) % SPAWNS.length];
    p.spawnIndex = SPAWNS.findIndex(q => q.x === s.x && q.z === s.z);
    p.kills = 0; p.deaths = 0; p.hp = 100; p.alive = true; p.present = false;
    p.pos = [s.x, 0, s.z]; p.yaw = spawnYaw(s); p.pitch = 0;
    p.respawnAt = 0; p.moving = false; p.crouch = false;
    spawns[p.id] = { x: s.x, y: 0, z: s.z, yaw: p.yaw };
  }
  sendToRoom(room, {
    t: 'start', code: room.code, round: room.round,
    targetKills: room.targetKills, timeLimit: room.timeLimit, endAt: room.endAt, spawns
  });
  broadcastRoom(room);
}
function endMatch(room, reason) {
  if (room.state !== 'playing') return;
  room.state = 'ended';
  const list = [...room.players.values()];
  let winners = [];
  if (reason === 'opponent_left') {
    winners = list.map(p => p.id);
  } else {
    const top = Math.max(0, ...list.map(p => p.kills));
    winners = list.filter(p => p.kills === top && top > 0).map(p => p.id);
    if (!winners.length) winners = list.filter(p => p.kills === top).map(p => p.id);
  }
  room.endInfo = {
    reason,
    winnerIds: winners,
    scores: list.map(p => ({ id: p.id, name: p.name, kills: p.kills, deaths: p.deaths })).sort((a, b) => b.kills - a.kills || a.deaths - b.deaths),
    finishedAt: Date.now()
  };
  room.endAt = Date.now();
  sendToRoom(room, { t: 'end', code: room.code, reason, winnerIds: winners, scores: room.endInfo.scores, targetKills: room.targetKills, timeLimit: room.timeLimit });
  broadcastRoom(room);
}

function applyDamage(room, shooter, target, head, weapon) {
  if (room.state !== 'playing' || !target.present || !target.alive) return;
  const rifle = weapon !== 'pistol';
  const base = rifle ? 34 : 42;
  const mult = rifle ? 2.8 : 3.2;
  const dmg = Math.round(base * (head ? mult : 1) * 10) / 10;
  target.hp = Math.max(0, Math.round((target.hp - dmg) * 10) / 10);
  if (target.conn) target.conn.sendJSON({ t: 'damage', hp: target.hp, by: shooter.id, byName: shooter.name, head: !!head, weapon });
  if (target.hp <= 0) {
    target.alive = false; target.respawnAt = Date.now() + RESPAWN_MS;
    shooter.kills++;
    target.deaths++;
    sendToRoom(room, {
      t: 'kill', killer: { id: shooter.id, name: shooter.name }, victim: { id: target.id, name: target.name },
      head: !!head, weapon, killerKills: shooter.kills
    });
    if (shooter.kills >= room.targetKills) endMatch(room, 'kills');
    else broadcastRoom(room);
  }
}

function chooseRespawnSpawn(room, player) {
  const s = findSpawn(room, player.spawnIndex);
  return s;
}

function handleMessage(conn, msg) {
  switch (msg.t) {
    case 'create': {
      if (conn.room) return conn.sendJSON({ t: 'error', msg: '你已在房间中' });
      const code = makeCode();
      const room = {
        code, hostId: null, state: 'lobby', players: new Map(),
        targetKills: TARGET_KILLS, timeLimit: TIME_LIMIT, startedAt: 0, endAt: 0, spawnCursor: 0, round: 0
      };
      rooms.set(code, room);
      const id = newId();
      const player = {
        id, name: cleanName(msg.name), conn, kills: 0, deaths: 0, hp: 100, alive: true, present: false,
        pos: [0, 0, 23], yaw: 0, pitch: 0, moving: false, crouch: false, weapon: 'rifle', respawnAt: 0, spawnIndex: 0
      };
      room.hostId = id;
      room.players.set(id, player);
      conn.room = room; conn.player = player; conn.playerId = id;
      broadcastRoom(room);
      return;
    }
    case 'join': {
      if (conn.room) return conn.sendJSON({ t: 'error', msg: '你已在房间中' });
      const code = String(msg.code || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) return conn.sendJSON({ t: 'error', msg: '房间不存在，请检查房间号' });
      if (room.state !== 'lobby') return conn.sendJSON({ t: 'error', msg: '该房间已经开局，请创建新房间或等房主开下一局' });
      if (room.players.size >= MAX_PLAYERS) return conn.sendJSON({ t: 'error', msg: '房间已满（最多 ' + MAX_PLAYERS + ' 人）' });
      const id = newId();
      const player = {
        id, name: cleanName(msg.name), conn, kills: 0, deaths: 0, hp: 100, alive: true, present: false,
        pos: [0, 0, 23], yaw: 0, pitch: 0, moving: false, crouch: false, weapon: 'rifle', respawnAt: 0, spawnIndex: 0
      };
      room.players.set(id, player);
      conn.room = room; conn.player = player; conn.playerId = id;
      broadcastRoom(room);
      return;
    }
    case 'leave':
      leaveRoom(conn);
      return;
    case 'start': {
      const room = conn.room, p = conn.player;
      if (!room || !p) return;
      if (room.hostId !== p.id) return conn.sendJSON({ t: 'error', msg: '只有房主可以开始对战' });
      if (room.state === 'playing') return;
      if (room.players.size < 2) return conn.sendJSON({ t: 'error', msg: '至少需要 2 名玩家才能开始' });
      startMatch(room);
      return;
    }
    case 'enter': {
      const room = conn.room, p = conn.player;
      if (!room || !p || room.state !== 'playing') return;
      if (!p.present) {
        p.present = true; p.alive = true; p.hp = 100;
        const s = SPAWNS[p.spawnIndex % SPAWNS.length];
        p.pos = [s.x, 0, s.z]; p.yaw = spawnYaw(s); p.pitch = 0;
        p.respawnAt = 0;
      }
      const pos = p.pos || [0, 0, 0];
      sendToRoom(room, { t: 'enter', id: p.id, pos, yaw: p.yaw, hp: p.hp });
      broadcastRoom(room);
      return;
    }
    case 'state': {
      const room = conn.room, p = conn.player;
      if (!room || !p || room.state !== 'playing') return;
      if (Array.isArray(msg.pos) && msg.pos.length >= 3) {
        const x = Number(msg.pos[0]), y = Number(msg.pos[1]), z = Number(msg.pos[2]);
        if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
          p.pos = [Math.max(-24.5, Math.min(24.5, x)), Math.max(0, Math.min(6, y)), Math.max(-24.5, Math.min(24.5, z))];
        }
      }
      if (Number.isFinite(Number(msg.yaw))) p.yaw = Number(msg.yaw);
      if (Number.isFinite(Number(msg.pitch))) p.pitch = Number(msg.pitch);
      p.moving = !!msg.moving; p.crouch = !!msg.crouch;
      if (msg.weapon === 'rifle' || msg.weapon === 'pistol') p.weapon = msg.weapon;
      return;
    }
    case 'fire': {
      const room = conn.room, p = conn.player;
      if (!room || !p || room.state !== 'playing' || !p.present || !p.alive) return;
      const weapon = msg.weapon === 'pistol' ? 'pistol' : 'rifle';
      const hit = msg.hit && typeof msg.hit === 'object' ? msg.hit : null;
      const target = hit ? room.players.get(String(hit.id)) : null;
      const valid = !!(target && target.id !== p.id && target.present && target.alive);
      sendToRoom(room, {
        t: 'fire', from: p.id, weapon,
        origin: Array.isArray(msg.origin) ? msg.origin.slice(0, 3) : p.pos.slice(),
        dir: Array.isArray(msg.dir) ? msg.dir.slice(0, 3) : [0, 0, -1],
        hit: valid ? { id: target.id, head: !!hit.head } : null
      }, conn);
      if (valid) applyDamage(room, p, target, !!hit.head, weapon);
      return;
    }
    case 'ping':
      conn.sendJSON({ t: 'pong', ts: msg.ts });
      return;
    default:
      return;
  }
}

/* ---------------- 服务器 tick ---------------- */
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.state === 'playing') {
      // 重生
      for (const p of room.players.values()) {
        if (p.present && !p.alive && p.respawnAt && now >= p.respawnAt) {
          const s = findSpawn(room, p.spawnIndex);
          p.spawnIndex = s.idx;
          p.pos = [s.x, 0, s.z]; p.yaw = spawnYaw(s); p.pitch = 0;
          p.alive = true; p.hp = 100; p.respawnAt = 0;
          sendToRoom(room, { t: 'spawn', id: p.id, pos: p.pos, yaw: p.yaw, hp: 100 });
        }
      }
      if (now >= room.endAt) { endMatch(room, 'time'); continue; }
      const players = [...room.players.values()].map(p => ({
        id: p.id, name: p.name, present: p.present, alive: p.alive, hp: p.hp,
        kills: p.kills, deaths: p.deaths, pos: p.pos, yaw: p.yaw, pitch: p.pitch,
        moving: p.moving, crouch: p.crouch, weapon: p.weapon
      }));
      const timeLeft = Math.max(0, Math.ceil((room.endAt - now) / 1000));
      sendToRoom(room, { t: 'snapshot', timeLeft, players });
    }
  }
}, 50);

// 心跳
setInterval(() => {
  for (const c of clients) { if (!c.closed) c.ping(); }
}, 30000);

/* ---------------- 启动 ---------------- */
server.listen(PORT, HOST, () => {
  console.log('泊位七 联机服务器已启动');
  console.log('  本机: http://localhost:' + PORT + '/');
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) console.log('  局域网: http://' + net.address + ':' + PORT + '/');
    }
  }
  console.log('房间最多 ' + MAX_PLAYERS + ' 人，首到 ' + TARGET_KILLS + ' 杀或 ' + TIME_LIMIT + ' 秒结束。');
});
server.on('clientError', (err, socket) => { try { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); } catch (e) {} });
process.on('SIGINT', () => { console.log('\n服务器停止'); process.exit(0); });
