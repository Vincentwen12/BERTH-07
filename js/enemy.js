'use strict';
/* ============================================================
 *  enemy.js — 战术敌人：造型、姿态、瞄准点射、换弹与寻路
 * ============================================================ */
class Enemy {
  static initAssets() {
    if (Enemy.GEO) return;
    const G = {};
    G.torso = new THREE.BoxGeometry(0.5, 0.58, 0.28);
    G.leg = new THREE.BoxGeometry(0.17, 0.8, 0.19);
    G.arm = new THREE.BoxGeometry(0.13, 0.5, 0.15);
    G.head = new THREE.SphereGeometry(0.16, 12, 10);
    G.helmet = new THREE.SphereGeometry(0.195, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58);
    G.goggles = new THREE.BoxGeometry(0.21, 0.055, 0.05);
    G.carrier = new THREE.BoxGeometry(0.42, 0.38, 0.06);
    G.pouch = new THREE.BoxGeometry(0.32, 0.11, 0.06);
    G.pack = new THREE.BoxGeometry(0.32, 0.36, 0.16);
    G.band = new THREE.BoxGeometry(0.15, 0.075, 0.16);
    G.gun = new THREE.BoxGeometry(0.07, 0.1, 0.7);
    G.gunOptic = new THREE.BoxGeometry(0.045, 0.055, 0.1);
    G.ammoBox = new THREE.BoxGeometry(0.12, 0.15, 0.18);
    G.blade = new THREE.BoxGeometry(0.035, 0.06, 0.42);
    Enemy.GEO = G;

    Enemy.MAT = {
      gun: new THREE.MeshStandardMaterial({ color: 0x22262a, roughness: 0.42, metalness: 0.62, envMapIntensity: 0.9 }),
      fabricDark: new THREE.MeshStandardMaterial({ color: 0x2a2c2e, roughness: 0.95, metalness: 0.02, envMapIntensity: 0.2 }),
      glove: new THREE.MeshStandardMaterial({ color: 0x2a2926, roughness: 0.9, metalness: 0.03, envMapIntensity: 0.2 }),
      goggles: new THREE.MeshStandardMaterial({ color: 0x1a2228, roughness: 0.2, metalness: 0.7, envMapIntensity: 1.2 }),
      gear: new THREE.MeshStandardMaterial({ color: 0x5a503f, roughness: 0.86, metalness: 0.06, envMapIntensity: 0.3 })
    };

    Enemy.TYPES = {
      grunt: {
        label: '步枪兵', body: 0x4a5144, accent: 0x665843, band: 0x6e2d24,
        hp: 80, speed: 2.1, damage: 16, scale: 1.0, radius: 0.36, score: 100,
        spread: 0.034, bulletSpeed: 88, ranged: true, burst: 2, burstInterval: 0.11,
        aimMin: 0.35, aimMax: 0.6, cooldownMin: 1.5, cooldownMax: 2.4,
        mag: 12, reloadTime: 2.2, prefMin: 7, prefMax: 21, maxRange: 40
      },
      rusher: {
        label: '突击手', body: 0x3a3f43, accent: 0x5c584c, band: 0x8a6c2f,
        hp: 55, speed: 4.2, damage: 24, scale: 0.94, radius: 0.34, score: 130,
        spread: 0.05, bulletSpeed: 80, ranged: false, burst: 1, burstInterval: 0.12,
        aimMin: 0.2, aimMax: 0.3, cooldownMin: 1, cooldownMax: 2,
        mag: 0, reloadTime: 1, prefMin: 0, prefMax: 0, maxRange: 0
      },
      heavy: {
        label: '机枪手', body: 0x3f4851, accent: 0x4e5863, band: 0x657387,
        hp: 260, speed: 1.25, damage: 11, scale: 1.22, radius: 0.45, score: 260,
        spread: 0.04, bulletSpeed: 82, ranged: true, burst: 4, burstInterval: 0.09,
        aimMin: 0.5, aimMax: 0.8, cooldownMin: 2.6, cooldownMax: 3.4,
        mag: 30, reloadTime: 3.0, prefMin: 10, prefMax: 25, maxRange: 46
      },
      sniper: {
        label: '狙击手', body: 0x3d4445, accent: 0x7a3b2c, band: 0x9b3324,
        hp: 125, speed: 1.7, damage: 42, scale: 1.02, radius: 0.36, score: 240,
        spread: 0.006, bulletSpeed: 128, ranged: true, burst: 1, burstInterval: 0.12,
        aimMin: 1.1, aimMax: 1.45, cooldownMin: 2.6, cooldownMax: 3.8,
        mag: 5, reloadTime: 3.2, prefMin: 16, prefMax: 30, maxRange: 55
      }
    };
  }

  constructor(game, type, x, z) {
    Enemy.initAssets();
    this.game = game;
    this.type = type;
    this.cfg = Enemy.TYPES[type];
    const cfg = this.cfg;
    const wave = game.wave || 1;

    this.scale = cfg.scale;
    this.radius = cfg.radius;
    this.maxHp = Math.round(cfg.hp * (1 + (wave - 1) * 0.06));
    this.hp = this.maxHp;
    this.attackDamage = cfg.damage * (1 + (wave - 1) * 0.035);
    this.spread = cfg.spread;
    this.bulletSpeed = cfg.bulletSpeed;
    this.speed = cfg.speed * (1 + Math.min(wave - 1, 12) * 0.015);

    this.dead = false;
    this.removeMe = false;
    this.deathT = 0;
    this.fallTarget = -Math.PI / 2;
    this.spawnT = 0.35;
    this.hitFlash = 0;
    this.flinch = 0;
    this.flashT = 0;
    this.recoil = 0;
    this.aimPose = 0.25;
    this.yaw = Math.atan2(game.player.pos.x - x, game.player.pos.z - z);
    this.seed = Math.random() * 10;
    this.walkPhase = Math.random() * 6.28;
    this.strafeDir = Math.random() < 0.5 ? -1 : 1;
    this.strafeT = U.rand(0.65, 1.7);
    this.meleeT = 0.4;
    this.meleeAnim = 0;
    this.stuckT = 0;
    this.stepAcc = 0;
    this.wantAim = false;
    this.aimPose = 0.25;
    this.visibleToPlayer = false;

    // 开火状态机
    this.fireState = 'idle';
    this.shootT = U.rand(0.8, 1.9);
    this.aimT = 0;
    this.burstLeft = 0;
    this.burstT = 0;
    this.reloadT = 0;
    this.ammoLeft = cfg.mag || 0;

    // 每个敌人独有的受击闪光材质
    this.matBody = new THREE.MeshStandardMaterial({
      color: cfg.body, roughness: 0.82, metalness: 0.18, envMapIntensity: 0.4,
      emissive: 0xff5522, emissiveIntensity: 0
    });
    this.matAccent = new THREE.MeshStandardMaterial({
      color: cfg.accent, roughness: 0.74, metalness: 0.22, envMapIntensity: 0.45,
      emissive: 0xff5522, emissiveIntensity: 0
    });

    this.useModel = !!(game.models && (game.models.soldierTemplate || game.models.swatTemplate) && window.SkeletonUtils);
    this.modelKind = this.useModel
      ? (cfg.ranged
          ? (game.models.soldierTemplate ? 'soldier' : 'swat')
          : (game.models.swatTemplate ? 'swat' : 'soldier'))
      : 'box';
    this.headY = 1.7;
    this.bodyTop = 1.58;
    this.gunLower = 0;
    this.gunMountY = 1.18;
    this._buildModel();
    if (this.type === 'sniper') this._buildLaser();

    this.group.position.set(x, 0, z);
    this.group.scale.setScalar(this.scale * 0.05);
    this.group.rotation.order = 'YXZ';
    this.group.rotation.y = this.yaw;
    game.scene.add(this.group);

    this._head = new THREE.Vector3();
    this._box = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
    this._eye = new THREE.Vector3();
    this._tgt = new THREE.Vector3();
    this._dir = new THREE.Vector3();
    this._muzzleWorld = new THREE.Vector3();
    this._flow = new THREE.Vector2();
  }

  _buildModel() {
    if (this.useModel) {
      this._buildModelGLTF();
      return;
    }
    const G = Enemy.GEO, M = Enemy.MAT;
    const cfg = this.cfg;
    const root = new THREE.Group();
    this.group = root;

    const add = (geo, mat, x, y, z, parent, cast) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = cast !== false;
      m.receiveShadow = false;
      parent.add(m);
      return m;
    };

    const upper = new THREE.Group();
    this.upper = upper;
    root.add(upper);

    // 躯干 + 防弹背心 + 弹匣包 + 背包
    add(G.torso, this.matBody, 0, 1.2, 0, upper);
    add(G.carrier, this.matAccent, 0, 1.24, 0.17, upper, false);
    add(G.pouch, M.gear, 0, 1.1, 0.205, upper, false);
    add(G.pack, M.gear, 0, 1.26, -0.22, upper, false);

    // 头：巴拉克拉法帽 + 头盔 + 护目镜
    this.head = new THREE.Group();
    this.head.position.set(0, 1.68, 0);
    upper.add(this.head);
    add(G.head, M.fabricDark, 0, 0, 0, this.head, false);
    add(G.helmet, this.matAccent, 0, 0.02, -0.005, this.head);
    add(G.goggles, M.goggles, 0, 0.02, 0.145, this.head, false);

    // 腿
    this.legL = new THREE.Group();
    this.legL.position.set(-0.13, 0.86, 0);
    root.add(this.legL);
    add(G.leg, this.matBody, 0, -0.42, 0, this.legL);
    this.legR = new THREE.Group();
    this.legR.position.set(0.13, 0.86, 0);
    root.add(this.legR);
    add(G.leg, this.matBody, 0, -0.42, 0, this.legR);

    // 手臂
    this.armL = new THREE.Group();
    this.armL.position.set(-0.32, 1.43, 0.02);
    upper.add(this.armL);
    add(G.arm, this.matBody, 0, -0.25, 0, this.armL, false);
    this.armR = new THREE.Group();
    this.armR.position.set(0.32, 1.43, 0.02);
    upper.add(this.armR);
    add(G.arm, this.matBody, 0, -0.25, 0, this.armR, false);
    // 识别臂带
    add(G.band, this.matAccent, 0, -0.14, 0, this.armR, false);

    if (cfg.ranged) {
      this.gunGroup = new THREE.Group();
      this.gunGroup.position.set(0.16, 1.27, 0.30);
      upper.add(this.gunGroup);
      add(G.gun, M.gun, 0, 0, 0.26, this.gunGroup, false);
      add(G.gunOptic, M.gun, 0, 0.075, 0.2, this.gunGroup, false);
      if (this.type === 'heavy') {
        add(G.ammoBox, M.gear, 0.08, -0.06, 0.18, this.gunGroup, false);
        this.gunGroup.scale.set(1.18, 1.18, 1.18);
      }
      this.muzzleAnchor = new THREE.Object3D();
      this.muzzleAnchor.position.set(0, 0, 0.64);
      this.gunGroup.add(this.muzzleAnchor);
      this.flash = new THREE.Sprite(new THREE.SpriteMaterial({
        map: Tex.muzzle(), color: 0xffd7a0, blending: THREE.AdditiveBlending,
        depthWrite: false, transparent: true, toneMapped: false
      }));
      this.flash.position.set(0, 0, 0.68);
      this.flash.scale.set(0.62, 0.62, 1);
      this.flash.visible = false;
      this.gunGroup.add(this.flash);
    } else {
      this.gunGroup = new THREE.Group();
      this.gunGroup.position.set(0.34, 1.05, 0.42);
      this.gunGroup.rotation.x = -1.25;
      upper.add(this.gunGroup);
      add(G.blade, M.gun, 0, 0, 0.2, this.gunGroup, false);
    }
  }

  _buildModelGLTF() {
    const mods = this.game.models;
    const cfg = this.cfg;
    const root = new THREE.Group();
    this.group = root;
    const visual = new THREE.Group();
    this.visual = visual;
    root.add(visual);

    const model = SkeletonUtils.clone(this.modelKind === 'soldier' ? mods.soldierTemplate : mods.swatTemplate);
    this.model = model;
    visual.add(model);
    this.headY = this.modelKind === 'soldier' ? (mods.soldierHeadY || 1.7) : (mods.swatHeadY || 1.7);
    this.bodyTop = this.modelKind === 'soldier' ? (mods.soldierBodyTop || 1.58) : (mods.swatBodyTop || 1.58);

    const cloneMap = new Map();
    const glowMats = [];
    model.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = false;
      o.frustumCulled = false;
      const src = Array.isArray(o.material) ? o.material : [o.material];
      const clones = src.map(m => {
        let c = cloneMap.get(m.uuid);
        if (!c) {
          c = m.clone();
          const nm = m.name || '';
          if (/Swat_Black/i.test(nm)) {
            c.color.setHex(cfg.accent);
            c.roughness = 0.86;
            c.metalness = 0.06;
            c.envMapIntensity = 0.35;
          } else if (/Swat/i.test(nm)) {
            c.color.setHex(cfg.body);
            c.roughness = 0.88;
            c.metalness = 0.04;
            c.envMapIntensity = 0.3;
          }
          c.emissive = c.emissive || new THREE.Color(0);
          c.emissive.setHex(0xff5522);
          c.emissiveIntensity = 0;
          c.envMapIntensity = 0.5;
          c.needsUpdate = true;
          cloneMap.set(m.uuid, c);
          glowMats.push(c);
        }
        return c;
      });
      o.material = Array.isArray(o.material) ? clones : clones[0];
    });
    this.glowMats = glowMats;
    this.matBody = null;
    this.matAccent = null;

    if (this.modelKind === 'swat') {
      this.mixer = new THREE.AnimationMixer(model);
      this.clips = {};
      for (const clip of mods.swatAnimations) {
        const short = (clip.name || '').split('|').pop();
        this.clips[short] = clip;
      }
      this.currentAction = null;
      this.currentClip = null;
      this._setClip(this.type === 'rusher' ? 'Idle' : 'Idle', 0);
    } else {
      this.mixer = null;
      this.bonePoses = {};
      const wanted = {
        'uplegl': 'uplegL', 'uplegr': 'uplegR',
        'legl': 'legL', 'legr': 'legR',
        'chest': 'chest', 'spine': 'spine', 'head': 'head'
      };
      model.traverse(o => {
        if (!o.isBone) return;
        const key = wanted[(o.name || '').toLowerCase()];
        if (key) this.bonePoses[key] = { bone: o, base: o.quaternion.clone() };
      });
      this._q = new THREE.Quaternion();
      this._axisX = new THREE.Vector3(1, 0, 0);
    }

    if (this.modelKind === 'soldier' && cfg.ranged) {
      this.weaponMount = null;
      const mp = mods.soldierMuzzle || new THREE.Vector3(0, 1.35, 0.55);
      this.muzzleAnchor = new THREE.Object3D();
      this.muzzleAnchor.position.copy(mp);
      visual.add(this.muzzleAnchor);
      this.flash = new THREE.Sprite(new THREE.SpriteMaterial({
        map: Tex.muzzle(), color: 0xffd7a0, blending: THREE.AdditiveBlending,
        depthWrite: false, transparent: true, toneMapped: false
      }));
      this.flash.position.copy(mp);
      this.flash.scale.set(0.6, 0.6, 1);
      this.flash.visible = false;
      visual.add(this.flash);
    } else if (cfg.ranged) {
      this.weaponMount = new THREE.Group();
      this.weaponMount.position.set(0.16, this.gunMountY, 0.34);
      visual.add(this.weaponMount);
      const gun = mods.gunEnemy.clone(true);
      gun.traverse(o => {
        if (o.isMesh) {
          o.castShadow = false;
          o.receiveShadow = false;
        }
      });
      this.weaponMount.add(gun);
      this.muzzleAnchor = new THREE.Object3D();
      this.muzzleAnchor.position.set(0, 0.02, 0.43);
      gun.add(this.muzzleAnchor);
      this.flash = new THREE.Sprite(new THREE.SpriteMaterial({
        map: Tex.muzzle(), color: 0xffd7a0, blending: THREE.AdditiveBlending,
        depthWrite: false, transparent: true, toneMapped: false
      }));
      this.flash.position.copy(this.muzzleAnchor.position);
      this.flash.scale.set(0.5, 0.5, 1);
      this.flash.visible = false;
      gun.add(this.flash);
    } else {
      this.weaponMount = null;
    }
  }

  _buildLaser() {
    const geo = new THREE.CylinderGeometry(0.012, 0.012, 1, 5, 1, true);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xff3b24, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
      depthWrite: false, toneMapped: false, fog: false
    });
    this.laser = new THREE.Mesh(geo, mat);
    this.laser.frustumCulled = false;
    this.laser.visible = false;
    this.laser.renderOrder = 7;
    this.game.scene.add(this.laser);
    this._laserFrom = new THREE.Vector3();
    this._laserTo = new THREE.Vector3();
    this._laserDir = new THREE.Vector3();
    this._laserQ = new THREE.Quaternion();
    this._upY = new THREE.Vector3(0, 1, 0);
  }

  _updateLaser(active) {
    if (!this.laser) return;
    if (!active || this.dead) { this.laser.visible = false; return; }
    const g = this.game, p = g.player;
    this.group.updateMatrixWorld(true);
    if (this.muzzleAnchor) this.muzzleAnchor.getWorldPosition(this._laserFrom);
    else this._laserFrom.set(this.group.position.x, 1.3 * this.scale, this.group.position.z);
    this._laserTo.set(p.pos.x, p.pos.y + (p.crouching ? 0.92 : 1.22), p.pos.z);
    this._laserDir.copy(this._laserTo).sub(this._laserFrom);
    const dist = this._laserDir.length();
    if (dist < 0.01) { this.laser.visible = false; return; }
    this._laserDir.multiplyScalar(1 / dist);
    const wh = g.world.raycast(this._laserFrom, this._laserDir, dist);
    const len = wh ? Math.max(0.25, wh.t) : dist;
    this.laser.position.copy(this._laserFrom).addScaledVector(this._laserDir, len * 0.5);
    this._laserQ.setFromUnitVectors(this._upY, this._laserDir);
    this.laser.quaternion.copy(this._laserQ);
    this.laser.scale.set(1, len, 1);
    this.laser.visible = true;
    this.laser.material.opacity = 0.58 + 0.22 * Math.sin(g.time * 19 + this.seed);
  }

  _setClip(name, fade) {
    if (!this.mixer) return;
    if (this.currentClip === name) return;
    const clip = this.clips && this.clips[name];
    if (!clip) return;
    const action = this.mixer.clipAction(clip);
    action.reset();
    action.enabled = true;
    if (name === 'Death') {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    } else {
      action.setLoop(THREE.LoopRepeat, Infinity);
    }
    if (fade > 0) action.fadeIn(fade);
    action.play();
    if (this.currentAction && this.currentAction !== action) this.currentAction.fadeOut(fade || 0.1);
    this.currentAction = action;
    this.currentClip = name;
  }

  _animateModel(dt, moving) {
    if (this.modelKind === 'soldier') {
      this._animateSoldier(dt, moving);
      return;
    }
    this._setClip(moving > 0.15 ? 'Run' : 'Idle', 0.18);
    if (this.visual) this.visual.rotation.x = -this.flinch * 0.1;
  }

  _poseBone(key, angle) {
    const e = this.bonePoses && this.bonePoses[key];
    if (!e) return;
    e.bone.quaternion.copy(e.base);
    if (angle) {
      this._q.setFromAxisAngle(this._axisX, angle);
      e.bone.quaternion.multiply(this._q);
    }
  }

  _animateSoldier(dt, moving) {
    const mv = moving > 0.1 ? Math.min(1, moving) : 0;
    if (mv > 0) this.walkPhase += dt * (6.0 + this.speed * 1.6);
    const sw = Math.sin(this.walkPhase) * 0.5 * mv;
    const kL = Math.max(0, Math.sin(this.walkPhase + Math.PI * 0.5)) * 0.42 * mv;
    const kR = Math.max(0, Math.sin(this.walkPhase - Math.PI * 0.5)) * 0.42 * mv;
    this._poseBone('uplegL', sw);
    this._poseBone('uplegR', -sw);
    this._poseBone('legL', -kL);
    this._poseBone('legR', -kR);
    this._poseBone('chest', Math.sin((this.game.time + this.seed) * 1.6) * 0.012 * (mv ? 0.4 : 1));
    if (this.visual) {
      this.visual.position.y = Math.abs(Math.sin(this.walkPhase)) * 0.022 * mv;
      this.visual.rotation.x = -this.flinch * 0.1;
    }
  }

  /** 射线命中检测：返回 {t, head} 或 null */
  hitTest(origin, dir, maxDist) {
    if (this.dead || this.spawnT > 0) return null;
    const s = this.scale;
    const px = this.group.position.x, pz = this.group.position.z;
    this._head.set(px, this.headY * s, pz);
    const th = U.raySphere(origin, dir, this._head, 0.215 * s);
    const box = this._box;
    box.min.x = px - 0.3 * s; box.max.x = px + 0.3 * s;
    box.min.y = 0.08 * s; box.max.y = this.bodyTop * s;
    box.min.z = pz - 0.23 * s; box.max.z = pz + 0.23 * s;
    const tb = U.rayAABB(origin, dir, box, maxDist);
    let best = null;
    if (tb !== null && tb.t < maxDist) best = { t: tb.t, head: false };
    if (th !== null && th < maxDist && (best === null || th <= best.t + 0.06)) best = { t: th, head: true };
    return best;
  }

  damage(amount, head, point, dir) {
    if (this.dead || this.spawnT > 0) return false;
    this.hp -= amount;
    this.hitFlash = 0.09;
    this.flinch = Math.min(1, this.flinch + 0.35 + amount / 160);
    this.strafeDir = Math.random() < 0.5 ? -1 : 1;
    this.strafeT = U.rand(0.55, 1.15);
    if (point) this.game.fx.blood(point, dir || null);
    if (this.hp <= 0) {
      this.die(head);
      return true;
    }
    // 被打断瞄准，相当于火力压制
    if (this.fireState === 'aim') {
      this.fireState = 'idle';
      this.shootT = U.rand(0.25, 0.7);
    } else if (this.fireState === 'burst') {
      this.fireState = 'idle';
      this.burstLeft = 0;
      this.shootT = U.rand(0.15, 0.5);
    }
    return false;
  }

  die(head) {
    if (this.dead) return;
    this.dead = true;
    this.deathT = 0;
    this.fallTarget = -Math.PI / 2 * (0.85 + Math.random() * 0.3);
    this.flashT = 0;
    if (this.flash) this.flash.visible = false;
    if (this.laser) this.laser.visible = false;
    if (this.useModel) this._setClip('Death', 0.05);
    this.game.onEnemyKilled(this, head);
  }

  hasLOS(dist) {
    const p = this.game.player;
    const s = this.scale;
    const pos = this.group.position;
    this._eye.set(pos.x, 1.54 * s, pos.z);
    const targetY = p.pos.y + (p.crouching ? 0.92 : 1.22);
    this._tgt.set(p.pos.x, targetY, p.pos.z);
    this._dir.copy(this._tgt).sub(this._eye);
    const len = this._dir.length();
    if (len < 0.01) return true;
    this._dir.divideScalar(len);
    const hit = this.game.world.raycast(this._eye, this._dir, len);
    return !hit || hit.t > len - 0.35;
  }

  fireAtPlayer() {
    const g = this.game;
    if (this.dead || g.player.dead) return;
    if (this.flash) {
      this.flash.visible = true;
      this.flash.material.rotation = Math.random() * Math.PI * 2;
    }
    this.flashT = 0.05;
    this.recoil = 1;
    this.group.updateMatrixWorld(true);
    if (this.muzzleAnchor) {
      this.muzzleAnchor.getWorldPosition(this._muzzleWorld);
    } else {
      this._muzzleWorld.set(this.group.position.x, 1.3 * this.scale, this.group.position.z);
    }
    g.enemyShoot(this, this._muzzleWorld);
  }

  _updateFireState(dt, los, dist) {
    const cfg = this.cfg;
    const inRange = los && dist < cfg.maxRange;
    this.wantAim = inRange;
    if (this.fireState === 'reload') {
      this.reloadT -= dt;
      if (this.reloadT <= 0) {
        this.ammoLeft = cfg.mag;
        this.fireState = 'idle';
        this.shootT = U.rand(0.3, 0.7);
      }
      return;
    }
    if (!inRange) {
      if (this.fireState !== 'idle') {
        this.fireState = 'idle';
        this.burstLeft = 0;
      }
      this.shootT = Math.max(this.shootT, 0.25);
      return;
    }
    if (this.fireState === 'idle') {
      this.shootT -= dt;
      if (this.shootT <= 0) {
        if (this.ammoLeft <= 0) {
          this.fireState = 'reload';
          this.reloadT = cfg.reloadTime;
          const atten = U.clamp(1 - dist / 28, 0.1, 0.35);
          this.game.audio.reload(cfg.reloadTime, atten);
        } else {
          this.fireState = 'aim';
          this.aimT = U.rand(cfg.aimMin, cfg.aimMax);
        }
      }
    } else if (this.fireState === 'aim') {
      this.aimT -= dt;
      if (this.aimT <= 0) {
        this.fireState = 'burst';
        this.burstLeft = cfg.burst;
        this.burstT = 0;
      }
    } else if (this.fireState === 'burst') {
      this.burstT -= dt;
      if (this.burstT <= 0 && this.burstLeft > 0) {
        this.fireAtPlayer();
        this.burstLeft--;
        this.ammoLeft--;
        this.burstT = cfg.burstInterval;
      }
      if (this.burstLeft <= 0) {
        if (this.ammoLeft <= 0) {
          this.fireState = 'reload';
          this.reloadT = cfg.reloadTime;
          const atten = U.clamp(1 - dist / 28, 0.1, 0.35);
          this.game.audio.reload(cfg.reloadTime, atten);
        } else {
          this.fireState = 'idle';
          this.shootT = U.rand(cfg.cooldownMin, cfg.cooldownMax);
        }
      }
    }
  }

  update(dt) {
    if (this.mixer) this.mixer.update(dt);
    if (this.hitFlash > 0) {
      this.hitFlash -= dt;
      const k = Math.max(0, this.hitFlash / 0.09);
      if (this.useModel) {
        for (const m of this.glowMats) m.emissiveIntensity = k * 0.9;
      } else {
        this.matBody.emissiveIntensity = k * 1.5;
        this.matAccent.emissiveIntensity = k * 1.5;
      }
    }
    this.flinch = U.damp(this.flinch, 0, 9, dt);
    if (this.flashT > 0) {
      this.flashT -= dt;
      if (this.flashT <= 0 && this.flash) this.flash.visible = false;
    }
    this.recoil = U.damp(this.recoil, 0, 16, dt);

    if (this.dead) {
      this._updateDeath(dt);
      return;
    }
    if (this.spawnT > 0) {
      this.spawnT -= dt;
      const k = U.clamp(1 - this.spawnT / 0.35, 0, 1);
      this.group.scale.setScalar(this.scale * (0.05 + 0.95 * U.smooth(k)));
      if (this.spawnT <= 0) this.group.scale.setScalar(this.scale);
      return;
    }

    const g = this.game;
    const p = g.player;
    const pos = this.group.position;
    if (p.dead) {
      this.wantAim = false;
      if (this.laser) this.laser.visible = false;
      this._animate(dt, 0);
      return;
    }

    const dx = p.pos.x - pos.x, dz = p.pos.z - pos.z;
    const dist = Math.hypot(dx, dz) || 0.001;

    const desiredYaw = Math.atan2(dx, dz);
    this.yaw += U.angleDiff(desiredYaw - this.yaw) * Math.min(1, dt * 9);
    this.group.rotation.y = this.yaw;

    this.strafeT -= dt;
    this.meleeT -= dt;
    if (this.strafeT <= 0) {
      this.strafeT = U.rand(0.65, 1.7);
      this.strafeDir *= -1;
    }

    const nx = dx / dist, nz = dz / dist;
    const tx = -nz * this.strafeDir, tz = nx * this.strafeDir;
    let mx = 0, mz = 0, moveSpeed = 0;
    const los = this.hasLOS(dist);
    g.world.getFlowDirection(pos.x, pos.z, p.pos.x, p.pos.z, this._flow);

    if (this.type === 'rusher') {
      const zig = Math.sin(g.time * 4.2 + this.seed) * 0.55;
      if (los && dist < 14) {
        mx = nx + tx * zig;
        mz = nz + tz * zig;
      } else {
        mx = this._flow.x + tx * zig * 0.35;
        mz = this._flow.y + tz * zig * 0.35;
      }
      moveSpeed = this.speed;
      this.wantAim = los && dist < 17;
      if (dist < 1.75 && los) {
        mx = 0; mz = 0; moveSpeed = 0;
        if (this.meleeT <= 0) {
          this.meleeT = 1.15;
          this.meleeAnim = 0.32;
          g.damagePlayer(this.attackDamage, pos);
        }
      }
    } else {
      this._updateFireState(dt, los, dist);
      if (this.type === 'heavy') {
        if (!los || dist > this.cfg.prefMax) {
          mx = this._flow.x + tx * 0.3; mz = this._flow.y + tz * 0.3; moveSpeed = this.speed;
        } else if (dist < this.cfg.prefMin) {
          mx = -nx + tx * 0.4; mz = -nz + tz * 0.4; moveSpeed = this.speed * 0.85;
        } else {
          mx = tx * 0.6; mz = tz * 0.6; moveSpeed = this.speed * 0.5;
        }
      } else {
        if (!los || dist > this.cfg.prefMax) {
          mx = this._flow.x + tx * 0.32; mz = this._flow.y + tz * 0.32; moveSpeed = this.speed;
        } else if (dist < this.cfg.prefMin) {
          mx = -nx + tx * 0.4; mz = -nz + tz * 0.4; moveSpeed = this.speed * 0.9;
        } else {
          mx = tx; mz = tz; moveSpeed = this.speed * 0.55;
        }
      }
      if (this.fireState === 'aim' || this.fireState === 'burst') {
        mx *= 0.7; mz *= 0.7; moveSpeed *= 0.62;
      } else if (this.fireState === 'reload') {
        mx *= 0.9; mz *= 0.9; moveSpeed *= 0.78;
      }
    }

    // 移动 + 碰撞
    const ml = Math.hypot(mx, mz);
    let moving = 0;
    if (ml > 1e-4 && moveSpeed > 0) {
      mx /= ml; mz /= ml;
      const step = moveSpeed * dt;
      const bx = pos.x, bz = pos.z;
      pos.x += mx * step;
      pos.z += mz * step;
      g.world.resolveCircle(pos, this.radius);
      pos.x = U.clamp(pos.x, -23.9, 23.9);
      pos.z = U.clamp(pos.z, -23.6, 23.9);
      const moved = Math.hypot(pos.x - bx, pos.z - bz);
      moving = U.clamp(moved / Math.max(step, 1e-5), 0, 1);
      if (moving > 0.2) {
        this.stepAcc += moved;
        if (this.stepAcc > 1.5) {
          this.stepAcc = 0;
          const vol = U.clamp(1 - dist / 26, 0.08, 0.75) * (this.type === 'heavy' ? 0.8 : 0.45) * (moving > 0.6 ? 1 : 0.6);
          g.audio.enemyStep(vol, g.panFor(pos.x, pos.z));
        }
      }
      if (moved < step * 0.4) {
        this.stuckT += dt;
        if (this.stuckT > 0.45) {
          this.strafeDir *= -1;
          this.strafeT = U.rand(0.8, 1.6);
          this.stuckT = 0;
        }
      } else {
        this.stuckT = 0;
      }
    }

    // 敌人之间相互推开
    for (let i = 0; i < g.enemies.length; i++) {
      const o = g.enemies[i];
      if (o === this || o.dead || o.spawnT > 0) continue;
      const ox = o.group.position.x, oz = o.group.position.z;
      const ddx = pos.x - ox, ddz = pos.z - oz;
      const rr = this.radius + o.radius;
      const d2 = ddx * ddx + ddz * ddz;
      if (d2 > 1e-6 && d2 < rr * rr) {
        const d = Math.sqrt(d2);
        const push = (rr - d) * 0.5;
        pos.x += (ddx / d) * push;
        pos.z += (ddz / d) * push;
      }
    }

    if (this.type === 'sniper') this._updateLaser(this.fireState === 'aim');
    this._animate(dt, moving);
    if (this.meleeAnim > 0) this.meleeAnim -= dt;
  }

  _animate(dt, moving) {
    if (this.useModel) {
      this._animateModel(dt, moving);
      return;
    }
    this.walkPhase += dt * (4.4 + moving * this.speed * 2.0);
    const sw = Math.sin(this.walkPhase) * 0.55 * moving;
    this.legL.rotation.x = sw;
    this.legR.rotation.x = -sw;

    const aimTarget = this.dead ? 0.3 : (this.wantAim ? 1 : 0.25);
    this.aimPose = U.damp(this.aimPose, aimTarget, 8, dt);
    const ap = this.aimPose;

    if (this.type === 'rusher') {
      this.armL.rotation.x = -0.25 + sw * 0.8;
      this.armR.rotation.x = -1.25 - sw * 0.4 - (this.meleeAnim > 0 ? 0.9 * Math.sin(this.meleeAnim / 0.32 * Math.PI) : 0);
    } else {
      this.armR.rotation.x = U.lerp(-0.35, -1.18, ap) + this.recoil * 0.12;
      this.armL.rotation.x = U.lerp(-0.25, -1.05, ap) + this.recoil * 0.05;
      if (this.gunGroup) {
        this.gunGroup.rotation.x = (1 - ap) * 0.5;
        this.gunGroup.position.y = 1.27 - (1 - ap) * 0.09 - this.recoil * 0.005;
        this.gunGroup.position.z = 0.30 - this.recoil * 0.045;
      }
    }

    // 受击后仰、侧倾
    this.upper.rotation.x = -this.flinch * 0.22;
    this.upper.rotation.z = (this.type === 'rusher' ? 0.05 : 0.025) * (moving ? this.strafeDir : 0);
    this.head.rotation.x = -this.flinch * 0.18 + Math.sin(this.walkPhase * 0.5 + this.seed) * 0.03;

    this.group.position.y = Math.abs(Math.sin(this.walkPhase)) * 0.025 * moving;
  }

  _updateDeath(dt) {
    this.deathT += dt;
    if (this.useModel) {
      if (this.modelKind === 'soldier') {
        const k = U.clamp(this.deathT / 0.38, 0, 1);
        this.group.rotation.x = this.fallTarget * U.smooth(k);
        this.group.position.y = Math.max(0, 0.03 * (1 - k));
      }
      if (this.deathT > 2.8) {
        this.group.position.y -= dt * 0.45;
      }
      if (this.deathT > 4.2) this.removeMe = true;
      return;
    }
    const k = U.clamp(this.deathT / 0.38, 0, 1);
    this.group.rotation.x = this.fallTarget * U.smooth(k);
    this.group.position.y = Math.max(0, 0.03 * (1 - k));
    if (this.deathT > 2.8) {
      this.group.position.y -= dt * 0.45;
    }
    if (this.deathT > 4.2) this.removeMe = true;
  }

  dispose() {
    this.game.scene.remove(this.group);
    if (this.laser) {
      this.game.scene.remove(this.laser);
      this.laser.geometry.dispose();
      this.laser.material.dispose();
    }
    if (this.matBody) this.matBody.dispose();
    if (this.matAccent) this.matAccent.dispose();
    if (this.glowMats) {
      for (const m of this.glowMats) m.dispose();
    }
    if (this.flash && this.flash.material) this.flash.material.dispose();
  }
}
