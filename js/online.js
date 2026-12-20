'use strict';
/* 泊位七 联机对战客户端（零依赖，原生 WebSocket）
 * 房间、大厅、死斗同步、远程玩家渲染和计分板都在这个文件里。
 * 需要先用 npm start（或 node server.js）启动服务器，再通过 http(s) 打开页面。 */
(function () {
  const $id = id => document.getElementById(id);
  const NAME_KEY = 'berth07.name';

  function waitForGame() {
    return new Promise((resolve, reject) => {
      let tries = 0;
      const check = () => {
        if (window.__game && window.__game.debug) return resolve(window.__game);
        if (++tries > 2000) return reject(new Error('game init timeout'));
        setTimeout(check, 50);
      };
      check();
    });
  }

  waitForGame().then(init).catch(err => console.error('[online] init failed', err));

  function init(G) {
    const UI = {
      onlineBtn: $id('btn-online'), onlineModal: $id('online-modal'), onlineClose: $id('btn-online-close'),
      name: $id('online-name'), code: $id('online-code'), create: $id('btn-create-room'), join: $id('btn-join-room'),
      onlineError: $id('online-error'), onlineHint: $id('online-hint'),
      lobby: $id('lobby-modal'), lobbyClose: $id('btn-lobby-close'), lobbyCode: $id('lobby-code'),
      lobbyPlayers: $id('lobby-players'), lobbyHint: $id('lobby-hint'), lobbyError: $id('lobby-error'),
      lobbyStart: $id('btn-lobby-start'), lobbyLeave: $id('btn-lobby-leave'), copyLink: $id('btn-copy-link'),
      entry: $id('pvp-entry'), entryCode: $id('entry-code'), entryGoal: $id('entry-goal'), entryTime: $id('entry-time'),
      entryHint: $id('entry-hint'), entryEnter: $id('btn-entry-enter'), entryLeave: $id('btn-entry-leave'),
      dead: $id('pvp-dead'), deadInfo: $id('pvp-dead-info'),
      end: $id('pvp-end'), endDesc: $id('pvp-end-desc'), endScores: $id('pvp-end-scores'),
      endHint: $id('pvp-end-hint'), endAgain: $id('btn-end-again'), endLeave: $id('btn-end-leave'),
      board: $id('pvp-board'), boardRows: $id('pvp-board-rows'), boardGoal: $id('pvp-board-goal'),
      worldLabels: $id('world-labels'), hud: $id('hud'),
      restartBtn: $id('btn-pause-restart'), pauseMenuBtn: $id('btn-pause-menu'),
      pauseDesc: document.querySelector('#pause-screen .panel-desc'),
      pauseScreen: $id('pause-screen'), overScreen: $id('gameover-screen'), startScreen: $id('start-screen')
    };

    const S = {
      ws: null, wsUrl: '', open: false, connecting: null, intentionalClose: false,
      myId: null, room: null, hostId: null, remotes: new Map(), stateTimer: null,
      inGame: false, active: false, startData: null, latestSnapshot: null, endInfo: null,
      canOnline: location.protocol === 'http:' || location.protocol === 'https:',
      busy: false, roundStarted: false, scoreKey: '', boardKey: '',
      lastSnapshotSelf: null
    };

    const api = {
      get active() { return S.active; },
      hitTest, onLocalFire, tick, leaveToMenu
    };
    api.debugState = S;
    window.BerthOnline = api;

    const tmpA = new THREE.Vector3();
    const tmpB = new THREE.Vector3();
    const tmpC = new THREE.Vector3();
    const UP = new THREE.Vector3(0, 1, 0);

    /* ---------------- 小工具 ---------------- */
    function show(node) { if (node) node.classList.remove('hidden'); }
    function hide(node) { if (node) node.classList.add('hidden'); }
    function isShown(node) { return !!node && !node.classList.contains('hidden'); }
    function syncOverlayFlag() {
      G.onlineOverlay = isShown(UI.onlineModal) || isShown(UI.lobby) || isShown(UI.entry) || isShown(UI.end);
    }
    function clearChildren(node) { if (!node) return; while (node.firstChild) node.removeChild(node.firstChild); }
    function defaultName() {
      let n = '';
      try { n = localStorage.getItem(NAME_KEY) || ''; } catch (e) {}
      if (!n) n = '特勤' + Math.floor(10 + Math.random() * 90);
      return n;
    }
    function saveName(n) { try { localStorage.setItem(NAME_KEY, n); } catch (e) {} }
    function readName() {
      let n = (UI.name.value || '').trim().replace(/[<>]/g, '').slice(0, 12);
      if (!n) n = defaultName();
      UI.name.value = n;
      saveName(n);
      return n;
    }
    function codeValue() { return (UI.code.value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4); }
    function isLocalOnly() {
      const h = location.hostname;
      return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]';
    }
    function nameColor(name) {
      let h = 0;
      for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
      return 'hsl(' + h + ', 55%, 72%)';
    }
    function setBusy(v) {
      S.busy = v;
      const dis = v || !S.canOnline;
      UI.create.disabled = dis;
      UI.join.disabled = dis;
    }
    function setModalError(msg) { if (UI.onlineError) UI.onlineError.textContent = msg || ''; }
    function setLobbyError(msg) { if (UI.lobbyError) UI.lobbyError.textContent = msg || ''; }
    function showError(msg) {
      if (isShown(UI.onlineModal)) setModalError(msg);
      else if (isShown(UI.lobby)) setLobbyError(msg);
      else if (isShown(UI.entry)) UI.entryHint.textContent = msg;
      else if (isShown(UI.end)) UI.endHint.textContent = msg;
      else console.warn('[online]', msg);
    }
    function hideAllOnlineOverlays() {
      hide(UI.onlineModal); hide(UI.lobby); hide(UI.entry); hide(UI.end);
      syncOverlayFlag();
    }
    function stopStateTimer() {
      if (S.stateTimer) { clearInterval(S.stateTimer); S.stateTimer = null; }
    }
    function startStateTimer() {
      stopStateTimer();
      S.stateTimer = setInterval(sendState, 66);
    }
    function getMySpawn() {
      if (!S.startData || !S.startData.spawns) return null;
      return S.startData.spawns[S.myId] || null;
    }

    /* ---------------- 第一人称 PvP 按钮与 HUD 状态 ---------------- */
    function setPvpUi(on) {
      if (UI.board) UI.board.classList.toggle('hidden', !on);
      if (UI.restartBtn) UI.restartBtn.style.display = on ? 'none' : '';
      if (UI.pauseMenuBtn) UI.pauseMenuBtn.textContent = on ? '离开对局' : '回到主菜单';
      if (UI.pauseDesc) UI.pauseDesc.textContent = on ? '鼠标已释放。联机对局仍在继续。' : '鼠标已释放。';
      if (!on) {
        if (UI.worldLabels) clearChildren(UI.worldLabels);
        if (UI.boardRows) clearChildren(UI.boardRows);
      }
    }

    /* ---------------- 联机入口 ---------------- */
    function openOnlineModal(errorMsg) {
      if (S.room) return;
      setModalError('');
      if (!S.canOnline) {
        UI.onlineHint.textContent = '当前是直接双击打开（file://），无法连接联机服务器。请在游戏目录运行 npm start，再用浏览器打开 http://localhost:8080/。';
        setBusy(true);
      } else {
        UI.onlineHint.textContent = '创建房间后把房间号或邀请链接发给朋友。最多 8 人；先到 10 杀或 5 分钟内击杀最多者获胜。' + (isLocalOnly() ? ' 你当前用的是 localhost，远程朋友请改用服务器启动时打印的局域网/公网地址打开，或只分享房间号。' : ' 朋友需要打开同一个服务器地址。');
        if (!S.busy) setBusy(false);
      }
      if (!UI.name.value) UI.name.value = defaultName();
      const q = new URLSearchParams(location.search).get('room');
      if (q) UI.code.value = q.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
      show(UI.onlineModal);
      syncOverlayFlag();
      if (errorMsg) setModalError(errorMsg);
      setTimeout(() => { (UI.code.value ? UI.code : UI.name).focus(); }, 60);
    }
    function closeOnlineModal() {
      hide(UI.onlineModal);
      setModalError('');
      if (!S.room) {
        S.intentionalClose = true;
        if (S.ws) { try { S.ws.close(); } catch (e) {} }
        S.ws = null; S.open = false;
      }
      syncOverlayFlag();
    }

    function ensureConnected() {
      if (S.open) return Promise.resolve();
      if (S.connecting) return S.connecting;
      if (!S.canOnline) return Promise.reject(new Error('不能直接双击 file:// 进入联机，请通过 http://localhost:8080/ 打开。'));
      S.intentionalClose = false;
      const p = new Promise((resolve, reject) => {
        let settled = false;
        let ws;
        try { ws = new WebSocket(S.wsUrl || ((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws')); }
        catch (e) { reject(e); return; }
        S.ws = ws;
        ws.onopen = () => {
          settled = true; S.open = true; S.connecting = null;
          S.intentionalClose = false;
          resolve();
        };
        ws.onmessage = ev => {
          let msg;
          try { msg = JSON.parse(ev.data); } catch (e) { return; }
          if (msg && typeof msg === 'object') onServerMessage(msg);
        };
        ws.onerror = () => {
          if (!settled) { settled = true; S.connecting = null; reject(new Error('无法连接联机服务器')); }
        };
        ws.onclose = () => {
          S.open = false; S.ws = null; S.connecting = null;
          if (!settled) { settled = true; reject(new Error('无法连接联机服务器')); }
          if (S.intentionalClose) { S.intentionalClose = false; return; }
          if (S.room) handleDisconnect('与服务器的连接已断开');
          else if (isShown(UI.onlineModal)) { setBusy(false); setModalError('与服务器的连接已断开，请重试。'); }
        };
      });
      S.connecting = p;
      p.catch(() => { if (S.connecting === p) S.connecting = null; });
      return p;
    }

    function doCreate() {
      if (S.busy || !S.canOnline) return;
      const name = readName();
      setModalError('');
      setBusy(true);
      ensureConnected().then(() => {
        if (!S.open) throw new Error('无法连接联机服务器');
        S.ws.send(JSON.stringify({ t: 'create', name }));
      }).catch(err => {
        setBusy(false);
        const msg = err && /WebSocket|connect|联网|connect/i.test(String(err.message)) ? '无法连接联机服务器。请确认已运行 npm start，并通过 http://localhost:8080/ 打开游戏。' : String(err.message || err);
        setModalError(msg);
      });
    }
    function doJoin() {
      if (S.busy || !S.canOnline) return;
      const name = readName();
      const code = codeValue();
      UI.code.value = code;
      if (code.length !== 4) { setModalError('请输入 4 位房间号'); return; }
      setModalError('');
      setBusy(true);
      ensureConnected().then(() => {
        if (!S.open) throw new Error('无法连接联机服务器');
        S.ws.send(JSON.stringify({ t: 'join', name, code }));
      }).catch(err => {
        setBusy(false);
        setModalError(String(err.message || err));
      });
    }
    function send(obj) {
      if (S.open && S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify(obj));
    }

    /* ---------------- 消息入口 ---------------- */
    function onServerMessage(msg) {
      if (S.intentionalClose) return;
      switch (msg.t) {
        case 'room': onRoom(msg); break;
        case 'start': onStart(msg); break;
        case 'snapshot': onSnapshot(msg); break;
        case 'enter': if (S.inGame && msg.id !== S.myId) { onRemoteEnter(msg); } break;
        case 'spawn': onSpawn(msg); break;
        case 'fire': onRemoteFire(msg); break;
        case 'damage': onDamage(msg); break;
        case 'kill': onKill(msg); break;
        case 'end': onEnd(msg); break;
        case 'error': onServerError(msg); break;
        case 'pong': break;
        default: break;
      }
    }
    function onServerError(msg) {
      setBusy(false);
      if (S.busy) setBusy(false);
      showError(msg.msg || '服务器返回错误');
      if (isShown(UI.lobby)) updateLobby();
    }

    /* ---------------- 房间 / 大厅 ---------------- */
    function onRoom(msg) {
      S.room = msg;
      S.myId = msg.youId || S.myId;
      S.hostId = msg.hostId;
      if (msg.targetKills) G.pvpInfo && (G.pvpInfo.targetKills = msg.targetKills);
      if (msg.state === 'lobby') {
        if (S.inGame) return;
        S.startData = null; S.endInfo = null; S.roundStarted = false;
        stopStateTimer();
        hide(UI.onlineModal); hide(UI.entry); hide(UI.end);
        setBusy(false);
        showLobby();
      } else if (msg.state === 'ended') {
        if (isShown(UI.end)) refreshEndControls();
      } else if (msg.state === 'playing') {
        if (isShown(UI.entry)) refreshEntryText();
      }
    }
    function showLobby() {
      hide(UI.onlineModal); hide(UI.entry); hide(UI.end); hide(UI.dead);
      show(UI.lobby);
      syncOverlayFlag();
      setModalError(''); setLobbyError('');
      updateLobby();
    }
    function updateLobby() {
      if (!S.room) return;
      UI.lobbyCode.textContent = S.room.code;
      clearChildren(UI.lobbyPlayers);
      const players = S.room.players || [];
      for (const p of players) {
        const row = document.createElement('div'); row.className = 'lobby-item';
        const nm = document.createElement('span'); nm.className = 'name'; nm.textContent = p.name;
        const tags = document.createElement('span'); tags.className = 'tags';
        if (p.id === S.myId) { const t = document.createElement('span'); t.className = 'tag you'; t.textContent = '你'; tags.appendChild(t); }
        if (p.id === S.room.hostId) { const t = document.createElement('span'); t.className = 'tag'; t.textContent = '房主'; tags.appendChild(t); }
        row.appendChild(nm); row.appendChild(tags); UI.lobbyPlayers.appendChild(row);
      }
      const host = S.myId === S.room.hostId;
      const canStart = host && players.length >= 2;
      UI.lobbyStart.disabled = !canStart;
      UI.lobbyStart.textContent = canStart ? '开始对战' : (host ? '等待至少 2 人' : '等待房主开始');
      let hint = host
        ? (players.length >= 2 ? '人齐了。开始后每位玩家都要点击一次「进入战场」。' : '把房间号发给朋友，至少 2 人才能开始。')
        : '等待房主开始对战。';
      if (isLocalOnly()) hint += '（当前地址是 localhost；远程朋友请用服务器启动时打印的局域网/公网地址打开）';
      UI.lobbyHint.textContent = hint;
    }
    function refreshEntryText() {
      if (!S.room) return;
      UI.entryCode.textContent = S.room.code;
      UI.entryGoal.textContent = S.room.targetKills || 10;
      UI.entryTime.textContent = Math.round((S.room.timeLimit || 300) / 60);
    }
    function showEntry(startMsg) {
      hide(UI.onlineModal); hide(UI.lobby); hide(UI.end); hide(UI.dead); hide(UI.onlineModal);
      show(UI.entry);
      refreshEntryText();
      UI.entryHint.textContent = '点击下面按钮锁定鼠标并进入战场。对手进入前不会出现在场上。';
      UI.entryEnter.disabled = false;
      syncOverlayFlag();
    }
    function doStart() {
      if (!S.room) return;
      if (S.myId !== S.room.hostId) { showError('只有房主可以开始对战'); return; }
      if (!S.open) { showError('连接已断开，无法开始'); return; }
      S.ws.send(JSON.stringify({ t: 'start' }));
      if (isShown(UI.lobby)) UI.lobbyHint.textContent = '正在开始…';
      if (isShown(UI.end)) UI.endHint.textContent = '正在开始下一局…';
    }
    function copyInvite() {
      if (!S.room) return;
      const url = location.origin + location.pathname + '?room=' + S.room.code;
      const done = () => {
        UI.copyLink.textContent = '已复制';
        if (isLocalOnly()) UI.lobbyHint.textContent = '已复制本机链接。远程朋友请用服务器启动时打印的局域网/公网地址打开，或只把房间号发给他们。';
        setTimeout(() => { if (UI.copyLink) UI.copyLink.textContent = '复制邀请链接'; }, 1400);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(done).catch(() => { UI.lobbyHint.textContent = '复制失败，请手动复制：' + url; });
      } else {
        UI.lobbyHint.textContent = '请手动复制链接：' + url;
      }
    }

    /* ---------------- 对局开始 / 进入 ---------------- */
    function onStart(msg) {
      S.startData = msg; S.latestSnapshot = null; S.endInfo = null; S.roundStarted = true;
      S.inGame = false; S.active = false;
      stopStateTimer();
      clearRemotes();
      setPvpUi(false);
      stopStateTimer();
      if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
      G.locked = false;
      if (G.mode === 'playing') G.debug.toMenu();
      G.paused = false;
      G.pvp = false;
      G.godMode = G.testMode;
      hide(UI.pauseScreen);
      hide(UI.overScreen);
      hide(UI.startScreen);
      hide(UI.dead);
      hide(UI.end);
      hide(UI.lobby);
      hide(UI.onlineModal);
      if (!getMySpawn()) {
        UI.entryHint.textContent = '出生点信息缺失，请离开房间后重试。';
        UI.entryEnter.disabled = true;
      }
      showEntry(msg);
    }
    function enterMatch() {
      const sp = getMySpawn();
      if (!sp || !S.open || S.inGame) { UI.entryHint.textContent = '无法进入：出生点或连接不可用。'; return; }
      if (!S.startData) return;
      hide(UI.entry); syncOverlayFlag();
      G.pvp = true;
      G.godMode = true;
      G.debug.startGame();
      const p = G.player;
      p.pos.set(sp.x, 0, sp.z);
      p.yaw = sp.yaw || 0; p.pitch = 0; p.vel.set(0, 0, 0);
      p.hp = 100; p.dead = false; p.crouching = false; p.crouchT = 0; p.grounded = true;
      p.recoilPitch = 0; p.recoilYaw = 0;
      G.pvpInfo = { timeLeft: S.startData.timeLimit || 300, kills: 0, targetKills: S.startData.targetKills || 10 };
      G.input.fire = false; G.input.ads = false; G.input.keys = Object.create(null);
      const radio = $id('radio');
      if (radio) { radio.classList.add('hidden'); radio.classList.remove('on'); }
      const toast = $id('toast');
      if (toast) { toast.classList.add('hidden'); toast.classList.remove('on'); }
      setPvpUi(true);
      if (UI.boardGoal) UI.boardGoal.textContent = '先到 ' + (S.startData.targetKills || 10) + ' 杀';
      S.inGame = true; S.active = true;
      startStateTimer();
      send({ t: 'enter' });
      if (S.latestSnapshot) applySnapshot(S.latestSnapshot);
      if (UI.entryEnter) UI.entryEnter.disabled = false;
    }

    /* ---------------- 网络对局数据 ---------------- */
    function sendState() {
      if (!S.inGame || !S.open) return;
      const p = G.player;
      send({
        t: 'state',
        pos: [p.pos.x, p.pos.y, p.pos.z],
        yaw: p.yaw, pitch: p.pitch,
        moving: Math.hypot(p.vel.x, p.vel.z) > 0.5,
        crouch: !!p.crouching,
        weapon: G.currentWeapon
      });
    }

    function onSnapshot(msg) {
      S.latestSnapshot = msg;
      if (!S.inGame) return;
      const players = msg.players || [];
      const self = players.find(p => p.id === S.myId);
      if (!self) return;
      if (G.pvpInfo) {
        G.pvpInfo.timeLeft = msg.timeLeft;
        G.pvpInfo.kills = self.kills;
        G.pvpInfo.targetKills = self.targetKills || (S.startData && S.startData.targetKills) || 10;
      }
      if (self.alive) {
        if (G.player.dead) localRespawn(self.pos, self.yaw, true);
        else G.player.hp = self.hp;
      } else {
        if (!G.player.dead) localDie('', false, '', true);
        G.player.hp = 0;
      }
      const presentIds = new Set();
      for (const p of players) {
        if (p.id === S.myId) continue;
        if (!p.present) continue;
        presentIds.add(p.id);
        upsertRemote(p);
      }
      for (const id of [...S.remotes.keys()]) {
        if (!presentIds.has(id)) removeRemote(id);
      }
      updateBoard(players);
    }
    function onRemoteEnter(msg) {
      const p = S.latestSnapshot && S.latestSnapshot.players && S.latestSnapshot.players.find(q => q.id === msg.id);
      if (p) upsertRemote(p);
    }
    function onSpawn(msg) {
      if (msg.id === S.myId) {
        if (S.inGame) localRespawn(msg.pos, msg.yaw, false);
        return;
      }
      if (!S.inGame) return;
      const ri = S.remotes.get(msg.id);
      if (ri) {
        ri.enemy.group.position.set(msg.pos[0], msg.pos[1] || 0, msg.pos[2]);
        ri.targetPos.set(msg.pos[0], msg.pos[1] || 0, msg.pos[2]);
        ri.yaw = msg.yaw || 0; ri.targetYaw = msg.yaw || 0;
        ri.enemy.group.rotation.y = ri.yaw + Math.PI;
        ri.enemy.group.rotation.x = 0;
        ri.alive = true; ri.deadT = 0; ri.hp = msg.hp || 100;
        if (ri.enemy.flash) ri.enemy.flash.visible = false;
      }
    }
    function localRespawn(pos, yaw, fromSummary) {
      const p = G.player;
      if (!p) return;
      const wasDead = p.dead;
      p.dead = false; p.hp = 100; p.vel.set(0, 0, 0);
      p.pos.set(pos[0], pos[1] || 0, pos[2]);
      p.yaw = yaw || 0; p.pitch = 0;
      p.recoilPitch = 0; p.recoilYaw = 0; p.crouching = false; p.crouchT = 0; p.grounded = true;
      p.deathT = 0; p.damageFlash = 0;
      if (G.weapons) {
        for (const k in G.weapons) {
          const w = G.weapons[k];
          w.mag = w.magSize;
          w.reserve = Math.round((w.reserveMax || w.reserve || 0) * 0.5);
          w.lastShot = -10;
        }
      }
      G.reloading = false; G.reloadT = 0; G.switchT = 0; G.adsT = 0;
      hide(UI.dead);
      if (wasDead && S.inGame) G.audio.ui();
    }
    function localDie(byName, head, weapon, fromSnapshot) {
      const p = G.player;
      if (!p) return;
      if (p.dead && !fromSnapshot) return;
      p.dead = true; p.hp = 0;
      p.vel.set(0, 0, 0); p.deathT = 0;
      G.input.fire = false; G.input.ads = false;
      if (G.debug && G.debug.resetCombo) G.debug.resetCombo();
      if (UI.deadInfo) UI.deadInfo.textContent = byName ? ('你被 ' + byName + ' 击倒。') : '你被击倒。';
      show(UI.dead);
      G.audio.hurt();
    }
    function onDamage(msg) {
      if (!S.inGame) return;
      const p = G.player;
      if (p.dead) return;
      p.hp = Math.max(0, Number(msg.hp) || 0);
      if (p.hp <= 0) {
        localDie(msg.byName || '', !!msg.head, msg.weapon);
      } else {
        p.damageFlash = Math.max(p.damageFlash || 0, 0.85);
        p.shake = Math.max(p.shake || 0, 0.18);
        G.audio.hurt();
      }
    }
    function onKill(msg) {
      if (msg.victim && msg.victim.id === S.myId) {
        if (G.player && !G.player.dead) localDie((msg.killer && msg.killer.name) || '', !!msg.head, msg.weapon);
      }
      if (msg.killer && msg.killer.id === S.myId) {
        G.audio.kill(!!msg.head);
        if (G.debug && G.debug.registerKill) G.debug.registerKill(!!msg.head, 0);
      }
    }
    function refreshEndControls() {
      if (!S.endInfo || !S.room) return;
      const host = S.myId === S.room.hostId;
      const count = S.room.players ? S.room.players.length : 1;
      UI.endAgain.style.display = host ? '' : 'none';
      UI.endAgain.disabled = count < 2;
      UI.endHint.textContent = host
        ? (count >= 2 ? '点击「再来一局」会重新分配出生点，所有人需要再点一次进入战场。' : '至少需要 2 名玩家才能再来一局。')
        : '等待房主开始下一局，或离开房间。';
      UI.endAgain.textContent = '再来一局';
    }
    function onEnd(msg) {
      S.endInfo = msg; S.inGame = false; S.active = false; S.roundStarted = false;
      stopStateTimer();
      setPvpUi(false);
      hide(UI.entry); hide(UI.dead); hide(UI.lobby); hide(UI.pauseScreen);
      hide(UI.onlineModal);
      G.input.fire = false; G.input.ads = false;
      if (G.paused) { G.paused = false; }
      G.audio.setPaused(false);
      // 先改 mode，再释放鼠标，避免触发暂停
      if (G.mode === 'playing') G.mode = 'over';
      G.paused = false;
      G.locked = false;
      if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
      G.weaponLight.intensity = 0;
      if (G.muzzleLight) G.muzzleLight.intensity = 0;
      for (const k in G.weapons) { const w = G.weapons[k]; if (w.group) w.group.visible = false; if (w.flash) w.flash.visible = false; }
      const scores = msg.scores || [];
      const winnerIds = msg.winnerIds || [];
      const winners = winnerIds.map(id => { const s = scores.find(x => x.id === id); return s ? s.name : '?'; });
      const reasonText = msg.reason === 'time' ? '时间到' : (msg.reason === 'opponent_left' ? '对手已离开' : '达到击杀目标');
      UI.endDesc.textContent = (winners.length ? winners.join('、') + ' 获胜' : '对局结束') + ' · ' + reasonText;
      clearChildren(UI.endScores);
      const sorted = scores.slice().sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
      sorted.forEach((s, i) => {
        const row = document.createElement('div');
        row.className = 'end-row' + (winnerIds.includes(s.id) ? ' win' : '') + (s.id === S.myId ? ' me' : '');
        const rank = document.createElement('span'); rank.className = 'rank'; rank.textContent = String(i + 1);
        const name = document.createElement('span'); name.className = 'ename'; name.textContent = s.name + (s.id === S.myId ? '（你）' : '');
        const k = document.createElement('span'); k.className = 'ek'; k.textContent = s.kills + ' 杀';
        const d = document.createElement('span'); d.className = 'ed'; d.textContent = s.deaths + ' 死';
        row.appendChild(rank); row.appendChild(name); row.appendChild(k); row.appendChild(d);
        UI.endScores.appendChild(row);
      });
      show(UI.end);
      syncOverlayFlag();
      refreshEndControls();
      clearLabels();
    }
    function clearLabels() {
      for (const [, ri] of S.remotes) if (ri.label) ri.label.style.display = 'none';
    }

    /* ---------------- 远程玩家模型 ---------------- */
    function upsertRemote(p) {
      let ri = S.remotes.get(p.id);
      if (!ri) {
        const e = new Enemy(G, 'grunt', p.pos[0], p.pos[2]);
        e.spawnT = 0; e.dead = false;
        e.group.scale.setScalar(e.scale);
        const pos = new THREE.Vector3(p.pos[0], p.pos[1] || 0, p.pos[2]);
        e.group.position.copy(pos);
        const yaw = Number.isFinite(p.yaw) ? p.yaw : 0;
        e.group.rotation.y = yaw + Math.PI;
        const label = document.createElement('div'); label.className = 'plabel';
        const nameEl = document.createElement('span'); nameEl.className = 'pname'; nameEl.textContent = p.name || '玩家';
        nameEl.style.color = nameColor(p.name || '玩家');
        const bar = document.createElement('span'); bar.className = 'pbar';
        const fill = document.createElement('i'); fill.style.background = nameColor(p.name || '玩家');
        bar.appendChild(fill); label.appendChild(nameEl); label.appendChild(bar);
        UI.worldLabels.appendChild(label);
        ri = {
          enemy: e, label, nameEl, barFill: fill, name: p.name || '玩家',
          targetPos: pos.clone(), yaw, targetYaw: yaw, hp: p.hp == null ? 100 : p.hp,
          alive: p.alive !== false, present: true, moving: !!p.moving, crouch: !!p.crouch,
          deadT: 0, flashT: 0, wasAlive: p.alive !== false
        };
        S.remotes.set(p.id, ri);
      } else {
        const wasAlive = ri.alive;
        ri.name = p.name || ri.name;
        if (ri.nameEl.textContent !== ri.name) { ri.nameEl.textContent = ri.name; ri.nameEl.style.color = nameColor(ri.name); ri.barFill.style.background = nameColor(ri.name); }
        if (Array.isArray(p.pos) && p.pos.length >= 3) ri.targetPos.set(p.pos[0], p.pos[1] || 0, p.pos[2]);
        if (Number.isFinite(p.yaw)) ri.targetYaw = p.yaw;
        ri.hp = p.hp == null ? ri.hp : p.hp;
        ri.alive = p.alive !== false;
        ri.present = p.present !== false;
        ri.moving = !!p.moving;
        ri.crouch = !!p.crouch;
        if (ri.alive && !wasAlive) {
          ri.deadT = 0; ri.enemy.group.rotation.x = 0;
          ri.enemy.group.position.copy(ri.targetPos);
          ri.yaw = ri.targetYaw;
          ri.enemy.group.rotation.y = ri.yaw + Math.PI;
        }
        if (!ri.alive && wasAlive) ri.deadT = 0;
      }
    }
    function removeRemote(id) {
      const ri = S.remotes.get(id);
      if (!ri) return;
      if (ri.label && ri.label.parentNode) ri.label.parentNode.removeChild(ri.label);
      try { ri.enemy.dispose(); } catch (e) {}
      S.remotes.delete(id);
    }
    function clearRemotes() {
      for (const id of [...S.remotes.keys()]) removeRemote(id);
      if (UI.worldLabels) clearChildren(UI.worldLabels);
    }
    function applySnapshot(msg) {
      if (!msg) return;
      onSnapshot(msg);
    }

    // 对局中每一帧更新远程玩家表现
    function tick(dt) {
      if (!S.inGame) return;
      G.camera.updateMatrixWorld(true);
      if (S.room && G.pvpInfo) {
        // 计时由 snapshot 更新
      }
      for (const [, ri] of S.remotes) {
        const e = ri.enemy;
        if (!e || !e.group) continue;
        const dist = e.group.position.distanceTo(ri.targetPos);
        const k = U.clamp(dt * (dist > 3 ? 16 : 11), 0, 1);
        e.group.position.lerp(ri.targetPos, k);
        let dy = ri.targetYaw - ri.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        ri.yaw += dy * Math.min(1, dt * 12);
        e.group.rotation.y = ri.yaw + Math.PI;

        if (ri.alive) {
          if (ri.deadT > 0) { ri.deadT = 0; e.group.rotation.x = 0; }
          if (e._animateSoldier) e._animateSoldier(dt, ri.moving ? 1 : 0);
        } else {
          ri.deadT += dt;
          e.group.rotation.x = -Math.PI / 2 * U.smooth(Math.min(1, ri.deadT / 0.42));
        }
        if (ri.flashT > 0) {
          ri.flashT -= dt;
          if (ri.flashT <= 0 && e.flash) e.flash.visible = false;
        }
        const label = ri.label;
        if (!label) continue;
        if (!ri.alive || !ri.present || G.mode !== 'playing' || G.player.dead) { label.style.display = 'none'; continue; }
        tmpA.set(e.group.position.x, (e.headY || 1.64) + e.group.position.y + 0.28, e.group.position.z);
        const distance = tmpA.distanceTo(G.camera.position);
        tmpB.copy(tmpA).project(G.camera);
        const onScreen = tmpB.z > -1 && tmpB.z < 1 && tmpB.x > -1.08 && tmpB.x < 1.08 && tmpB.y > -1.08 && tmpB.y < 1.2 && distance < 62;
        if (!onScreen) { label.style.display = 'none'; continue; }
        label.style.display = 'block';
        label.style.left = ((tmpB.x * 0.5 + 0.5) * window.innerWidth).toFixed(0) + 'px';
        label.style.top = ((-tmpB.y * 0.5 + 0.5) * window.innerHeight).toFixed(0) + 'px';
        const hp = U.clamp((ri.hp == null ? 100 : ri.hp) / 100, 0, 1);
        if (ri.barFill) ri.barFill.style.width = (hp * 100).toFixed(0) + '%';
      }
    }

    function hitTest(origin, dir, maxDist) {
      if (!S.active) return null;
      let best = null;
      for (const [id, ri] of S.remotes) {
        if (!ri.alive || !ri.present) continue;
        const h = ri.enemy.hitTest(origin, dir, best ? best.t : maxDist);
        if (h && h.t < (best ? best.t : maxDist)) best = { t: h.t, head: h.head, id };
      }
      return best;
    }
    function onLocalFire(data) {
      if (!S.active || !S.inGame || !S.open) return;
      send({
        t: 'fire', weapon: data.weapon,
        origin: data.origin, dir: data.dir,
        hit: data.hit || null
      });
    }
    function onRemoteFire(msg) {
      if (!S.inGame) return;
      if (msg.from === S.myId) return;
      const ri = S.remotes.get(msg.from);
      if (!ri || !ri.enemy) return;
      const e = ri.enemy;
      if (e.flash) {
        e.flash.visible = true;
        if (e.flash.material) e.flash.material.rotation = Math.random() * Math.PI * 2;
        e.flash.scale.setScalar(0.5 * (0.8 + Math.random() * 0.35));
        ri.flashT = 0.06;
      }
      e.muzzleAnchor && e.muzzleAnchor.getWorldPosition(tmpC);
      if (!e.muzzleAnchor) tmpC.copy(e.group.position).add(UP);
      const dir = new THREE.Vector3(
        Array.isArray(msg.dir) ? msg.dir[0] : 0,
        Array.isArray(msg.dir) ? msg.dir[1] : 0,
        Array.isArray(msg.dir) ? msg.dir[2] : -1
      );
      if (dir.lengthSq() < 1e-5) dir.set(0, 0, -1);
      dir.normalize();
      tmpA.copy(tmpC);
      tmpB.copy(tmpC).addScaledVector(dir, 80);
      const wh = G.world.raycast(tmpA, dir, 80);
      if (wh) tmpB.copy(tmpA).addScaledVector(dir, wh.t);
      G.fx.tracers.spawn(tmpA, tmpB, msg.weapon === 'pistol' ? 0xffe0a8 : 0xffc88a, 0.05);
      if (G.fx.muzzleSmoke) G.fx.muzzleSmoke(tmpA, dir);
      const pan = G.panFor(e.group.position.x, e.group.position.z);
      const dist = e.group.position.distanceTo(G.camera.position);
      const vol = U.clamp(1.15 - dist / 40, 0.1, 1) * 0.85;
      G.audio.shot(msg.weapon === 'pistol' ? 'pistol' : 'enemy', vol, pan);
    }

    /* ---------------- 计分板 ---------------- */
    function updateBoard(players) {
      if (!UI.board) return;
      const goal = (S.startData && S.startData.targetKills) || 10;
      const sorted = players.slice().sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
      const key = sorted.map(p => [p.id, p.name, p.kills, p.deaths, p.alive, p.present].join(':')).join('|') + '|' + goal;
      if (key === S.boardKey) return;
      S.boardKey = key;
      if (UI.boardGoal) UI.boardGoal.textContent = '先到 ' + goal + ' 杀';
      clearChildren(UI.boardRows);
      for (const p of sorted) {
        const row = document.createElement('div');
        row.className = 'pvp-row' + (p.id === S.myId ? ' me' : '') + ((!p.alive && p.present) ? ' dead' : '');
        const nm = document.createElement('span'); nm.className = 'pname';
        nm.textContent = p.name + (p.present ? '' : '（未进入）');
        const kd = document.createElement('span'); kd.className = 'pkd';
        kd.textContent = p.kills + ' / ' + p.deaths;
        row.appendChild(nm); row.appendChild(kd);
        UI.boardRows.appendChild(row);
      }
    }

    /* ---------------- 离开房间 / 断线 ---------------- */
    function resetLocalAfterOnline() {
      stopStateTimer();
      clearRemotes();
      setPvpUi(false);
      hide(UI.dead); hide(UI.entry); hide(UI.lobby); hide(UI.end); hide(UI.onlineModal); hide(UI.pauseScreen);
      S.inGame = false; S.active = false; S.roundStarted = false;
      S.endInfo = null; S.startData = null; S.latestSnapshot = null;
      G.pvp = false;
      G.onlineOverlay = false;
      if (G.godMode !== G.testMode) G.godMode = G.testMode;
      S.boardKey = ''; S.scoreKey = '';
    }
    function leaveRoom() {
      if (!S.room && !S.open) {
        if (G.pvp || S.inGame) { resetLocalAfterOnline(); try { G.debug.toMenu(); } catch (e) {} }
        hideAllOnlineOverlays();
        return;
      }
      S.intentionalClose = true;
      if (S.open && S.ws && S.ws.readyState === 1) { try { S.ws.send(JSON.stringify({ t: 'leave' })); } catch (e) {} }
      if (S.ws) { try { S.ws.close(); } catch (e) {} }
      S.ws = null; S.open = false; S.room = null; S.myId = null; S.hostId = null;
      resetLocalAfterOnline();
      G.debug.toMenu();
    }
    function leaveToMenu() {
      leaveRoom();
    }
    function handleDisconnect(message) {
      const wasRoom = !!S.room;
      S.room = null; S.myId = null; S.hostId = null;
      resetLocalAfterOnline();
      if (G.mode === 'playing' || G.mode === 'over' || G.mode === 'paused') {
        try { G.debug.toMenu(); } catch (e) {}
      }
      if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
      hideAllOnlineOverlays();
      if (G.mode === 'menu') {
        openOnlineModal(message || '连接已断开');
      } else {
        setModalError(message || '连接已断开');
      }
    }

    /* ---------------- DOM 事件 ---------------- */
    UI.onlineBtn.addEventListener('click', () => openOnlineModal());
    UI.onlineClose.addEventListener('click', closeOnlineModal);
    UI.create.addEventListener('click', doCreate);
    UI.join.addEventListener('click', doJoin);
    UI.code.addEventListener('input', () => { UI.code.value = codeValue(); });
    UI.lobbyStart.addEventListener('click', doStart);
    UI.lobbyLeave.addEventListener('click', leaveRoom);
    UI.lobbyClose.addEventListener('click', leaveRoom);
    UI.entryEnter.addEventListener('click', enterMatch);
    UI.entryLeave.addEventListener('click', leaveRoom);
    UI.endAgain.addEventListener('click', doStart);
    UI.endLeave.addEventListener('click', leaveRoom);
    UI.copyLink.addEventListener('click', copyInvite);
    G.renderer.domElement.addEventListener('click', () => {
      if (G.pvp && S.inGame && G.mode === 'playing' && !G.player.dead && !G.locked && !G.paused && !G.testMode) G.debug.requestLock();
    });
    UI.name.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); doCreate(); } });
    UI.code.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); doJoin(); } });

    // 联机界面打开时，Enter 不能落到主菜单的「进入堆场」上
    document.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      if (!(isShown(UI.onlineModal) || isShown(UI.lobby) || isShown(UI.entry) || isShown(UI.end))) return;
      e.stopImmediatePropagation();
      if (e.target === UI.name) { e.preventDefault(); doCreate(); }
      else if (e.target === UI.code) { e.preventDefault(); doJoin(); }
      else if (e.target === UI.lobbyStart || e.target === UI.endAgain) { e.preventDefault(); doStart(); }
    }, true);

    if (!S.canOnline) {
      UI.onlineHint.textContent = '当前是直接双击打开（file://），无法联机。请运行 npm start，再用 http://localhost:8080/ 打开。';
    }
    const urlRoom = new URLSearchParams(location.search).get('room');
    if (urlRoom) {
      UI.code.value = urlRoom.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
      openOnlineModal();
    }
    setBusy(false);
  }
})();
