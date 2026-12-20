'use strict';
/* ============================================================
 *  game.js — 泊位七 / BERTH 07
 *  冷峻战术向主循环：玩家、武器手感、波次、HUD、界面流程
 * ============================================================ */
(async function () {
const $id = id => document.getElementById(id);
const canvas = $id('game-canvas');
const SETTINGS_KEY = 'berth07.settings.v1';
const BEST_KEY = 'berth07.best.v1';
const URL_PARAMS = new URLSearchParams(location.search);
const TEST_MODE = URL_PARAMS.has('test');
const SHOWFRAME = URL_PARAMS.has('showframe');
const DIAG = [];
let MODELS = null;
function b64ToBuffer(b64) {
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}
function parseGLB(base64) {
  return new Promise((resolve, reject) => {
    try {
      new GLTFLoader().parse(b64ToBuffer(base64), '', resolve, reject);
    } catch (e) {
      reject(e);
    }
  });
}
async function loadModels() {
  const A = window.BERTH_ASSETS || {};
  if (!A.soldier || !A.swat || !A.m4) throw new Error('模型资源缺失：assets/models/*.js 未加载');
  const gltfs = await Promise.all([parseGLB(A.soldier), parseGLB(A.swat), parseGLB(A.m4)]);
  const soldierGltf = gltfs[0], swatGltf = gltfs[1], m4Gltf = gltfs[2];

  function normalizeCharacter(root, height) {
    root.updateMatrixWorld(true);
    let box = new THREE.Box3().setFromObject(root);
    const h = box.max.y - box.min.y;
    root.scale.multiplyScalar(height / h);
    root.updateMatrixWorld(true);
    box = new THREE.Box3().setFromObject(root);
    const c = box.getCenter(new THREE.Vector3());
    root.position.x -= c.x;
    root.position.z -= c.z;
    root.position.y -= box.min.y;
    root.updateMatrixWorld(true);
    root.traverse(o => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = false;
        o.frustumCulled = false;
      }
    });
    return root;
  }
  function headBoneY(root) {
    let y = null;
    root.traverse(o => {
      if (o.isBone && y === null && /^head$/i.test(o.name)) {
        const p = new THREE.Vector3();
        o.getWorldPosition(p);
        y = p.y;
      }
    });
    return y;
  }
  function farthestForward(root) {
    root.updateMatrixWorld(true);
    let best = null;
    const v = new THREE.Vector3();
    root.traverse(o => {
      if (!o.isMesh || !o.geometry) return;
      const pa = o.geometry.attributes.position;
      if (!pa) return;
      for (let i = 0; i < pa.count; i++) {
        v.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld);
        if (!best || v.z > best.z) {
          if (!best) best = new THREE.Vector3();
          best.copy(v);
        }
      }
    });
    return best || new THREE.Vector3(0, 1.35, 0.55);
  }

  // 人物模型统一按身高 1.85m 归一化，脚底在 y=0
  const soldierRoot = normalizeCharacter(soldierGltf.scene, 1.85);
  const swatRoot = normalizeCharacter(swatGltf.scene, 1.85);
  const sHead = headBoneY(soldierRoot);
  const swatHead = headBoneY(swatRoot);
  let m4Box = null;
  soldierRoot.traverse(o => {
    if (o.isMesh && /^M4$/i.test(o.name || '')) {
      o.updateWorldMatrix(true, false);
      m4Box = new THREE.Box3().setFromObject(o);
    }
  });
  const soldierMuzzle = m4Box
    ? new THREE.Vector3((m4Box.min.x + m4Box.max.x) / 2, (m4Box.min.y + m4Box.max.y) / 2, m4Box.max.z - 0.01)
    : new THREE.Vector3(0, 1.45, 0.72);

  // ---- M4：提亮过暗的原材质，统一为枪灰色 ----
  const gunColors = { Main: 0x4a5057, MainDark: 0x2a2e32, MainLight: 0x5f666d };
  m4Gltf.scene.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = false;
    o.receiveShadow = false;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m) continue;
      m.color.setHex(gunColors[m.name] || 0x444a50);
      m.metalness = 0.55;
      m.roughness = 0.45;
      m.envMapIntensity = 1.0;
      m.emissive.setHex(0x0a0c0e);
      m.emissiveIntensity = 1;
      m.needsUpdate = true;
    }
  });
  function normalizeGun(srcScene, targetLen, yaw) {
    const outer = new THREE.Group();
    outer.add(srcScene);
    srcScene.updateMatrixWorld(true);
    let b = new THREE.Box3().setFromObject(srcScene);
    const size = b.getSize(new THREE.Vector3());
    const k = targetLen / size.x; // 枪械长轴在 X
    outer.scale.setScalar(k);
    outer.rotation.y = yaw;
    outer.updateMatrixWorld(true);
    b = new THREE.Box3().setFromObject(outer);
    const cc = b.getCenter(new THREE.Vector3());
    outer.position.sub(cc);
    outer.updateMatrixWorld(true);
    return outer;
  }
  const gunPlayer = normalizeGun(m4Gltf.scene.clone(true), 0.98, Math.PI / 2);
  const gunEnemy = normalizeGun(m4Gltf.scene.clone(true), 0.82, -Math.PI / 2);
  return {
    soldierTemplate: soldierRoot,
    swatTemplate: swatRoot,
    swatAnimations: swatGltf.animations || [],
    gunPlayer, gunEnemy,
    soldierHeadY: sHead ? sHead + 0.1 : 1.7,
    soldierBodyTop: sHead ? sHead - 0.04 : 1.58,
    soldierMuzzle,
    swatHeadY: swatHead ? swatHead + 0.1 : 1.7,
    swatBodyTop: swatHead ? swatHead - 0.04 : 1.58
  };
}
const _consoleError = console.error.bind(console);
console.error = (...args) => {
  DIAG.push(args.map(a => String(a)).join(' '));
  _consoleError(...args);
};

const el = {
  start: $id('start-screen'), hud: $id('hud'), pause: $id('pause-screen'), over: $id('gameover-screen'),
  help: $id('help-modal'), settings: $id('settings-modal'), fatal: $id('fatal'),
  btnStart: $id('btn-start'), btnSettings: $id('btn-settings'), btnHelp: $id('btn-help'),
  btnResume: $id('btn-resume'), btnPauseSettings: $id('btn-pause-settings'), btnPauseRestart: $id('btn-pause-restart'), btnPauseMenu: $id('btn-pause-menu'),
  btnAgain: $id('btn-again'), btnGoMenu: $id('btn-go-menu'),
  menuQuality: $id('menu-quality'),
  setQuality: $id('set-quality'), setSens: $id('set-sens'), setVol: $id('set-vol'), sensVal: $id('sens-val'), volVal: $id('vol-val'),
  healthFill: $id('health-fill'), healthNum: $id('health-num'),
  waveLabel: $id('wave-label'), waveSub: $id('wave-sub'), fpsVal: $id('fps-val'),
  hudKicker: document.querySelector('.hud-kicker'),
  crosshair: $id('crosshair'), hitmarker: $id('hitmarker'),
  weaponName: $id('weapon-name'), magCount: $id('mag-count'), reserveCount: $id('reserve-count'), ammoHint: $id('ammo-hint'),
  radio: $id('radio'), toast: $id('toast'),
  vignette: $id('vignette'), damageDirs: $id('damage-dirs'),
  goDesc: $id('go-desc'), goKills: $id('go-kills'), goHeadshots: $id('go-headshots'), goAccuracy: $id('go-accuracy'),
  goTime: $id('go-time'), goBest: $id('go-best'), goCombo: $id('go-combo'), goScore: $id('go-score'),
  combo: $id('combo'), comboTitle: $id('combo-title'), comboCount: $id('combo-count'), comboFill: $id('combo-fill')
};

/* ---------------- 设置 ---------------- */
function loadSettings() {
  const s = { quality: 'auto', sensitivity: 1, volume: 70 };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) Object.assign(s, JSON.parse(raw));
  } catch (e) { /* ignore */ }
  if (!['auto', 'low', 'medium', 'high'].includes(s.quality)) s.quality = 'auto';
  s.sensitivity = U.clamp(Number(s.sensitivity) || 1, 0.4, 2.2);
  s.volume = U.clamp(Number(s.volume) || 70, 0, 100);
  return s;
}
function saveSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ }
}
function getBest() {
  try { return parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; } catch (e) { return 0; }
}
function setBest(v) {
  try { localStorage.setItem(BEST_KEY, String(v)); } catch (e) { /* ignore */ }
}

const settings = loadSettings();

function detectSoftwareGPU() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return /llvmpipe|swiftshader|softpipe|software/i.test(name);
  } catch (e) { return false; }
}
function baseQualityForAuto() {
  const cores = navigator.hardwareConcurrency || 8;
  const mem = navigator.deviceMemory || 8;
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  if (mobile || cores <= 4 || mem <= 4) return 'low';
  return 'medium';
}

let initialEff = settings.quality === 'auto' ? baseQualityForAuto() : settings.quality;
if (settings.quality === 'auto' && detectSoftwareGPU()) initialEff = 'low';

const QUALITY = {
  low: { label: '低', scale: 0.8, dprCap: 1, alive: 5 },
  medium: { label: '中', scale: 1, dprCap: 1, alive: 6 },
  high: { label: '高', scale: 1, dprCap: 1.5, alive: 8 }
};

/* ---------------- 渲染器 ---------------- */
let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: initialEff !== 'low',
    powerPreference: 'high-performance',
    stencil: false,
    preserveDrawingBuffer: TEST_MODE || SHOWFRAME
  });
} catch (err) {
  el.fatal.classList.remove('hidden');
  el.fatal.textContent = '无法启动 WebGL 渲染器：' + (err && err.message ? err.message : err) +
    '\n请使用较新的 Chrome / Edge / Firefox，并确认浏览器已开启硬件加速。';
  throw err;
}
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.5;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1));
renderer.setSize(window.innerWidth, window.innerHeight, false);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(80, window.innerWidth / window.innerHeight, 0.05, 600);
camera.rotation.order = 'YXZ';
scene.add(camera);

el.menuQuality.textContent = '正在载入模型…';
MODELS = await loadModels();

const audio = new SFX();
audio.setVolume(settings.volume / 100);
const world = new World(scene, renderer, initialEff);
const fx = new FX(scene, camera);

/* ---------------- 枪械视图模型 ---------------- */
function buildGunAssets() {
  const metal = new THREE.MeshStandardMaterial({ color: 0x3b4249, metalness: 0.82, roughness: 0.36, envMapIntensity: 1.15, emissive: 0x1a1d20, emissiveIntensity: 0.85 });
  const polymer = new THREE.MeshStandardMaterial({ color: 0x202428, metalness: 0.12, roughness: 0.74, envMapIntensity: 0.55, emissive: 0x0c0e10, emissiveIntensity: 0.85 });
  const fde = new THREE.MeshStandardMaterial({ color: 0x6f604b, metalness: 0.26, roughness: 0.64, envMapIntensity: 0.65, emissive: 0x211b14, emissiveIntensity: 0.85 });
  const glove = new THREE.MeshStandardMaterial({ color: 0x3a342d, roughness: 0.93, metalness: 0.02, envMapIntensity: 0.3 });
  const glass = new THREE.MeshBasicMaterial({ color: 0x18222b, transparent: true, opacity: 0.36, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
  const lensMat = new THREE.MeshStandardMaterial({ color: 0x4a535c, roughness: 0.3, metalness: 0.55, envMapIntensity: 0.8 });

  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const cyl = (r1, r2, h, seg) => new THREE.CylinderGeometry(r1, r2, h, seg || 10);

  function add(g, geo, mat, x, y, z, rx, ry, rz) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    if (rx || ry || rz) m.rotation.set(rx || 0, ry || 0, rz || 0);
    m.castShadow = false;
    m.receiveShadow = false;
    g.add(m);
    return m;
  }
  function makeFlash(scale) {
    const mat = new THREE.MeshBasicMaterial({
      map: Tex.muzzle(), transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false, color: 0xffe2c0
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    m.renderOrder = 999;
    m.scale.setScalar(scale);
    m.visible = false;
    return m;
  }
  // ---------- 步枪 ----------
  const rifle = new THREE.Group();
  add(rifle, box(0.08, 0.11, 0.5), metal, 0, 0, 0);
  add(rifle, box(0.065, 0.085, 0.34), fde, 0, 0.003, -0.37);
  add(rifle, cyl(0.012, 0.012, 0.34, 8), metal, 0, 0.02, -0.69, Math.PI / 2);
  add(rifle, cyl(0.023, 0.02, 0.09, 8), metal, 0, 0.02, -0.89, Math.PI / 2);
  add(rifle, box(0.05, 0.13, 0.06), polymer, 0, -0.115, 0.16, 0.28);
  const rifleMag = add(rifle, box(0.042, 0.2, 0.085), polymer, 0, -0.155, -0.03, 0.12);
  add(rifle, box(0.028, 0.02, 0.52), metal, 0, 0.067, -0.1);
  add(rifle, box(0.04, 0.03, 0.13), metal, 0, 0.087, -0.07);
  // 红点瞄具
  add(rifle, box(0.062, 0.008, 0.1), metal, 0, 0.155, -0.07);
  add(rifle, box(0.062, 0.008, 0.1), metal, 0, 0.111, -0.07);
  add(rifle, box(0.008, 0.052, 0.1), metal, -0.027, 0.133, -0.07);
  add(rifle, box(0.008, 0.052, 0.1), metal, 0.027, 0.133, -0.07);
  add(rifle, new THREE.PlaneGeometry(0.048, 0.044), glass, 0, 0.133, -0.016);
  // 枪灯
  add(rifle, cyl(0.022, 0.022, 0.11, 10), metal, 0.052, -0.005, -0.43, Math.PI / 2);
  add(rifle, cyl(0.0235, 0.0235, 0.01, 10), lensMat, 0.052, -0.005, -0.49, Math.PI / 2);
  add(rifle, box(0.04, 0.11, 0.055), polymer, 0, -0.06, -0.38);
  // 手与手臂
  add(rifle, box(0.08, 0.09, 0.11), glove, 0, -0.09, 0.155);
  add(rifle, box(0.075, 0.06, 0.12), glove, 0, -0.035, -0.37);
  rifle.scale.setScalar(0.88);
  const rifleMuzzle = new THREE.Object3D();
  rifleMuzzle.position.set(0, 0.02, -0.935);
  rifle.add(rifleMuzzle);
  const rifleFlash = makeFlash(0.42);
  rifleFlash.position.copy(rifleMuzzle.position);
  rifle.add(rifleFlash);
  camera.add(rifle);
  rifle.visible = false;

  // ---------- 手枪 ----------
  const pistol = new THREE.Group();
  add(pistol, box(0.045, 0.065, 0.26), metal, 0, 0.02, -0.02);
  add(pistol, box(0.042, 0.045, 0.22), polymer, 0, -0.04, 0.0);
  add(pistol, cyl(0.011, 0.011, 0.06, 8), metal, 0, 0.02, -0.17, Math.PI / 2);
  add(pistol, box(0.04, 0.18, 0.075), polymer, 0, -0.13, 0.09, 0.2);
  add(pistol, box(0.01, 0.015, 0.02), metal, 0, 0.06, -0.13);
  add(pistol, box(0.012, 0.018, 0.02), metal, 0, 0.06, 0.08);
  add(pistol, box(0.047, 0.012, 0.05), fde, 0, 0.025, 0.04);
  add(pistol, box(0.08, 0.09, 0.11), glove, 0, -0.105, 0.11);
  add(pistol, box(0.075, 0.06, 0.1), glove, 0, -0.055, 0.01);
  pistol.scale.setScalar(1.0);
  const pistolMuzzle = new THREE.Object3D();
  pistolMuzzle.position.set(0, 0.02, -0.22);
  pistol.add(pistolMuzzle);
  const pistolFlash = makeFlash(0.28);
  pistolFlash.position.copy(pistolMuzzle.position);
  pistol.add(pistolFlash);
  camera.add(pistol);
  pistol.visible = false;

  // ---------- M870 泵动霰弹枪（单机专属） ----------
  const shotgun = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x4a3527, roughness: 0.72, metalness: 0.08, envMapIntensity: 0.35 });
  const shellMat = new THREE.MeshStandardMaterial({ color: 0x74231a, roughness: 0.68, metalness: 0.22, envMapIntensity: 0.35 });
  add(shotgun, box(0.09, 0.125, 0.30), metal, 0, 0.02, -0.04);
  add(shotgun, cyl(0.021, 0.021, 0.62, 10), metal, 0, 0.052, -0.50, Math.PI / 2);
  add(shotgun, cyl(0.0235, 0.0235, 0.47, 10), metal, 0, 0.004, -0.42, Math.PI / 2);
  add(shotgun, cyl(0.028, 0.028, 0.10, 10), polymer, 0, 0.052, -0.74, Math.PI / 2);
  add(shotgun, box(0.082, 0.115, 0.24), wood, 0, -0.005, 0.20, -0.08);
  add(shotgun, box(0.092, 0.15, 0.045), polymer, 0, -0.045, 0.32, -0.08);
  add(shotgun, box(0.028, 0.015, 0.24), metal, 0, 0.096, -0.05);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.0035, 5, 10), metal);
  ring.position.set(0, 0.126, -0.12);
  shotgun.add(ring);
  add(shotgun, box(0.008, 0.042, 0.014), metal, 0, 0.112, -0.77);
  const pump = new THREE.Group();
  pump.position.set(0, 0.004, -0.34);
  shotgun.add(pump);
  add(pump, box(0.085, 0.08, 0.20), wood, 0, 0, 0);
  for (let i = -1; i <= 1; i++) add(pump, box(0.09, 0.012, 0.018), metal, 0, 0, i * 0.062);
  add(pump, box(0.078, 0.09, 0.11), glove, -0.005, -0.055, 0.0);
  add(shotgun, box(0.075, 0.11, 0.085), glove, 0.005, -0.10, 0.10);
  for (let i = 0; i < 3; i++) {
    add(shotgun, cyl(0.013, 0.013, 0.06, 6), shellMat, -0.058, 0.045, -0.13 + i * 0.055);
    add(shotgun, cyl(0.014, 0.014, 0.012, 6), metal, -0.058, 0.045, -0.163 + i * 0.055);
  }
  shotgun.scale.setScalar(0.92);
  const shotgunMuzzle = new THREE.Object3D();
  shotgunMuzzle.position.set(0, 0.052, -0.825);
  shotgun.add(shotgunMuzzle);
  const shotgunFlash = makeFlash(0.9);
  shotgunFlash.position.copy(shotgunMuzzle.position);
  shotgun.add(shotgunFlash);
  camera.add(shotgun);
  shotgun.visible = false;

  return {
    rifle: { group: rifle, muzzle: rifleMuzzle, flash: rifleFlash, mag: rifleMag },
    pistol: { group: pistol, muzzle: pistolMuzzle, flash: pistolFlash, mag: null },
    shotgun: { group: shotgun, muzzle: shotgunMuzzle, flash: shotgunFlash, mag: null, pump, pumpBaseZ: pump.position.z }
  };
}
const gunAssets = buildGunAssets();

// 第一人称：从下载的士兵模型上裁出真实手臂 + 步枪，不再用方块拼手
(function replaceRifleViewmodel() {
  function buildArmsModel() {
    const root = SkeletonUtils.clone(MODELS.soldierTemplate);
    root.updateMatrixWorld(true);
    const armRe = /(shoulder|arm|forearm|hand|thumb|index|middle|ring|pinky)/i;
    const matCache = new Map();
    root.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = false;
      o.receiveShadow = false;
      o.frustumCulled = false;
      if (/^M4/i.test(o.name || '')) return;
      if (!o.isSkinnedMesh || !o.geometry.attributes.skinIndex || !o.skeleton) {
        o.visible = false;
        return;
      }
      const armBone = o.skeleton.bones.map(b => armRe.test(b.name || ''));
      const si = o.geometry.attributes.skinIndex;
      const sw = o.geometry.attributes.skinWeight;
      const n = o.geometry.attributes.position.count;
      const score = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let s = 0;
        for (let k = 0; k < 4; k++) {
          if (armBone[si.getComponent(i, k)]) s += sw.getComponent(i, k);
        }
        score[i] = s;
      }
      const src = o.geometry;
      const keep = [];
      if (src.index) {
        const ia = src.index.array;
        for (let i = 0; i < ia.length; i += 3) {
          const a = ia[i], b = ia[i + 1], c = ia[i + 2];
          if ((score[a] + score[b] + score[c]) / 3 > 0.62) keep.push(a, b, c);
        }
      } else {
        for (let i = 0; i < n; i += 3) {
          if ((score[i] + score[i + 1] + score[i + 2]) / 3 > 0.62) keep.push(i, i + 1, i + 2);
        }
      }
      if (!keep.length) {
        o.visible = false;
        return;
      }
      const g = src.clone();
      g.setIndex(keep);
      o.geometry = g;
    });
    root.traverse(o => {
      if (!o.isMesh || o.visible === false) return;
      const srcMat = Array.isArray(o.material) ? o.material : [o.material];
      const clones = srcMat.map(m => {
        let c = matCache.get(m.uuid);
        if (!c) {
          c = m.clone();
          c.side = THREE.DoubleSide;
          c.envMapIntensity = 0.38;
          c.color.multiply(new THREE.Color(0.72, 0.75, 0.69));
          matCache.set(m.uuid, c);
        }
        return c;
      });
      o.material = Array.isArray(o.material) ? clones : clones[0];
    });
    return root;
  }

  const outer = new THREE.Group();
  const armsBase = new THREE.Group();
  armsBase.add(buildArmsModel());
  armsBase.rotation.y = Math.PI;
  armsBase.position.set(-0.06, -1.45, -0.22);
  armsBase.scale.setScalar(0.88);
  outer.add(armsBase);

  const mp = MODELS.soldierMuzzle;
  const muzzle = new THREE.Object3D();
  muzzle.position.copy(mp);
  armsBase.add(muzzle);
  const flash = new THREE.Sprite(new THREE.SpriteMaterial({
    map: Tex.muzzle(), color: 0xffe2c0, blending: THREE.AdditiveBlending,
    depthWrite: false, depthTest: false, transparent: true, toneMapped: false
  }));
  flash.position.copy(mp);
  flash.scale.set(0.5, 0.5, 1);
  flash.visible = false;
  armsBase.add(flash);
  camera.add(outer);
  outer.visible = false;
  const old = gunAssets.rifle.group;
  if (old && old.parent) old.parent.remove(old);
  gunAssets.rifle.group = outer;
  gunAssets.rifle.muzzle = muzzle;
  gunAssets.rifle.flash = flash;
  gunAssets.rifle.mag = null;
})();

const muzzleLight = new THREE.PointLight(0xffb060, 0, 16, 2);
muzzleLight.position.set(0, 2, 0);
scene.add(muzzleLight);

// 枪灯（玩家手电）
const weaponLight = new THREE.SpotLight(0xd6e2ff, 0, 42, 0.52, 0.95, 1.7);
weaponLight.castShadow = false;
scene.add(weaponLight);
scene.add(weaponLight.target);

/* ---------------- 状态 ---------------- */
function makePlayerState() {
  return {
    pos: new THREE.Vector3(0, 0, 8), vel: new THREE.Vector3(),
    yaw: 0, pitch: 0, hp: 100, maxHp: 100,
    crouching: false, crouchT: 0, grounded: true,
    bobPhase: 0, bobAmt: 0, landDip: 0,
    recoilPitch: 0, recoilYaw: 0, shake: 0,
    lastHurt: -99, damageFlash: 0, dead: false, deathT: 0, stepAcc: 0
  };
}

const G = {
  mode: 'menu', paused: false, locked: false, testMode: TEST_MODE, godMode: TEST_MODE,
  pvp: false, pvpInfo: { timeLeft: 0, kills: 0, targetKills: 10 }, onlineOverlay: false,
  time: 0, menuTime: 0, overDelay: 0, last: performance.now(), stepAlt: false, lastEmpty: -10, hitstop: 0,
  renderer, scene, camera, world, fx, audio,
  quality: initialEff, autoBaseEff: initialEff, aliveCap: 5, autoFallback: false, perfScale: 1,
  fpsValue: 0, fpsAcc: 0, fpsFrames: 0,
  player: makePlayerState(),
  input: { keys: Object.create(null), fire: false, ads: false, lookDX: 0, lookDY: 0 },
  weapons: null, currentWeapon: 'rifle', reloading: false, reloadT: 0, reloadDur: 1,
  switchT: 0, adsT: 0, bloom: 0, gunKick: 0, gunSwayX: 0, gunSwayY: 0, sprintPose: 0,
  muzzleFlashT: 0, muzzleBase: 36, weaponBase: 20, sprinting: false,
  pumpT: 0, combo: 0, comboT: 0, comboMax: 0,
  enemies: [], wave: 0, waveState: 'intermission', waveTimer: 0, waveQueue: [], waveTotal: 0, spawnT: 0,
  projectiles: [], projCursor: 0, pickups: [], chainQueue: [], dmgInds: [],
  casings: [], casingCursor: 0,
  hitTimer: 0, toastTimer: 0, radioTimer: 0,
  stats: { score: 0, kills: 0, headshots: 0, shots: 0, hits: 0 }
};
G.muzzleLight = muzzleLight;
G.weaponLight = weaponLight;
G.models = MODELS;
G.enemyShoot = enemyShoot;
G.damagePlayer = damagePlayer;
G.onEnemyKilled = onEnemyKilled;
window.addEventListener('berth-lightning', () => {
  setTimeout(() => { if (G.audio) G.audio.thunder(); }, 420);
});

const _panRight = new THREE.Vector3();
G.panFor = (x, z) => {
  _panRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
  const dx = x - camera.position.x, dz = z - camera.position.z;
  const len = Math.hypot(dx, dz) || 1;
  return U.clamp((dx * _panRight.x + dz * _panRight.z) / len, -1, 1) * 0.85;
};

let hudCache = {};

function makeWeapons() {
  const weapons = {
    rifle: {
      key: 'rifle', name: 'M4A1 卡宾枪', auto: true, magSize: 30, mag: 30, reserve: 120, reserveMax: 240,
      interval: 0.098, damage: 34, headMult: 2.8, reloadTime: 2.2, reloadEmptyExtra: 0.5,
      spread: 0.017, moveSpread: 0.032, jumpSpread: 0.06, adsSpread: 0.22,
      bloomPer: 0.0035, bloomMax: 0.035, kick: 0.013, kickYaw: 0.006,
      falloffStart: 22, falloffEnd: 55, falloffMin: 0.65, range: 140,
      tracerColor: 0xffc88a, sound: 'rifle', adsFov: 56,
      hip: { x: 0.13, y: -0.065, z: 0.03 }, ads: { x: 0, y: 0.0, z: -0.035 },
      hipRotY: 0.04, hipRotZ: -0.01, reloadTilt: 0.65,
      group: gunAssets.rifle.group, muzzle: gunAssets.rifle.muzzle, flash: gunAssets.rifle.flash,
      magMesh: gunAssets.rifle.mag, flashScale: 0.55, lastShot: -10, shotIndex: 0
    },
    pistol: {
      key: 'pistol', name: 'P-9 手枪', auto: false, magSize: 12, mag: 12, reserve: 48, reserveMax: 96,
      interval: 0.16, damage: 42, headMult: 3.2, reloadTime: 1.5, reloadEmptyExtra: 0.3,
      spread: 0.012, moveSpread: 0.028, jumpSpread: 0.06, adsSpread: 0.28,
      bloomPer: 0.006, bloomMax: 0.04, kick: 0.024, kickYaw: 0.009,
      falloffStart: 12, falloffEnd: 36, falloffMin: 0.5, range: 110,
      tracerColor: 0xffe0a8, sound: 'pistol', adsFov: 64,
      hip: { x: 0.26, y: -0.24, z: -0.53 }, ads: { x: 0, y: -0.068, z: -0.43 },
      hipRotY: 0.06, hipRotZ: -0.012, reloadTilt: -1,
      group: gunAssets.pistol.group, muzzle: gunAssets.pistol.muzzle, flash: gunAssets.pistol.flash,
      magMesh: null, flashScale: 0.28, lastShot: -10, shotIndex: 0
    }
  };
  if (!G.pvp) {
    weapons.shotgun = {
      key: 'shotgun', name: 'M870 霰弹枪', auto: false, magSize: 6, mag: 6, reserve: 24, reserveMax: 48,
      interval: 0.82, damage: 15, headMult: 1.8, reloadTime: 2.6, reloadEmptyExtra: 0.35,
      spread: 0.05, moveSpread: 0.04, jumpSpread: 0.08, adsSpread: 0.55,
      bloomPer: 0.028, bloomMax: 0.07, kick: 0.052, kickYaw: 0.018,
      falloffStart: 8, falloffEnd: 30, falloffMin: 0.35, range: 70,
      tracerColor: 0xffb06a, sound: 'shotgun', adsFov: 70,
      hip: { x: 0.17, y: -0.13, z: -0.46 }, ads: { x: 0, y: -0.108, z: -0.34 },
      hipRotY: 0.045, hipRotZ: -0.012, reloadTilt: 0.7,
      group: gunAssets.shotgun.group, muzzle: gunAssets.shotgun.muzzle, flash: gunAssets.shotgun.flash,
      magMesh: null, flashScale: 0.95, lastShot: -10, shotIndex: 0,
      pellets: 8, pump: gunAssets.shotgun.pump, pumpBaseZ: gunAssets.shotgun.pumpBaseZ
    };
  }
  return weapons;
}
G.weapons = makeWeapons();

/* ---------------- 弹道池 ---------------- */
function makeProjectilePool() {
  const geo = new THREE.BoxGeometry(0.035, 0.035, 1.0);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffb060, blending: THREE.AdditiveBlending, transparent: true,
    depthWrite: false, toneMapped: false
  });
  const arr = [];
  for (let i = 0; i < 28; i++) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    scene.add(mesh);
    arr.push({
      active: false, mesh, pos: new THREE.Vector3(), dir: new THREE.Vector3(),
      source: new THREE.Vector3(), speed: 40, damage: 8, life: 0, whizzed: false
    });
  }
  return arr;
}
G.projectiles = makeProjectilePool();

/* ---------------- 弹壳池 ---------------- */
function makeCasings() {
  const geo = new THREE.CylinderGeometry(0.0065, 0.0065, 0.032, 6);
  const mat = new THREE.MeshStandardMaterial({ color: 0xb28f4c, metalness: 0.85, roughness: 0.35, envMapIntensity: 0.9 });
  const arr = [];
  for (let i = 0; i < 16; i++) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.castShadow = false;
    scene.add(mesh);
    arr.push({
      mesh, active: false, life: 0, pos: new THREE.Vector3(), vel: new THREE.Vector3(),
      spin: new THREE.Vector3()
    });
  }
  return arr;
}
G.casings = makeCasings();

/* ---------------- 拾取物资源 ---------------- */
function makePickupAssets() {
  const medBox = new THREE.BoxGeometry(0.4, 0.26, 0.32);
  const medMat = new THREE.MeshStandardMaterial({ color: 0x7e7b6c, roughness: 0.82, metalness: 0.06, envMapIntensity: 0.35 });
  const crossMat = new THREE.MeshStandardMaterial({ color: 0xb2362a, roughness: 0.6, metalness: 0.1, emissive: 0x5a1410, emissiveIntensity: 0.35 });
  const crossA = new THREE.BoxGeometry(0.26, 0.05, 0.075);
  const crossB = new THREE.BoxGeometry(0.075, 0.05, 0.26);
  const ammoBox = new THREE.BoxGeometry(0.42, 0.25, 0.3);
  const ammoMat = new THREE.MeshStandardMaterial({ color: 0x30372b, roughness: 0.7, metalness: 0.3, envMapIntensity: 0.45 });
  const brassGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.13, 7);
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xb4914a, roughness: 0.35, metalness: 0.85, envMapIntensity: 0.9 });
  return {
    medBox, medMat, crossMat, crossA, crossB, ammoBox, ammoMat, brassGeo, brassMat,
    glowGreen: new THREE.SpriteMaterial({ map: Tex.glow(), color: 0xb9c3bd, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.22, toneMapped: false }),
    glowAmber: new THREE.SpriteMaterial({ map: Tex.glow(), color: 0xffb45a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.2, toneMapped: false })
  };
}
const pickupAssets = makePickupAssets();

/* ---------------- 画质 ---------------- */
function applyQuality(eff) {
  if (!QUALITY[eff]) eff = 'medium';
  G.quality = eff;
  const cfg = QUALITY[eff];
  G.aliveCap = cfg.alive;
  const scale = cfg.scale * (G.perfScale || 1);
  const dpr = Math.max(0.55, Math.min(window.devicePixelRatio || 1, cfg.dprCap) * scale);
  G.renderer.setPixelRatio(dpr);
  G.renderer.setSize(window.innerWidth, window.innerHeight, false);
  G.world.setQuality(eff);
  G.muzzleBase = eff === 'low' ? 24 : (eff === 'medium' ? 36 : 46);
  G.weaponBase = eff === 'low' ? 9 : (eff === 'medium' ? 14 : 18);
  updateQualityLabel();
}
function updateQualityLabel() {
  const label = QUALITY[G.quality].label;
  el.menuQuality.textContent = '画质：' + (settings.quality === 'auto' ? '自动（当前：' + label + '）' : label);
}
function onResize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', onResize);

/* ---------------- 工具 / 界面 ---------------- */
function show(name) { if (el[name]) el[name].classList.remove('hidden'); }
function hide(name) { if (el[name]) el[name].classList.add('hidden'); }
function setText(node, txt) {
  if (node && node._txt !== txt) { node._txt = txt; node.textContent = txt; }
}

function showRadio(text, ms) {
  el.radio.textContent = text;
  el.radio.classList.remove('hidden');
  el.radio.classList.remove('on');
  void el.radio.offsetWidth;
  el.radio.classList.add('on');
  G.audio.radio();
  clearTimeout(G.radioTimer);
  G.radioTimer = setTimeout(() => {
    el.radio.classList.remove('on');
    G.radioTimer = setTimeout(() => { el.radio.classList.add('hidden'); }, 320);
  }, ms || 2600);
}
function showToast(text, ms) {
  el.toast.textContent = text;
  el.toast.classList.remove('hidden');
  el.toast.classList.remove('on');
  void el.toast.offsetWidth;
  el.toast.classList.add('on');
  clearTimeout(G.toastTimer);
  G.toastTimer = setTimeout(() => {
    el.toast.classList.remove('on');
    G.toastTimer = setTimeout(() => { el.toast.classList.add('hidden'); }, 280);
  }, ms || 2200);
}
function showHitmarker(head, kill) {
  el.hitmarker.className = 'show' + (kill ? ' kill' : (head ? ' head' : ''));
  clearTimeout(G.hitTimer);
  G.hitTimer = setTimeout(() => { el.hitmarker.className = ''; }, 130);
}
function resetHudCache() { hudCache = {}; }

function snapshotCanvas() {
  try {
    const url = renderer.domElement.toDataURL('image/png');
    const img = new Image();
    img.src = url;
    img.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;object-fit:fill;z-index:5;pointer-events:none;';
    document.body.appendChild(img);
  } catch (e) {
    console.error('snapshot failed', e);
  }
}

/* ---------------- 菜单 / 暂停 / 结算 ---------------- */
function startGame() {
  G.audio.init();
  G.audio.setVolume(settings.volume / 100);
  G.audio.setPaused(false);
  resetGame();
  hide('start'); hide('pause'); hide('over'); hide('settings'); hide('help');
  show('hud');
  G.mode = 'playing';
  G.paused = false;
  G.last = performance.now();
  camera.fov = 80;
  camera.updateProjectionMatrix();
  if (!G.testMode) requestLock();
  if (!G.pvp) showRadio('指挥部：增援二十分钟后到。守住堆场。', 3000);
  G.weaponLight.intensity = G.weaponBase;
}

function resetGame() {
  for (const e of G.enemies) e.dispose();
  G.enemies = [];
  for (const pr of G.projectiles) { pr.active = false; pr.mesh.visible = false; }
  for (const c of G.casings) { c.active = false; c.mesh.visible = false; }
  for (const pk of G.pickups) G.scene.remove(pk.group);
  G.pickups = [];
  G.chainQueue = [];
  G.fx.clear();
  G.world.reset();
  for (const k in G.weapons) {
    const w = G.weapons[k];
    if (w.flash) w.flash.visible = false;
    if (w.group) w.group.visible = false;
  }
  G.weapons = makeWeapons();
  G.player = makePlayerState();
  G.input.keys = Object.create(null);
  G.input.fire = false;
  G.input.ads = false;
  G.input.lookDX = 0;
  G.input.lookDY = 0;
  G.currentWeapon = 'rifle';
  G.reloading = false;
  G.reloadT = 0;
  G.reloadDur = 1;
  G.switchT = 0;
  G.adsT = 0;
  G.bloom = 0;
  G.gunKick = 0;
  G.gunSwayX = 0;
  G.gunSwayY = 0;
  G.sprintPose = 0;
  G.muzzleFlashT = 0;
  G.muzzleLight.intensity = 0;
  G.weaponLight.intensity = 0;
  G.time = 0;
  G.overDelay = 0;
  G.hitstop = 0;
  G.stepAlt = false;
  G.lastEmpty = -10;
  G.sprinting = false;
  G.pumpT = 0;
  G.combo = 0;
  G.comboT = 0;
  G.comboMax = 0;
  G.wave = 0;
  G.waveState = 'intermission';
  G.waveTimer = 2.2;
  G.waveQueue = [];
  G.waveTotal = 0;
  G.spawnT = 0;
  G.stats = { score: 0, kills: 0, headshots: 0, shots: 0, hits: 0 };
  clearTimeout(G.toastTimer);
  clearTimeout(G.radioTimer);
  clearTimeout(G.hitTimer);
  el.radio.classList.add('hidden');
  el.radio.classList.remove('on');
  el.toast.classList.add('hidden');
  el.toast.classList.remove('on');
  el.hitmarker.className = '';
  for (const d of G.dmgInds) { d.t = 0; d.el.style.opacity = '0'; }
  if (el.combo) el.combo.classList.remove('show', 'hot', 'pop');
  if (el.comboFill) el.comboFill.style.transform = 'scaleX(0)';
  resetHudCache();
  camera.fov = 80;
  camera.updateProjectionMatrix();
  camera.rotation.order = 'YXZ';
  G.last = performance.now();
}

function toMenu() {
  G.pvp = false;
  G.onlineOverlay = false;
  G.mode = 'menu';
  G.paused = false;
  G.locked = false;
  if (document.pointerLockElement) document.exitPointerLock();
  for (const e of G.enemies) e.dispose();
  G.enemies = [];
  for (const pr of G.projectiles) { pr.active = false; pr.mesh.visible = false; }
  for (const c of G.casings) { c.active = false; c.mesh.visible = false; }
  for (const pk of G.pickups) G.scene.remove(pk.group);
  G.pickups = [];
  G.chainQueue = [];
  G.fx.clear();
  G.world.reset();
  G.input.fire = false;
  G.input.ads = false;
  G.input.keys = Object.create(null);
  G.muzzleLight.intensity = 0;
  G.weaponLight.intensity = 0;
  G.combo = 0;
  G.comboT = 0;
  for (const k in G.weapons) {
    const w = G.weapons[k];
    if (w.flash) w.flash.visible = false;
    if (w.group) w.group.visible = false;
  }
  if (el.combo) el.combo.classList.remove('show', 'hot', 'pop');
  hide('hud'); hide('pause'); hide('over'); hide('settings'); hide('help');
  show('start');
  clearTimeout(G.radioTimer);
  clearTimeout(G.toastTimer);
  el.radio.classList.add('hidden');
  el.radio.classList.remove('on');
  el.toast.classList.add('hidden');
  el.toast.classList.remove('on');
  G.audio.setPaused(false);
  G.menuTime = 0;
}

function pauseGame() {
  if (G.mode !== 'playing' || G.paused || G.player.dead) return;
  G.paused = true;
  G.input.fire = false;
  G.input.ads = false;
  G.input.keys = Object.create(null);
  G.audio.setPaused(true);
  show('pause');
}
function requestLock() {
  if (G.testMode) return;
  try {
    const p = canvas.requestPointerLock();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch (e) { /* ignore */ }
}
function showGameOver() {
  if (G.mode === 'over') return;
  const p = G.player;
  p.dead = true;
  G.input.fire = false;
  G.input.ads = false;
  G.mode = 'over';
  G.paused = false;
  G.locked = false;
  if (document.pointerLockElement) document.exitPointerLock();
  G.muzzleLight.intensity = 0;
  G.weaponLight.intensity = 0;
  for (const k in G.weapons) {
    const w = G.weapons[k];
    if (w.group) w.group.visible = false;
    if (w.flash) w.flash.visible = false;
  }
  const s = G.stats;
  const acc = s.shots > 0 ? Math.round((s.hits / s.shots) * 100) : 0;
  el.goKills.textContent = s.kills;
  el.goHeadshots.textContent = s.headshots;
  el.goAccuracy.textContent = acc + '%';
  el.goTime.textContent = U.formatTime(G.time);
  if (el.goCombo) el.goCombo.textContent = G.comboMax || 0;
  if (el.goScore) el.goScore.textContent = s.score;
  const prev = getBest();
  const now = Math.max(prev, G.wave);
  if (G.wave > prev) setBest(G.wave);
  el.goDesc.textContent = '坚持到了第 ' + G.wave + ' 波。';
  el.goBest.textContent = now;
  show('over');
  G.audio.setPaused(false);
}

/* ---------------- 输入 ---------------- */
function startReload() {
  if (G.mode !== 'playing' || G.paused || G.player.dead) return;
  const w = G.weapons[G.currentWeapon];
  if (G.reloading || G.switchT > 0) return;
  if (w.mag >= w.magSize || w.reserve <= 0) return;
  const empty = w.mag === 0;
  G.reloading = true;
  G.reloadDur = w.reloadTime + (empty ? (w.reloadEmptyExtra || 0) : 0);
  if (hasAdrenaline()) G.reloadDur *= 0.85;
  G.reloadT = G.reloadDur;
  G.audio.reload(G.reloadDur);
}
function finishReload() {
  const w = G.weapons[G.currentWeapon];
  const need = w.magSize - w.mag;
  const take = Math.min(need, w.reserve);
  w.mag += take;
  w.reserve -= take;
  G.reloading = false;
  G.reloadT = 0;
}
function switchWeapon(key) {
  if (G.mode !== 'playing' || G.paused || G.player.dead) return;
  if (!G.weapons[key] || key === G.currentWeapon || G.switchT > 0) return;
  const old = G.weapons[G.currentWeapon];
  if (old.flash) old.flash.visible = false;
  G.reloading = false;
  G.reloadT = 0;
  G.pumpT = 0;
  G.muzzleFlashT = 0;
  G.muzzleLight.intensity = 0;
  for (const k in G.weapons) {
    const ww = G.weapons[k];
    if (ww.pump) ww.pump.position.z = ww.pumpBaseZ;
  }
  G.currentWeapon = key;
  G.switchT = 0.4;
  G.adsT = Math.min(G.adsT, 0.25);
  G.audio.ui();
}

document.addEventListener('keydown', e => {
  if (e.code === 'Enter' && G.mode === 'menu' && !G.onlineOverlay) { el.btnStart.click(); return; }
  if (G.mode !== 'playing' || G.paused) return;
  if (e.code === 'Space' || e.code === 'Tab') e.preventDefault();
  if (!e.repeat) {
    if (e.code === 'KeyR') startReload();
    else if (e.code === 'Digit1') switchWeapon('rifle');
    else if (e.code === 'Digit2') switchWeapon('pistol');
    else if (e.code === 'Digit3') switchWeapon('shotgun');
    else if (e.code === 'KeyC') G.player.crouching = !G.player.crouching;
  }
  G.input.keys[e.code] = true;
});
document.addEventListener('keyup', e => {
  G.input.keys[e.code] = false;
});
document.addEventListener('mousedown', e => {
  if (G.mode !== 'playing' || G.paused || G.player.dead) return;
  if (!G.locked && !G.testMode) return;
  if (e.button === 0) { G.input.fire = true; tryFire(); }
  else if (e.button === 2) { G.input.ads = true; }
});
document.addEventListener('mouseup', e => {
  if (e.button === 0) G.input.fire = false;
  else if (e.button === 2) G.input.ads = false;
});
document.addEventListener('contextmenu', e => {
  if (G.mode === 'playing') e.preventDefault();
});
document.addEventListener('mousemove', e => {
  if (G.mode !== 'playing' || G.paused || !G.locked) return;
  const p = G.player;
  const mx = U.clamp(e.movementX || 0, -260, 260);
  const my = U.clamp(e.movementY || 0, -260, 260);
  const sens = 0.0021 * settings.sensitivity * (camera.fov / 80);
  p.yaw -= mx * sens;
  p.pitch = U.clamp(p.pitch - my * sens, -1.5, 1.5);
  G.input.lookDX += mx;
  G.input.lookDY += my;
});
document.addEventListener('wheel', e => {
  if (G.mode === 'playing' && !G.paused && (G.locked || G.testMode) && !G.player.dead) {
    const order = G.pvp ? ['rifle', 'pistol'] : ['rifle', 'pistol', 'shotgun'];
    const i = order.indexOf(G.currentWeapon);
    const next = order[(i + (e.deltaY < 0 ? -1 : 1) + order.length) % order.length];
    switchWeapon(next);
  }
}, { passive: true });

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  G.locked = locked;
  if (locked) {
    if (G.mode === 'playing') {
      G.paused = false;
      hide('pause');
      G.audio.setPaused(false);
      G.last = performance.now();
    }
  } else if (G.mode === 'playing' && !G.paused && !G.testMode && !G.player.dead) {
    pauseGame();
  }
});
document.addEventListener('pointerlockerror', () => {
  if (G.mode === 'playing' && !G.testMode) pauseGame();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    G.input.fire = false;
    G.input.ads = false;
  }
});

/* ---------------- 视角 / 武器表现 ---------------- */
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _shootDir = new THREE.Vector3();
const _end = new THREE.Vector3();
const _muzzle = new THREE.Vector3();
const _zAxis = new THREE.Vector3(0, 0, 1);
const _tmpTarget = new THREE.Vector3();
const _tmpDir = new THREE.Vector3();
const _baseDir = new THREE.Vector3();
const _pelletDir = new THREE.Vector3();
const _pelletEnd = new THREE.Vector3();

function currentSpread(w) {
  const p = G.player;
  let s = w.spread;
  const speed = Math.hypot(p.vel.x, p.vel.z);
  s += w.moveSpread * U.clamp(speed / 4.4, 0, 1);
  if (!p.grounded) s += w.jumpSpread;
  if (p.crouching) s -= w.spread * 0.25;
  s += G.bloom;
  s *= U.lerp(1, w.adsSpread, G.adsT);
  return Math.max(0.0015, s);
}

function updateCameraPose() {
  const p = G.player;
  let eye = U.lerp(1.65, 1.08, p.crouchT);
  let roll = 0;
  if (p.dead) {
    const k = U.smooth(U.clamp(p.deathT / 0.9, 0, 1));
    eye = U.lerp(1.65, 0.35, k);
    roll = k * 0.55;
  }
  const bob = Math.sin(p.bobPhase * 2) * 0.012 * p.bobAmt;
  camera.position.set(p.pos.x, p.pos.y + eye + bob + p.landDip, p.pos.z);
  camera.rotation.set(
    U.clamp(p.pitch + p.recoilPitch, -1.5, 1.5),
    p.yaw + p.recoilYaw,
    roll
  );
  if (p.shake > 0.001) {
    const s = p.shake;
    camera.position.x += U.rand(-1, 1) * s * 0.055;
    camera.position.y += U.rand(-1, 1) * s * 0.055;
    camera.rotation.x += U.rand(-1, 1) * s * 0.02;
    camera.rotation.y += U.rand(-1, 1) * s * 0.02;
    camera.rotation.z += U.rand(-1, 1) * s * 0.02;
  }
}

function updateViewModel(dt) {
  const p = G.player;
  const w = G.weapons[G.currentWeapon];
  if (!w) return;
  for (const k in G.weapons) {
    const ww = G.weapons[k];
    if (ww.group) ww.group.visible = (ww === w) && !p.dead;
    if (ww.pump) ww.pump.position.z = ww.pumpBaseZ;
  }
  if (p.dead) return;

  const adsT = G.adsT;
  G.gunSwayX = U.damp(G.gunSwayX, U.clamp(-G.input.lookDX * 0.0016, -0.06, 0.06), 11, dt);
  G.gunSwayY = U.damp(G.gunSwayY, U.clamp(G.input.lookDY * 0.0016, -0.045, 0.045), 11, dt);
  G.input.lookDX = 0;
  G.input.lookDY = 0;
  G.gunKick = U.damp(G.gunKick, 0, 15, dt);
  G.sprintPose = U.damp(G.sprintPose, G.sprinting ? 1 : 0, 9, dt);

  const movingK = p.bobAmt;
  const bobX = Math.cos(p.bobPhase) * 0.016 * movingK * (1 - 0.7 * adsT);
  const bobY = Math.sin(p.bobPhase * 2) * 0.009 * movingK * (1 - 0.7 * adsT);

  let switchOff = 0;
  if (G.switchT > 0) switchOff = (G.switchT / 0.4) * 0.26;

  let rk = 0;
  if (G.reloading) {
    const t = 1 - G.reloadT / G.reloadDur;
    rk = Math.sin(Math.PI * U.clamp(t, 0, 1));
    if (w.magMesh) {
      const u = U.clamp((t - 0.18) / 0.36, 0, 1);
      const mo = Math.sin(Math.PI * u) * 0.28;
      w.magMesh.position.set(0, -0.155 - mo, -0.03);
      w.magMesh.rotation.x = 0.12 + mo * 0.6;
    }
  } else if (w.magMesh) {
    w.magMesh.position.set(0, -0.155, -0.03);
    w.magMesh.rotation.x = 0.12;
  }

  const sp = G.sprintPose;
  const x = U.lerp(w.hip.x, w.ads.x, adsT) + bobX + G.gunSwayX * 0.35 - sp * 0.04;
  const y = U.lerp(w.hip.y, w.ads.y, adsT) - bobY - rk * 0.12 - switchOff - sp * 0.06;
  const z = U.lerp(w.hip.z, w.ads.z, adsT) + G.gunKick * 0.05 + sp * 0.04;
  const rx = G.gunSwayY - rk * 0.45 + G.gunKick * 0.045 - sp * 0.32;
  const ry = U.lerp(w.hipRotY, 0, adsT) + G.gunSwayX - rk * 0.22 + sp * 0.18;
  const rz = U.lerp(w.hipRotZ, 0, adsT) + rk * w.reloadTilt * 0.26 + sp * 0.14;

  w.group.position.set(x, y, z);
  w.group.rotation.set(rx, ry, rz);

  if (G.pumpT > 0) {
    G.pumpT = Math.max(0, G.pumpT - dt);
    if (w.pump) {
      const pt = 1 - G.pumpT / 0.42;
      w.pump.position.z = w.pumpBaseZ + Math.sin(Math.PI * U.clamp(pt, 0, 1)) * 0.082;
    }
  }

  if (G.muzzleFlashT > 0) {
    G.muzzleFlashT -= dt;
    if (G.muzzleFlashT <= 0) {
      G.muzzleFlashT = 0;
      if (w.flash) w.flash.visible = false;
      muzzleLight.intensity = 0;
    } else {
      const k = G.muzzleFlashT / 0.055;
      muzzleLight.intensity = G.muzzleBase * k;
      w.muzzle.getWorldPosition(muzzleLight.position);
    }
  }
  camera.updateMatrixWorld(true);
}

/* ---------------- 开火 ---------------- */
function spawnCasing() {
  const c = G.casings[G.casingCursor];
  G.casingCursor = (G.casingCursor + 1) % G.casings.length;
  const p = G.player;
  _right.set(1, 0, 0).applyQuaternion(camera.quaternion);
  _up.set(0, 1, 0).applyQuaternion(camera.quaternion);
  camera.getWorldDirection(_shootDir);
  c.pos.copy(camera.position)
    .addScaledVector(_right, 0.2)
    .addScaledVector(_up, -0.09)
    .addScaledVector(_shootDir, 0.42);
  c.vel.copy(_right).multiplyScalar(U.rand(1.3, 2.3))
    .addScaledVector(_up, U.rand(0.9, 1.7))
    .addScaledVector(_shootDir, -U.rand(0.4, 0.9))
    .addScaledVector(p.vel, 0.3);
  c.spin.set(U.rand(-14, 14), U.rand(-9, 9), U.rand(-14, 14));
  c.life = 1.6;
  c.active = true;
  c.mesh.visible = true;
  c.mesh.position.copy(c.pos);
  c.mesh.rotation.set(U.rand(0, 6), U.rand(0, 6), U.rand(0, 6));
}

function updateCasings(dt) {
  for (const c of G.casings) {
    if (!c.active) continue;
    c.life -= dt;
    if (c.life <= 0) { c.active = false; c.mesh.visible = false; continue; }
    c.vel.y -= 12 * dt;
    c.pos.addScaledVector(c.vel, dt);
    if (c.pos.y < 0.012) {
      c.pos.y = 0.012;
      if (c.vel.y < 0) c.vel.y *= -0.32;
      c.vel.x *= 0.55;
      c.vel.z *= 0.55;
      c.spin.multiplyScalar(0.5);
    }
    c.mesh.position.copy(c.pos);
    c.mesh.rotation.x += c.spin.x * dt;
    c.mesh.rotation.y += c.spin.y * dt;
    c.mesh.rotation.z += c.spin.z * dt;
  }
}

function tryFire() {
  if (G.mode !== 'playing' || G.paused || G.player.dead) return;
  if (G.sprinting) return;
  const w = G.weapons[G.currentWeapon];
  if (G.switchT > 0 || G.reloading) return;
  if (G.time - w.lastShot < w.interval) return;
  if (w.mag <= 0) {
    if (w.reserve > 0) { startReload(); }
    else if (G.time - G.lastEmpty > 0.3) { G.lastEmpty = G.time; G.audio.empty(); }
    return;
  }

  w.lastShot = G.time;
  w.mag--;
  w.shotIndex++;
  G.stats.shots++;

  camera.updateMatrixWorld(true);
  camera.getWorldDirection(_shootDir);
  _baseDir.copy(_shootDir);
  _right.set(1, 0, 0).applyQuaternion(camera.quaternion);
  _up.set(0, 1, 0).applyQuaternion(camera.quaternion);
  w.muzzle.getWorldPosition(_muzzle);
  const spread = currentSpread(w);
  const origin = camera.position;
  const pellets = Math.max(1, w.pellets || 1);
  const net = window.BerthOnline;
  let anyHit = false, anyKill = false, anyHead = false;
  let bestOnline = null;
  let lastDir = _baseDir;

  for (let pi = 0; pi < pellets; pi++) {
    _pelletDir.copy(_shootDir)
      .addScaledVector(_right, (Math.random() * 2 - 1) * spread)
      .addScaledVector(_up, (Math.random() * 2 - 1) * spread)
      .normalize();
    const dir = _pelletDir;
    lastDir = dir;

    const wh = G.world.raycast(origin, dir, w.range);
    let hitT = wh ? wh.t : w.range;
    let hitE = null;
    let hitHead = false;
    for (const e of G.enemies) {
      if (e.dead) continue;
      const h = e.hitTest(origin, dir, hitT);
      if (h && h.t < hitT) {
        hitT = h.t;
        hitE = e;
        hitHead = h.head;
      }
    }
    let onlineHit = null;
    if (net && net.active) {
      const oh = net.hitTest(origin, dir, hitT);
      if (oh && oh.t < hitT) {
        hitT = oh.t;
        hitHead = oh.head;
        onlineHit = oh;
        hitE = null;
      }
    }
    _pelletEnd.copy(origin).addScaledVector(dir, hitT);

    if (pellets === 1 || pi % 2 === 0) {
      G.fx.tracers.spawn(_muzzle, _pelletEnd, w.tracerColor, 0.05);
    }

    if (onlineHit) {
      anyHit = true;
      if (!bestOnline || hitT < bestOnline.t) bestOnline = { id: onlineHit.id, head: hitHead, t: hitT };
    } else if (hitE) {
      let dmg = w.damage * U.lerp(1, w.falloffMin, U.clamp((hitT - w.falloffStart) / (w.falloffEnd - w.falloffStart), 0, 1));
      if (hitHead) dmg *= w.headMult;
      anyHit = true;
      if (hitHead) anyHead = true;
      const killed = hitE.damage(dmg, hitHead, _pelletEnd, dir);
      if (killed) anyKill = true;
    } else if (wh) {
      const ob = wh.obstacle;
      if (ob && ob.explosive) {
        ob.hp -= w.damage;
        if (ob.hp <= 0) {
          explodeBarrel(ob);
        } else {
          G.fx.worldImpact(_pelletEnd, wh.normal, false, 0.08);
        }
      } else if (ob && ob.isBarrel) {
        G.fx.worldImpact(_pelletEnd, wh.normal, false, 0.09);
      } else {
        G.fx.worldImpact(_pelletEnd, wh.normal, true, wh.surface === 'floor' ? U.rand(0.1, 0.15) : U.rand(0.09, 0.15));
      }
    }
  }

  if (w.flash) {
    w.flash.visible = true;
    w.flash.material.rotation = Math.random() * Math.PI * 2;
    w.flash.scale.setScalar(w.flashScale * U.rand(0.8, 1.1));
  }
  G.muzzleFlashT = 0.055;
  G.muzzleLight.position.copy(_muzzle);
  G.muzzleLight.intensity = G.muzzleBase;
  G.gunKick = Math.min(1.8, G.gunKick + 0.9 * (w.pump ? 1.4 : 1));
  G.player.shake = Math.max(G.player.shake, w.pump ? 0.16 : 0.07);
  G.bloom = Math.min(w.bloomMax, G.bloom + w.bloomPer);
  spawnCasing();

  const kickMult = (G.player.crouching ? 0.85 : 1) * U.lerp(1, 0.72, G.adsT);
  G.player.recoilPitch = Math.min(0.26, G.player.recoilPitch + w.kick * U.rand(0.85, 1.15) * kickMult);
  G.player.recoilYaw = U.clamp(G.player.recoilYaw + (Math.sin(w.shotIndex * 1.7) * 0.6 + U.rand(-1, 1) * 0.6) * w.kickYaw * kickMult, -0.1, 0.1);

  G.audio.shot(w.sound, 1, 0);
  G.fx.muzzleSmoke(_muzzle, lastDir);
  if (w.pump) {
    G.pumpT = 0.42;
    G.audio.pump(0.20);
  }

  if (anyHit) {
    G.stats.hits++;
    showHitmarker(anyHead, anyKill);
    G.audio.hit(anyHead);
    if (anyKill) {
      G.audio.kill(anyHead);
      G.hitstop = anyHead ? 0.085 : 0.06;
      G.player.shake = Math.max(G.player.shake, 0.11 + (w.pump ? 0.03 : 0));
    }
  }
  if (net && net.active) {
    net.onLocalFire({
      weapon: w.key,
      origin: [origin.x, origin.y, origin.z],
      dir: [lastDir.x, lastDir.y, lastDir.z],
      hit: bestOnline ? { id: bestOnline.id, head: bestOnline.head } : null
    });
  }
}

/* ---------------- 爆炸 ---------------- */
function explodeBarrel(box) {
  if (!box || box.dead) return;
  const c = new THREE.Vector3(box.mesh.position.x, 0.75, box.mesh.position.z);
  G.world.removeObstacle(box);
  G.fx.explosion(c);
  G.audio.explosion();

  const p = G.player;
  const dp = Math.hypot(p.pos.x - c.x, p.pos.z - c.z);
  if (dp < 6.5) {
    const f = 1 - dp / 6.5;
    G.player.shake = Math.max(G.player.shake, U.clamp(f * 0.9, 0, 0.8));
    damagePlayer(38 * (0.35 + 0.65 * f), c);
  } else {
    G.player.shake = Math.max(G.player.shake, U.clamp(1 - dp / 30, 0, 0.3));
  }

  const radius = 6.5;
  for (const e of G.enemies) {
    if (e.dead) continue;
    const ex = e.group.position.x - c.x, ez = e.group.position.z - c.z;
    const d = Math.hypot(ex, ez);
    if (d < radius) {
      const f = 1 - d / radius;
      e.damage(200 * (0.35 + 0.65 * f), false, null, null);
    }
  }
  for (const b of G.world.barrels) {
    if (b.dead || b === box) continue;
    const d = Math.hypot(b.mesh.position.x - c.x, b.mesh.position.z - c.z);
    if (d < radius * 0.85) G.chainQueue.push({ box: b, t: 0.16 + Math.random() * 0.08 });
  }
}

function updateChain(dt) {
  if (!G.chainQueue.length) return;
  for (let i = G.chainQueue.length - 1; i >= 0; i--) {
    const c = G.chainQueue[i];
    c.t -= dt;
    if (c.t <= 0) {
      G.chainQueue.splice(i, 1);
      explodeBarrel(c.box);
    }
  }
}

/* ---------------- 连杀 / 肾上腺素 ---------------- */
function hasAdrenaline() {
  return !G.pvp && G.combo >= 3 && G.comboT > 0;
}

function comboLabel(n) {
  if (n === 2) return '双杀';
  if (n === 3) return '三杀';
  if (n === 4) return '四杀';
  if (n === 5) return '五连杀';
  if (n >= 8) return '无人能挡';
  if (n >= 6) return '狂暴连杀';
  return '连杀';
}

function resetCombo() {
  G.combo = 0;
  G.comboT = 0;
  if (el.combo) el.combo.classList.remove('show', 'hot', 'pop');
  if (el.comboFill) el.comboFill.style.transform = 'scaleX(0)';
}

function registerKill(head, baseScore) {
  G.combo = (G.comboT > 0 ? G.combo : 0) + 1;
  G.comboT = 4.2;
  if (G.combo > G.comboMax) G.comboMax = G.combo;
  if (baseScore) {
    const mult = 1 + Math.min(8, G.combo - 1) * 0.15;
    G.stats.score += Math.round(baseScore * mult);
  }
  if (G.pvp) return;
  if (G.combo === 3) {
    showToast('肾上腺素启动：移动更快 · 换弹更迅速', 1900);
  }
  if (G.combo > 0 && G.combo % 5 === 0) {
    const p = G.player;
    p.hp = Math.min(p.maxHp, p.hp + 8);
    for (const k in G.weapons) {
      const w = G.weapons[k];
      if (w.reserveMax) w.reserve = Math.min(w.reserveMax, w.reserve + 8);
    }
    G.audio.heal();
    showToast('连杀奖励：生命 +8 · 全武器备弹 +8', 2200);
  }
}

/* ---------------- 波次 ---------------- */
function countAlive() {
  let n = 0;
  for (const e of G.enemies) if (!e.dead) n++;
  return n;
}

function waveComposition(n) {
  const total = Math.min(3 + n * 2, 24);
  let heavy = n >= 4 ? Math.min(1 + Math.floor((n - 4) / 3), 3) : 0;
  let sniper = n >= 3 ? Math.min(1 + Math.floor((n - 3) / 5), 2) : 0;
  let rusher = n >= 2 ? Math.min(Math.ceil(total * 0.25), total - heavy - sniper) : 0;
  let grunt = Math.max(0, total - heavy - rusher - sniper);
  const q = [];
  for (let i = 0; i < grunt; i++) q.push('grunt');
  for (let i = 0; i < rusher; i++) q.push('rusher');
  for (let i = 0; i < sniper; i++) q.push('sniper');
  for (let i = 0; i < heavy; i++) q.push('heavy');
  for (let i = q.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = q[i]; q[i] = q[j]; q[j] = tmp;
  }
  return q;
}

function waveRadioLine(n) {
  const lines = [
    '指挥部：东侧围栏有动静。',
    '指挥部：他们分散开了，注意交叉火力。',
    '指挥部：狙击手进入射界了——看到红线就动！',
    '指挥部：重火力出现了，找掩体。',
    '指挥部：他们又上来了。',
    '指挥部：弹药省着点用，这不是靶场。',
    '指挥部：守住了？别放松，雷达上还有热源。'
  ];
  return n <= lines.length ? lines[n - 1] : '指挥部：第 ' + n + ' 波，继续守住。';
}

function beginWave(n) {
  G.wave = n;
  G.waveState = 'active';
  G.waveQueue = waveComposition(n);
  G.waveTotal = G.waveQueue.length;
  G.spawnT = 0.15;
  showRadio(waveRadioLine(n), 2800);
}

function spawnEnemy(type) {
  const p = G.player.pos;
  let cands = G.world.spawnPoints.filter(([x, z]) => Math.hypot(x - p.x, z - p.z) > 11);
  if (!cands.length) cands = G.world.spawnPoints.slice();
  let free = cands.filter(([x, z]) => !G.enemies.some(e => !e.dead && Math.hypot(e.group.position.x - x, e.group.position.z - z) < 1.3));
  if (!free.length) free = cands;
  free = free.slice().sort((a, b) => Math.hypot(b[0] - p.x, b[1] - p.z) - Math.hypot(a[0] - p.x, a[1] - p.z));
  const pool = free.slice(0, Math.max(1, Math.ceil(free.length * 0.6)));
  const sp = U.pick(pool);
  const e = new Enemy(G, type, sp[0], sp[1]);
  G.enemies.push(e);
  return e;
}

function waveCleared() {
  const bonus = 150 * G.wave + 100;
  G.stats.score += bonus;
  G.waveState = 'intermission';
  G.waveTimer = 5.0;
  const p = G.player;
  p.hp = Math.min(p.maxHp, p.hp + 15);
  const r = G.weapons.rifle, pi = G.weapons.pistol;
  r.reserve = Math.min(r.reserveMax, r.reserve + 30);
  pi.reserve = Math.min(pi.reserveMax, pi.reserve + 10);
  let sgTxt = '';
  if (G.weapons.shotgun) {
    const sg = G.weapons.shotgun;
    sg.reserve = Math.min(sg.reserveMax, sg.reserve + 12);
    sgTxt = ' · 霰弹 +12';
  }
  showRadio('指挥部：暂时安静了。补一下弹药，别放松。', 2600);
  showToast('补给：生命 +15 · 步枪弹 +30 · 手枪弹 +10' + sgTxt, 2400);
}

function updateWaves(dt) {
  if (G.player.dead) return;
  if (G.waveState === 'intermission') {
    G.waveTimer -= dt;
    if (G.waveTimer <= 0) beginWave(G.wave + 1);
  } else if (G.waveState === 'active') {
    const alive = countAlive();
    if (G.waveQueue.length > 0) {
      G.spawnT -= dt;
      if (G.spawnT <= 0 && alive < G.aliveCap) {
        const type = G.waveQueue.shift();
        spawnEnemy(type);
        G.spawnT = U.rand(0.6, 1.05);
      }
    }
    if (G.waveQueue.length === 0 && alive === 0) waveCleared();
  }
}

/* ---------------- 敌人射击 / 击杀 ---------------- */
function enemyShoot(enemy, muzzle) {
  const p = G.player;
  if (p.dead) return;
  const targetY = p.pos.y + (p.crouching ? 0.85 : 1.2);
  _tmpTarget.set(p.pos.x, targetY, p.pos.z);
  const dist = muzzle.distanceTo(_tmpTarget);
  const t = dist / enemy.bulletSpeed;
  _tmpTarget.x += p.vel.x * t * 0.55;
  _tmpTarget.z += p.vel.z * t * 0.55;
  _tmpDir.copy(_tmpTarget).sub(muzzle).normalize();

  _right.crossVectors(_tmpDir, _up.set(0, 1, 0));
  if (_right.lengthSq() < 1e-6) _right.set(1, 0, 0);
  _right.normalize();
  _up.crossVectors(_right, _tmpDir).normalize();
  const a = Math.random() * Math.PI * 2;
  const r = Math.sqrt(Math.random()) * enemy.spread * U.lerp(1, 0.85, G.adsT);
  _tmpDir.addScaledVector(_right, Math.cos(a) * r).addScaledVector(_up, Math.sin(a) * r).normalize();

  const pr = G.projectiles[G.projCursor];
  G.projCursor = (G.projCursor + 1) % G.projectiles.length;
  pr.active = true;
  pr.pos.copy(muzzle);
  pr.dir.copy(_tmpDir);
  pr.speed = enemy.bulletSpeed;
  pr.damage = enemy.attackDamage;
  pr.life = 2.2;
  pr.whizzed = false;
  pr.source.set(enemy.group.position.x, 1.5 * enemy.scale, enemy.group.position.z);
  pr.mesh.position.copy(pr.pos);
  pr.mesh.quaternion.setFromUnitVectors(_zAxis, _tmpDir);
  pr.mesh.visible = true;

  const atten = U.clamp(1 - dist / 45, 0.16, 0.9);
  const kind = enemy.type === 'heavy' ? 'heavy' : (enemy.type === 'sniper' ? 'sniper' : 'enemy');
  G.audio.shot(kind, atten, G.panFor(enemy.group.position.x, enemy.group.position.z));
}

function onEnemyKilled(enemy, head) {
  G.stats.kills++;
  if (head) G.stats.headshots++;
  registerKill(head, enemy.cfg.score + (head ? 50 : 0));

  const pos = enemy.group.position.clone();
  let drop = null;
  if (enemy.type === 'heavy' || enemy.type === 'sniper') {
    drop = (G.player.hp < 60 && Math.random() < 0.6) ? 'health' : 'ammo';
  } else {
    const r = Math.random();
    const healthChance = G.player.hp < 45 ? 0.24 : 0.14;
    if (r < healthChance) drop = 'health';
    else if (r < healthChance + 0.28) drop = 'ammo';
  }
  if (drop) spawnPickup(drop, pos);
}

/* ---------------- 拾取物 ---------------- */
function spawnPickup(type, pos) {
  const A = pickupAssets;
  const group = new THREE.Group();
  const glow = new THREE.Sprite(type === 'health' ? A.glowGreen : A.glowAmber);
  glow.scale.set(1.2, 1.2, 1);
  glow.position.y = 0.58;
  group.add(glow);
  if (type === 'health') {
    const base = new THREE.Mesh(A.medBox, A.medMat);
    base.castShadow = true;
    group.add(base);
    const c1 = new THREE.Mesh(A.crossA, A.crossMat);
    c1.position.y = 0.155;
    group.add(c1);
    const c2 = new THREE.Mesh(A.crossB, A.crossMat);
    c2.position.y = 0.155;
    group.add(c2);
  } else {
    const base = new THREE.Mesh(A.ammoBox, A.ammoMat);
    base.castShadow = true;
    group.add(base);
    for (let i = 0; i < 4; i++) {
      const b = new THREE.Mesh(A.brassGeo, A.brassMat);
      b.position.set(-0.14 + i * 0.09, 0.17, 0);
      group.add(b);
    }
  }
  const p = new THREE.Vector3(pos.x, 0, pos.z);
  U.resolveCircle(p, 0.3, G.world.obstacles);
  group.position.set(p.x, 0.3, p.z);
  G.scene.add(group);
  G.pickups.push({ type, group, t: 0, phase: Math.random() * 6.28 });
}

function collectPickup(pk) {
  const p = G.player;
  if (pk.type === 'health') {
    p.hp = Math.min(p.maxHp, p.hp + 40);
    G.audio.heal();
    showToast('拾取：医疗包  +40 生命', 1800);
  } else {
    const r = G.weapons.rifle, pi = G.weapons.pistol;
    r.reserve = Math.min(r.reserveMax, r.reserve + 30);
    pi.reserve = Math.min(pi.reserveMax, pi.reserve + 10);
    let sgTxt = '';
    if (G.weapons.shotgun) {
      const sg = G.weapons.shotgun;
      sg.reserve = Math.min(sg.reserveMax, sg.reserve + 12);
      sgTxt = ' / +12';
    }
    G.audio.pickup();
    showToast('拾取：弹药箱  +30 / +10' + sgTxt, 1800);
  }
  G.stats.score += 20;
}

function updatePickups(dt) {
  const p = G.player;
  for (let i = G.pickups.length - 1; i >= 0; i--) {
    const pk = G.pickups[i];
    pk.t += dt;
    pk.group.rotation.y += dt * 0.7;
    pk.group.position.y = 0.3 + Math.sin(pk.t * 2.2 + pk.phase) * 0.04;
    if (pk.t > 36) {
      G.scene.remove(pk.group);
      G.pickups.splice(i, 1);
      continue;
    }
    if (p.dead) continue;
    const dx = p.pos.x - pk.group.position.x, dz = p.pos.z - pk.group.position.z;
    if (dx * dx + dz * dz > 1.4 * 1.4) continue;
    const full = pk.type === 'health'
      ? p.hp >= p.maxHp
      : Object.values(G.weapons).every(w => !w.reserveMax || w.reserve >= w.reserveMax);
    if (full) continue;
    collectPickup(pk);
    G.scene.remove(pk.group);
    G.pickups.splice(i, 1);
  }
}

/* ---------------- 受伤 ---------------- */
function addDamageIndicator(source) {
  if (!source) return;
  const p = G.player;
  const dx = source.x - p.pos.x, dz = source.z - p.pos.z;
  const rel = Math.atan2(dx, dz) - (Math.PI + p.yaw);
  const deg = -U.angleDiff(rel) * 180 / Math.PI;
  let slot = null;
  for (const d of G.dmgInds) {
    if (!slot || d.t < slot.t) slot = d;
  }
  if (!slot) return;
  slot.t = 1.1;
  slot.max = 1.1;
  slot.el.style.transform = 'rotate(' + deg.toFixed(1) + 'deg)';
  slot.el.style.opacity = '1';
}

function damagePlayer(amount, source) {
  const p = G.player;
  if (G.mode !== 'playing' || p.dead) return;
  if (!G.godMode) p.hp -= amount;
  p.lastHurt = G.time;
  p.damageFlash = Math.min(1, p.damageFlash + 0.28 + amount * 0.02);
  p.shake = Math.min(0.85, p.shake + 0.16 + amount * 0.012);
  p.recoilPitch = Math.min(0.3, p.recoilPitch + 0.018 + amount * 0.001);
  addDamageIndicator(source);
  if (!G.godMode && p.hp <= 0) {
    p.hp = 0;
    p.dead = true;
    p.deathT = 0;
    G.overDelay = 1.15;
    G.input.fire = false;
    G.input.ads = false;
    G.audio.hurt();
    G.audio.death();
    resetCombo();
    if (document.pointerLockElement) document.exitPointerLock();
  } else {
    G.audio.hurt();
  }
}

function updateDamageIndicators(dt) {
  for (const d of G.dmgInds) {
    if (d.t > 0) {
      d.t -= dt;
      d.el.style.opacity = d.t > 0 ? Math.max(0, d.t / d.max).toFixed(2) : '0';
    }
  }
}

/* ---------------- 弹道更新 ---------------- */
const _projPrev = new THREE.Vector3();
const _projHit = new THREE.Vector3();
const _capsule = new THREE.Vector3();

function projectileHitsPlayer(prev, cur) {
  const p = G.player;
  for (let i = 0; i < 3; i++) {
    _capsule.set(p.pos.x, p.pos.y + 0.55 + i * 0.45, p.pos.z);
    if (U.pointSegmentDistSq(_capsule, prev, cur) < 0.34 * 0.34) return true;
  }
  return false;
}

function updateProjectiles(dt) {
  for (const pr of G.projectiles) {
    if (!pr.active) continue;
    pr.life -= dt;
    if (pr.life <= 0) {
      pr.active = false;
      pr.mesh.visible = false;
      continue;
    }
    _projPrev.copy(pr.pos);
    pr.pos.addScaledVector(pr.dir, pr.speed * dt);
    const wh = G.world.raycast(_projPrev, pr.dir, pr.speed * dt);
    if (wh) {
      _projHit.copy(_projPrev).addScaledVector(pr.dir, wh.t);
      const ob = wh.obstacle;
      if (ob && ob.explosive) {
        ob.hp -= pr.damage;
        if (ob.hp <= 0) explodeBarrel(ob);
      } else {
        G.fx.worldImpact(_projHit, wh.normal, !(ob && ob.isBarrel), U.rand(0.05, 0.09));
      }
      pr.active = false;
      pr.mesh.visible = false;
      continue;
    }
    if (!G.player.dead && projectileHitsPlayer(_projPrev, pr.pos)) {
      damagePlayer(pr.damage, pr.source);
      pr.active = false;
      pr.mesh.visible = false;
      continue;
    }
    if (!pr.whizzed && !G.player.dead) {
      _capsule.set(G.player.pos.x, G.player.pos.y + 1.45, G.player.pos.z);
      const d2 = U.pointSegmentDistSq(_capsule, _projPrev, pr.pos);
      if (d2 < 1.2 * 1.2) {
        pr.whizzed = true;
        G.audio.whiz(G.panFor(pr.pos.x, pr.pos.z));
      }
    }
    pr.mesh.position.copy(pr.pos);
  }
}

/* ---------------- 玩家更新 ---------------- */
function updatePlayer(dt) {
  const p = G.player, inp = G.input;
  if (p.dead) {
    p.deathT += dt;
    updateCameraPose();
    for (const k in G.weapons) {
      const ww = G.weapons[k];
      if (ww.group) ww.group.visible = false;
      if (ww.flash) ww.flash.visible = false;
    }
    muzzleLight.intensity = 0;
    weaponLight.intensity = 0;
    return;
  }
  const w = G.weapons[G.currentWeapon];
  p.crouchT = U.damp(p.crouchT, p.crouching ? 1 : 0, 12, dt);

  const fwd = ((inp.keys['KeyW'] || inp.keys['ArrowUp']) ? 1 : 0) - ((inp.keys['KeyS'] || inp.keys['ArrowDown']) ? 1 : 0);
  const str = ((inp.keys['KeyD'] || inp.keys['ArrowRight']) ? 1 : 0) - ((inp.keys['KeyA'] || inp.keys['ArrowLeft']) ? 1 : 0);
  let wx = -Math.sin(p.yaw) * fwd + Math.cos(p.yaw) * str;
  let wz = -Math.cos(p.yaw) * fwd - Math.sin(p.yaw) * str;
  const wl = Math.hypot(wx, wz);
  if (wl > 1e-4) { wx /= wl; wz /= wl; }

  const shift = !!(inp.keys['ShiftLeft'] || inp.keys['ShiftRight']);
  const canSprint = shift && fwd > 0 && !p.crouching && !inp.ads && !inp.fire && p.grounded && !G.reloading;
  G.sprinting = canSprint;
  let speed = canSprint ? 6.4 : 4.4;
  if (p.crouching) speed = 2.4;
  if (inp.ads) speed *= 0.55;
  if (G.reloading) speed *= 0.86;
  if (hasAdrenaline()) speed *= 1.08;
  const accel = p.grounded ? 11 : 2.0;
  p.vel.x = U.damp(p.vel.x, wx * speed, accel, dt);
  p.vel.z = U.damp(p.vel.z, wz * speed, accel, dt);

  if (inp.keys['Space'] && p.grounded && !p.crouching) {
    p.vel.y = 5.2;
    p.grounded = false;
    G.audio.jump();
  }
  if (!p.grounded || p.vel.y > 0) p.vel.y -= 17 * dt;
  p.pos.y += p.vel.y * dt;
  if (p.pos.y <= 0) {
    if (!p.grounded && p.vel.y < -2.5) {
      const impact = -p.vel.y;
      p.landDip = -Math.min(0.14, impact * 0.014);
      p.shake = Math.max(p.shake, Math.min(0.3, impact * 0.025));
      G.audio.land();
    }
    p.pos.y = 0;
    p.vel.y = 0;
    p.grounded = true;
  } else {
    p.grounded = false;
  }

  p.pos.x += p.vel.x * dt;
  p.pos.z += p.vel.z * dt;
  G.world.resolveCircle(p.pos, 0.38);
  for (const e of G.enemies) {
    if (e.dead || e.spawnT > 0) continue;
    const dx = p.pos.x - e.group.position.x, dz = p.pos.z - e.group.position.z;
    const rr = 0.38 + e.radius * 0.85;
    const d2 = dx * dx + dz * dz;
    if (d2 < rr * rr && d2 > 1e-6) {
      const d = Math.sqrt(d2), push = rr - d;
      p.pos.x += (dx / d) * push;
      p.pos.z += (dz / d) * push;
    }
  }
  G.world.resolveCircle(p.pos, 0.38);
  p.pos.x = U.clamp(p.pos.x, -24.4, 24.4);
  p.pos.z = U.clamp(p.pos.z, -24.4, 24.4);

  const hSpeed = Math.hypot(p.vel.x, p.vel.z);
  const moving = p.grounded && hSpeed > 0.4;
  p.bobAmt = U.damp(p.bobAmt, moving ? U.clamp(hSpeed / 4.4, 0, 1) * (canSprint ? 1.3 : 1) : 0, 9, dt);
  if (moving) p.bobPhase += dt * (canSprint ? 12.2 : 9.0);
  p.stepAcc += hSpeed * dt;
  const stepLen = canSprint ? 2.4 : 1.9;
  if (moving && p.stepAcc > stepLen) {
    p.stepAcc = 0;
    G.stepAlt = !G.stepAlt;
    G.audio.step(G.stepAlt);
    if (canSprint) p.shake = Math.max(p.shake, 0.035);
  }
  p.landDip = U.damp(p.landDip, 0, 9, dt);
  p.recoilPitch = U.damp(p.recoilPitch, 0, 9, dt);
  p.recoilYaw = U.damp(p.recoilYaw, 0, 9, dt);
  p.shake = U.damp(p.shake, 0, 9, dt);
  p.damageFlash = U.damp(p.damageFlash, 0, 5.5, dt);

  const wantAds = inp.ads && !G.reloading && G.switchT <= 0 && !G.sprinting;
  G.adsT = U.damp(G.adsT, wantAds ? 1 : 0, 12, dt);
  const targetFov = U.lerp(80, w.adsFov, G.adsT);
  if (Math.abs(camera.fov - targetFov) > 0.01) {
    camera.fov = targetFov;
    camera.updateProjectionMatrix();
  }

  if (G.switchT > 0) G.switchT = Math.max(0, G.switchT - dt);
  G.bloom = U.damp(G.bloom, 0, 7, dt);
  if (G.reloading) {
    G.reloadT -= dt;
    if (G.reloadT <= 0) finishReload();
  }

  updateCameraPose();
  updateViewModel(dt);

  // 枪灯
  camera.getWorldDirection(_shootDir);
  w.muzzle.getWorldPosition(weaponLight.position);
  weaponLight.target.position.copy(camera.position).addScaledVector(_shootDir, 16);
  weaponLight.target.updateMatrixWorld();
  weaponLight.intensity = G.weaponBase;

  if (inp.fire && w.auto) tryFire();
}

function updateEnemies(dt) {
  for (const e of G.enemies) e.update(dt);
  let removed = false;
  for (const e of G.enemies) if (e.removeMe) { removed = true; break; }
  if (removed) {
    G.enemies = G.enemies.filter(e => {
      if (e.removeMe) { e.dispose(); return false; }
      return true;
    });
  }
}

/* ---------------- 主更新 ---------------- */
function updateGame(dt) {
  let simDt = dt;
  if (G.hitstop > 0) {
    G.hitstop -= dt;
    simDt = dt * 0.12;
  }
  G.time += simDt;
  if (G.comboT > 0) {
    G.comboT -= simDt;
    if (G.comboT <= 0) { G.comboT = 0; G.combo = 0; }
  }
  if (G.testMode) autoPlay();
  G.world.update(simDt);
  G.world.updateNav(simDt, G.player.pos.x, G.player.pos.z);
  updatePlayer(simDt);
  if (!G.pvp) {
    updateEnemies(simDt);
    updateProjectiles(simDt);
    updatePickups(simDt);
    updateWaves(simDt);
  }
  updateChain(simDt);
  updateCasings(simDt);
  G.fx.update(simDt);
  updateDamageIndicators(simDt);
  if (G.pvp && window.BerthOnline) window.BerthOnline.tick(simDt);
  if (!G.pvp && G.player.dead) {
    G.overDelay -= simDt;
    if (G.overDelay <= 0 && G.mode === 'playing') showGameOver();
  }
  updateHUD(dt);
}

/* ---------------- 测试模式自动瞄准 ---------------- */
function autoPlay() {
  const p = G.player;
  if (p.dead) { G.input.fire = false; return; }
  let tgt = null, best = Infinity;
  for (const e of G.enemies) {
    if (e.dead || e.spawnT > 0) continue;
    const dx = e.group.position.x - p.pos.x, dz = e.group.position.z - p.pos.z;
    const d2 = dx * dx + dz * dz;
    if (!e.hasLOS(Math.sqrt(d2))) continue;
    if (d2 < best) { best = d2; tgt = e; }
  }
  if (tgt) {
    const s = tgt.scale;
    const eyeY = p.pos.y + U.lerp(1.65, 1.08, p.crouchT);
    const dx = tgt.group.position.x - p.pos.x;
    const dz = tgt.group.position.z - p.pos.z;
    const dy = 1.2 * s - eyeY;
    p.recoilPitch = 0;
    p.recoilYaw = 0;
    p.yaw = Math.atan2(-dx, -dz);
    p.pitch = U.clamp(Math.atan2(dy, Math.hypot(dx, dz)), -1.5, 1.5);
    G.input.fire = true;
  } else {
    G.input.fire = false;
  }
}

/* ---------------- HUD ---------------- */
function updateHUD(dt) {
  const p = G.player;
  const w = G.weapons[G.currentWeapon];

  const hp = Math.max(0, Math.ceil(p.hp));
  if (hudCache.hp !== hp) {
    hudCache.hp = hp;
    el.healthNum.textContent = hp;
    el.healthFill.style.width = U.clamp((p.hp / p.maxHp) * 100, 0, 100).toFixed(1) + '%';
    el.healthFill.className = hp <= 30 ? 'low' : (hp <= 60 ? 'mid' : '');
  }

  let wl, ws;
  if (G.pvp) {
    const info = G.pvpInfo || {};
    wl = '死斗' + (info.timeLeft != null ? ' · ' + U.formatTime(info.timeLeft) : '');
    ws = '击杀 ' + (info.kills || 0) + ' · 先到 ' + (info.targetKills || 10) + ' 杀';
  } else if (G.waveState === 'active') {
    wl = '第 ' + G.wave + ' 波';
    ws = '剩余敌人 ' + (G.waveQueue.length + countAlive());
  } else if (G.wave > 0) {
    wl = '第 ' + G.wave + ' 波 · 已肃清';
    ws = '下一波 ' + Math.max(0, Math.ceil(G.waveTimer)) + ' 秒';
  } else {
    wl = '准备接敌';
    ws = '守住堆场';
  }
  if (hudCache.wl !== wl) { hudCache.wl = wl; el.waveLabel.textContent = wl; }
  if (hudCache.ws !== ws) { hudCache.ws = ws; el.waveSub.textContent = ws; }
  const kicker = G.pvp ? '第七泊位 · 联机死斗' : '第七泊位 · 夜班';
  if (hudCache.kicker !== kicker) { hudCache.kicker = kicker; if (el.hudKicker) el.hudKicker.textContent = kicker; }

  const comboShow = G.combo >= 2 && G.comboT > 0 && !p.dead;
  if (hudCache.comboShow !== comboShow) {
    hudCache.comboShow = comboShow;
    el.combo.classList.toggle('show', comboShow);
    if (!comboShow) el.combo.classList.remove('pop');
  }
  if (comboShow) {
    if (hudCache.combo !== G.combo) {
      hudCache.combo = G.combo;
      el.comboTitle.textContent = comboLabel(G.combo);
      el.comboCount.textContent = G.combo;
      el.combo.classList.toggle('hot', G.combo >= 3);
      el.combo.classList.remove('pop');
      void el.combo.offsetWidth;
      el.combo.classList.add('pop');
    }
    el.comboFill.style.transform = 'scaleX(' + U.clamp(G.comboT / 4.2, 0, 1).toFixed(3) + ')';
  } else {
    hudCache.combo = 0;
  }

  if (hudCache.weapon !== w.key) {
    hudCache.weapon = w.key;
    el.weaponName.textContent = w.name;
  }
  if (hudCache.mag !== w.mag) {
    hudCache.mag = w.mag;
    el.magCount.textContent = w.mag;
    el.magCount.classList.toggle('low', w.mag <= Math.ceil(w.magSize * 0.25));
  }
  if (hudCache.reserve !== w.reserve) {
    hudCache.reserve = w.reserve;
    el.reserveCount.textContent = w.reserve;
  }

  let hint, hintCls;
  if (G.reloading) { hint = '换弹中…'; hintCls = 'reloading'; }
  else if (G.sprinting) { hint = '冲刺中'; hintCls = ''; }
  else if (w.mag === 0 && w.reserve > 0) { hint = '按 R 换弹'; hintCls = ''; }
  else if (w.mag === 0 && w.reserve === 0) { hint = '弹药耗尽 — 切换武器'; hintCls = 'danger'; }
  else { hint = 'R 换弹'; hintCls = ''; }
  if (hudCache.hint !== hint || hudCache.hintCls !== hintCls) {
    hudCache.hint = hint;
    hudCache.hintCls = hintCls;
    el.ammoHint.textContent = hint;
    el.ammoHint.className = hintCls;
  }

  const adsHide = (G.adsT > 0.55 && w.key !== 'shotgun') || p.dead;
  if (hudCache.adsHide !== adsHide) {
    hudCache.adsHide = adsHide;
    el.crosshair.classList.toggle('ads', adsHide);
  }
  if (!adsHide) {
    const spread = currentSpread(w);
    const gap = 5 + Math.tan(spread) * (window.innerHeight / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    if (hudCache.gap === undefined || Math.abs(hudCache.gap - gap) > 0.25) {
      hudCache.gap = gap;
      el.crosshair.style.setProperty('--gap', gap.toFixed(1) + 'px');
    }
  }

  let vig = U.clamp(p.damageFlash, 0, 1) * 0.85;
  if (!p.dead && p.hp < 35) {
    vig = Math.max(vig, (1 - p.hp / 35) * (0.3 + 0.07 * Math.sin(G.time * 5)));
  }
  vig = Math.round(U.clamp(vig, 0, 1) * 100) / 100;
  if (hudCache.vig !== vig) {
    hudCache.vig = vig;
    el.vignette.style.opacity = vig;
  }
}

/* ---------------- 界面事件 ---------------- */
function startFromMenu() {
  G.pvp = false;
  G.audio.init();
  G.audio.setVolume(settings.volume / 100);
  startGame();
  requestLock();
}
el.btnStart.addEventListener('click', startFromMenu);
el.btnAgain.addEventListener('click', startFromMenu);
el.btnSettings.addEventListener('click', () => { show('settings'); });
el.btnHelp.addEventListener('click', () => { show('help'); });
el.btnResume.addEventListener('click', () => {
  G.audio.init();
  requestLock();
});
el.btnPauseSettings.addEventListener('click', () => { show('settings'); });
el.btnPauseRestart.addEventListener('click', () => { if (G.pvp) return; startFromMenu(); });
el.btnPauseMenu.addEventListener('click', () => {
  if (G.pvp && window.BerthOnline) { window.BerthOnline.leaveToMenu(); return; }
  toMenu();
});
el.btnGoMenu.addEventListener('click', toMenu);
document.querySelectorAll('[data-close]').forEach(btn => {
  btn.addEventListener('click', () => {
    const target = btn.getAttribute('data-close');
    hide(target === 'help-modal' ? 'help' : 'settings');
  });
});
el.pause.addEventListener('click', e => {
  if (e.target === el.pause) requestLock();
});

el.setQuality.value = settings.quality;
el.setSens.value = settings.sensitivity;
el.setVol.value = settings.volume;
el.sensVal.textContent = Number(settings.sensitivity).toFixed(2);
el.volVal.textContent = settings.volume;

el.setQuality.addEventListener('change', () => {
  settings.quality = el.setQuality.value;
  G.autoFallback = false;
  G.perfScale = 1;
  applyQuality(settings.quality === 'auto' ? G.autoBaseEff : settings.quality);
  saveSettings();
  G.audio.ui();
});
el.setSens.addEventListener('input', () => {
  settings.sensitivity = parseFloat(el.setSens.value) || 1;
  el.sensVal.textContent = settings.sensitivity.toFixed(2);
  saveSettings();
});
el.setVol.addEventListener('input', () => {
  settings.volume = parseInt(el.setVol.value, 10) || 0;
  el.volVal.textContent = settings.volume;
  G.audio.setVolume(settings.volume / 100);
  saveSettings();
});

for (let i = 0; i < 4; i++) {
  const d = document.createElement('div');
  d.className = 'dmg-ind';
  el.damageDirs.appendChild(d);
  G.dmgInds.push({ el: d, t: 0, max: 1 });
}

window.addEventListener('error', e => {
  if (!el.fatal) return;
  el.fatal.classList.remove('hidden');
  el.fatal.textContent = '运行出错：' + (e.message || '未知错误') + '\n请刷新页面重试。';
});
window.addEventListener('unhandledrejection', e => {
  if (!el.fatal) return;
  el.fatal.classList.remove('hidden');
  el.fatal.textContent = '运行出错：' + (e.reason && e.reason.message ? e.reason.message : e.reason) + '\n请刷新页面重试。';
});

/* ---------------- 主循环 ---------------- */
function loop(now) {
  requestAnimationFrame(loop);
  let rawDt = (now - G.last) / 1000;
  G.last = now;
  if (!(rawDt > 0)) rawDt = 1 / 60;
  const realDt = rawDt;
  if (rawDt > 0.2) rawDt = 0.2;
  const dt = Math.min(rawDt, 0.05);

  G.fpsAcc += realDt;
  G.fpsFrames++;
  if (G.fpsAcc >= 0.5) {
    const fpsNow = G.fpsFrames / G.fpsAcc;
    G.fpsValue = fpsNow;
    G.fpsAcc = 0;
    G.fpsFrames = 0;
    setText(el.fpsVal, Math.round(fpsNow) + ' FPS');
    if (G.mode === 'playing' && !G.paused && !G.testMode && settings.quality === 'auto' && !G.player.dead && !document.hidden && fpsNow > 0) {
      if (fpsNow < 33 && !G.autoFallback && G.quality !== 'low') {
        G.autoFallback = true;
        G.perfScale = 1;
        applyQuality('low');
        showToast('帧率偏低，已自动降低画质以保持流畅');
      } else if (fpsNow < 24 && G.autoFallback && G.quality === 'low' && G.perfScale > 0.71) {
        G.perfScale = 0.7;
        applyQuality('low');
        showToast('已启用极限性能模式');
      }
    }
  }

  if (G.mode === 'menu') {
    G.menuTime += dt;
    G.world.update(dt);
    G.world.updateWeather(dt, camera);
    G.world.menuCamera(camera, G.menuTime);
  } else if (G.mode === 'playing') {
    if (!G.paused) {
      updateGame(dt);
      G.world.updateWeather(dt, camera);
    }
  } else {
    G.world.update(dt);
    G.world.updateWeather(dt, camera);
  }
  renderer.render(scene, camera);
}

/* ---------------- 启动 ---------------- */
applyQuality(initialEff);
audio.setVolume(settings.volume / 100);
world.menuCamera(camera, 0);
renderer.render(scene, camera);
if (SHOWFRAME) snapshotCanvas();

window.__game = G;
G.debug = {
  startGame, resetGame, toMenu, spawnEnemy, beginWave, explodeBarrel, applyQuality,
  damagePlayer, showGameOver, updateGame, waveComposition, makeWeapons, snapshotCanvas,
  switchWeapon, startReload, tryFire, requestLock, registerKill, resetCombo,
  lightning() { world.triggerLightning(camera); },
  killAll() {
    for (const e of G.enemies) if (!e.dead) e.damage(99999, false, null, null);
  }
};

setTimeout(() => audio.preloadSamples(), 2800);
requestAnimationFrame(loop);
if (TEST_MODE) {
  startGame();
  showToast('测试模式：自动瞄准 / 无敌', 3000);
  const frameCount = parseInt(URL_PARAMS.get('frames') || '0', 10) || 0;
  if (frameCount > 0) {
    for (let i = 0; i < frameCount; i++) updateGame(1 / 60);
    G.paused = true;
    renderer.render(scene, camera);
    if (SHOWFRAME) snapshotCanvas();
  }
  if (DIAG.length) {
    el.fatal.classList.remove('hidden');
    el.fatal.textContent = '控制台错误：\n' + DIAG.join('\n');
  }
}
})().catch(err => {
  console.error(err);
  const f = document.getElementById('fatal');
  if (f) {
    f.classList.remove('hidden');
    f.textContent = '启动失败：' + (err && err.message ? err.message : err);
  }
});
