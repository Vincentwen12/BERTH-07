'use strict';
/* ============================================================
 *  world.js — 竞技场、天空、光影、环境反射、碰撞与射线
 * ============================================================ */
class World {
  constructor(scene, renderer, quality) {
    this.scene = scene;
    this.renderer = renderer;
    this.obstacles = [];
    this.barrels = [];
    this.spawnPoints = [];
    this.lamps = [];
    this.time = 0;
    this.half = 25;

    this.sunDir = new THREE.Vector3(-0.42, 0.40, -0.66).normalize();
    this.envRT = null;
    this._lightningT = U.rand(6, 13);
    this._lightningFlash = 0;
    this._lightningBolt = null;
    this._ldir = new THREE.Vector3();
    this._baseBg = new THREE.Color(0x05080c);
    this._baseFog = new THREE.Color(0x2c3844);
    this._flashColor = new THREE.Color(0xbcd6ff);

    scene.fog = new THREE.FogExp2(0x2c3844, 0.014);
    scene.background = new THREE.Color(0x05080c);

    this.buildSky();
    this.buildEnvironment();
    this.buildLights(quality || 'medium');
    this.buildArena();
    this.buildProps();
    this.buildDecor();
    this.buildWeather();
    this.initNav();
    this.setQuality(quality || 'medium');
  }

  std(opts) {
    const o = Object.assign({ envMapIntensity: 0.45 }, opts);
    if (o.map && o.map.userData) {
      if (o.map.userData.bumpMap && o.bumpMap === undefined) {
        o.bumpMap = o.map.userData.bumpMap;
        o.bumpScale = o.map.userData.bumpScale || 0.03;
      }
      if (o.map.userData.normalMap && o.normalMap === undefined) {
        o.normalMap = o.map.userData.normalMap;
        const ns = o.normalScale === undefined ? (o.map.userData.normalScale || 1) : o.normalScale;
        o.normalScale = new THREE.Vector2(ns, ns);
      }
    }
    if (o.normalScale !== undefined && typeof o.normalScale === 'number') {
      o.normalScale = new THREE.Vector2(o.normalScale, o.normalScale);
    }
    return new THREE.MeshStandardMaterial(o);
  }

  containerFaceMat(base, rx, ry, normalScale) {
    const map = base.clone();
    map.needsUpdate = true;
    map.repeat.set(rx, ry);
    const nm0 = base.userData && base.userData.normalMap;
    const normalMap = nm0 ? nm0.clone() : null;
    if (normalMap) {
      normalMap.needsUpdate = true;
      normalMap.repeat.set(rx, ry);
    }
    return this.std({
      map, normalMap, normalScale: normalScale,
      roughness: 0.66, metalness: 0.28, envMapIntensity: 0.42
    });
  }

  containerMaterials(color, label, w, d) {
    this._containerMatCache = this._containerMatCache || {};
    const key = color + '|' + label + '|' + w + '|' + d;
    if (this._containerMatCache[key]) return this._containerMatCache[key];
    const sideBase = Tex.containerSide(color, label);
    const doorBase = Tex.containerDoor(color, label);
    const topBase = Tex.containerTop(color, label);
    const side = this.containerFaceMat(sideBase, Math.max(1, Math.max(w, d) / 2.4), 1, 2.0);
    const door = this.containerFaceMat(doorBase, 1, 1, 1.5);
    const top = this.containerFaceMat(topBase, Math.max(1, w / 2.4), Math.max(1, d / 2.4), 1.3);
    const mats = w >= d
      ? [door, door, top, top, side, side]
      : [side, side, top, top, door, door];
    this._containerMatCache[key] = mats;
    return mats;
  }

  buildContainerDetails(containers) {
    const frames = [], castings = [], rods = [];
    const t = 0.14;
    for (const c of containers) {
      const x = c.x, z = c.z, w = c.w, d = c.d, h = c.h, y0 = c.y0;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          frames.push({ p: [x + sx * (w / 2 - t / 2), y0 + h / 2, z + sz * (d / 2 - t / 2)], s: [t, h, t] });
          for (const sy of [0, 1]) {
            castings.push({ p: [x + sx * (w / 2 - 0.07), y0 + (sy ? h - 0.11 : 0.11), z + sz * (d / 2 - 0.07)], s: [0.22, 0.2, 0.22] });
          }
        }
      }
      for (const sy of [0, 1]) {
        const yy = y0 + (sy ? h - t / 2 : t / 2);
        for (const sz of [-1, 1]) frames.push({ p: [x, yy, z + sz * (d / 2 - t / 2)], s: [w - t * 2, t, t] });
        for (const sx of [-1, 1]) frames.push({ p: [x + sx * (w / 2 - t / 2), yy, z], s: [t, t, d - t * 2] });
      }
      const rodH = h - 0.34;
      if (w >= d) {
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          rods.push({ p: [x + sx * (w / 2 + 0.02), y0 + h / 2, z + sz * d * 0.22], s: [0.024, rodH, 0.024] });
        }
      } else {
        for (const sz of [-1, 1]) for (const sx of [-1, 1]) {
          rods.push({ p: [x + sx * w * 0.22, y0 + h / 2, z + sz * (d / 2 + 0.02)], s: [0.024, rodH, 0.024] });
        }
      }
    }
    const frameMat = this.std({ color: 0x2b3337, roughness: 0.55, metalness: 0.6, envMapIntensity: 0.45 });
    const castMat = this.std({ color: 0x151b1e, roughness: 0.7, metalness: 0.45, envMapIntensity: 0.35 });
    const rodMat = this.std({ color: 0xa0a094, roughness: 0.36, metalness: 0.88, envMapIntensity: 0.6 });
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const rodGeo = new THREE.CylinderGeometry(1, 1, 1, 8);
    const addInst = (geo, mat, list) => {
      const inst = new THREE.InstancedMesh(geo, mat, list.length);
      const dummy = new THREE.Object3D();
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        dummy.position.set(it.p[0], it.p[1], it.p[2]);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(it.s[0], it.s[1], it.s[2]);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.castShadow = true;
      inst.receiveShadow = true;
      this.scene.add(inst);
    };
    addInst(boxGeo, frameMat, frames);
    addInst(boxGeo, castMat, castings);
    addInst(rodGeo, rodMat, rods);
  }

  /* ---------------- 天空 / 太阳 / 环境反射 ---------------- */
  makeSkyMesh(radius) {
    const geo = new THREE.SphereGeometry(radius, 32, 20);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const cTop = new THREE.Color(0x0a1220);
    const cHor = new THREE.Color(0x445160);
    const cGround = new THREE.Color(0x0b0d10);
    const tmp = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / radius;
      if (y >= 0) tmp.copy(cHor).lerp(cTop, Math.pow(y, 0.55));
      else tmp.copy(cHor).lerp(cGround, U.clamp(-y * 4, 0, 1));
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;
    return mesh;
  }

  buildSky() {
    const sky = this.makeSkyMesh(300);
    this.scene.add(sky);
    // 太阳光晕
    const sun = new THREE.Sprite(new THREE.SpriteMaterial({
      map: Tex.glow(), color: 0xbacbe0, blending: THREE.AdditiveBlending,
      depthWrite: false, depthTest: true, fog: false, toneMapped: false, transparent: true, opacity: 0.42
    }));
    sun.position.copy(this.sunDir).multiplyScalar(250);
    sun.scale.set(105, 105, 1);
    this.scene.add(sun);
  }

  buildEnvironment() {
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x0c121a);
    const sky = this.makeSkyMesh(80);
    envScene.add(sky);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(400, 400),
      new THREE.MeshBasicMaterial({ color: 0x0a0c0e })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -2;
    envScene.add(ground);
    const sunBall = new THREE.Mesh(
      new THREE.SphereGeometry(5, 16, 8),
      new THREE.MeshBasicMaterial({ color: 0xb8c8de })
    );
    sunBall.position.copy(this.sunDir).multiplyScalar(60);
    envScene.add(sunBall);

    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const rt = pmrem.fromScene(envScene, 0.02, 0.1, 300);
      this.scene.environment = rt.texture;
      this.envRT = rt;
      pmrem.dispose();
    } catch (e) {
      console.warn('环境反射生成失败，已跳过：', e);
    }
    envScene.traverse(o => {
      if (o.isMesh) {
        o.geometry.dispose();
        if (Array.isArray(o.material)) o.material.forEach(m => m.dispose());
        else o.material.dispose();
      }
    });
  }

  buildLights(quality) {
    const hemi = new THREE.HemisphereLight(0x8aa3be, 0x1e2327, 1.45);
    this.scene.add(hemi);
    this.hemi = hemi;

    const sun = new THREE.DirectionalLight(0xb4c8e2, 3.6);
    sun.position.copy(this.sunDir).multiplyScalar(70);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -34;
    sun.shadow.camera.right = 34;
    sun.shadow.camera.top = 34;
    sun.shadow.camera.bottom = -34;
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 170;
    sun.shadow.bias = -0.0007;
    sun.shadow.normalBias = 0.035;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sun = sun;

    // 冷色逆光补光：让背光侧的箱体波纹和框架有层次
    const fill = new THREE.DirectionalLight(0x7f95ad, 0.85);
    fill.position.set(35, 30, 45);
    fill.target.position.set(0, 0, 0);
    fill.castShadow = false;
    this.scene.add(fill);
    this.scene.add(fill.target);
    this.fill = fill;
    this.hemiBase = 1.45;
    this.sunBase = 3.6;
    this.fillBase = 0.85;
  }

  /* ---------------- 基础几何体 ---------------- */
  addBox(x, z, w, d, h, yBase, material, opts) {
    opts = opts || {};
    const geo = new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, yBase + h / 2, z);
    mesh.castShadow = opts.castShadow !== false;
    mesh.receiveShadow = opts.receiveShadow !== false;
    this.scene.add(mesh);
    const box = {
      min: { x: x - w / 2, y: yBase, z: z - d / 2 },
      max: { x: x + w / 2, y: yBase + h, z: z + d / 2 },
      mesh, w, d, h, yBase,
      name: opts.name || '', explosive: false, hp: 0, dead: false, isBarrel: false
    };
    if (opts.obstacle !== false) this.obstacles.push(box);
    return box;
  }

  /* ---------------- 场地 ---------------- */
  buildArena() {
    // 场地外围的大地面（防止墙外露空）
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(600, 600),
      new THREE.MeshStandardMaterial({ color: 0x0a0c0f, roughness: 1, metalness: 0 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.04;
    ground.receiveShadow = false;
    this.scene.add(ground);

    const floorMat = this.std({ map: Tex.floor(), roughness: 0.86, metalness: 0.03, envMapIntensity: 0.32 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(50, 50), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.castShadow = false;
    this.scene.add(floor);
    this.floorMat = floorMat;
    this.floor = floor;

    // 四面围墙
    const wallMat = this.std({ map: Tex.wall(), roughness: 0.8, metalness: 0.35, envMapIntensity: 0.45 });
    const rimMat = this.std({ color: 0x1b2228, roughness: 0.55, metalness: 0.72, envMapIntensity: 0.7 });
    this.addBox(0, -25.5, 52, 1, 6.5, 0, wallMat, { name: 'wall' });
    this.addBox(0, 25.5, 52, 1, 6.5, 0, wallMat, { name: 'wall' });
    this.addBox(-25.5, 0, 1, 52, 6.5, 0, wallMat, { name: 'wall' });
    this.addBox(25.5, 0, 1, 52, 6.5, 0, wallMat, { name: 'wall' });
    // 墙顶压条
    this.addBox(0, -25.5, 52.5, 1.2, 0.22, 6.5, rimMat, { obstacle: false, name: 'rim' });
    this.addBox(0, 25.5, 52.5, 1.2, 0.22, 6.5, rimMat, { obstacle: false, name: 'rim' });
    this.addBox(-25.5, 0, 1.2, 52.5, 0.22, 6.5, rimMat, { obstacle: false, name: 'rim' });
    this.addBox(25.5, 0, 1.2, 52.5, 0.22, 6.5, rimMat, { obstacle: false, name: 'rim' });

    // 四角混凝土立柱
    const conMat = this.std({ map: Tex.concrete(), roughness: 0.86, metalness: 0.03, envMapIntensity: 0.35 });
    this.mats = this.mats || {};
    this.mats.concrete = conMat;
    for (const x of [-21.6, 21.6]) {
      for (const z of [-21.6, 21.6]) {
        this.addBox(x, z, 0.9, 0.9, 6.2, 0, conMat, { name: 'pillar' });
      }
    }

    // 出生点标记
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.35, 1.5, 48),
      new THREE.MeshBasicMaterial({ color: 0x8f918c, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, 0.015, 8);
    this.scene.add(ring);

    this.spawnPoints = [
      [-23, -19], [0, -23], [23, -19],
      [-23, -9], [-23, 0], [-23, 10], [-23, 19],
      [23, -9], [23, 0], [23, 10], [23, 19],
      [0, 23], [-10, 23], [10, 23]
    ];
  }

  /* ---------------- 掩体与道具 ---------------- */
  buildProps() {
    const m = this.mats;
    // 集装箱
    const containers = [
      { x: -10, z: -9, w: 12, d: 2.4, color: '#396c66', label: 'KX-4027' },
      { x: 8, z: -12, w: 2.4, d: 10, color: '#77503a', label: 'IRON-118' },
      { x: -15, z: 8, w: 2.4, d: 9, color: '#375573', label: 'CARGO-09' },
      { x: 14, z: 7, w: 9, d: 2.4, color: '#866743', label: 'HEAVY-22' },
      { x: 0, z: -19, w: 10, d: 2.4, color: '#496547', label: 'HX-771' },
      { x: 0, z: -19, w: 10, d: 2.4, color: '#375573', label: 'CARGO-09', y0: 2.6 },
      { x: 17, z: -19, w: 7, d: 2.4, color: '#396c66', label: 'KX-4027' }
    ];
    for (const c of containers) {
      c.h = 2.6;
      c.y0 = c.y0 || 0;
      const mats = this.containerMaterials(c.color, c.label, c.w, c.d);
      this.addBox(c.x, c.z, c.w, c.d, c.h, c.y0, mats, { name: 'container' });
    }
    this.containers = containers;
    this.buildContainerDetails(containers);

    // 木箱 / 弹药箱
    m.crateOlive = this.std({ map: Tex.crate('olive'), roughness: 0.7, metalness: 0.25, envMapIntensity: 0.5 });
    m.crateWood = this.std({ map: Tex.crate('wood'), roughness: 0.84, metalness: 0.04, envMapIntensity: 0.35 });
    this.addCrate(4.2, 3.6, 'olive');
    this.addCrate(5.45, 3.6, 'olive');
    this.addCrate(4.2, 3.6, 'wood', 1.2, 1.2);
    this.addCrate(-5.6, 0.8, 'olive');
    this.addCrate(-6.85, 0.8, 'olive');
    this.addCrate(-5.6, 0.8, 'wood', 1.2, 1.2);
    this.addCrate(7.8, -3.0, 'olive');
    this.addCrate(9.05, -3.0, 'olive');
    this.addCrate(7.8, -3.0, 'olive', 1.2, 1.2);
    this.addCrate(-7.5, -15.5, 'wood');
    this.addCrate(-8.75, -15.5, 'wood');
    this.addCrate(-2.5, 14.5, 'olive');
    this.addCrate(2.8, 15.5, 'wood');
    this.addCrate(11.5, 16.0, 'olive');
    this.addCrate(12.75, 16.0, 'olive');
    this.addCrate(12.75, 16.0, 'wood', 1.2, 1.2);

    // 低矮混凝土掩体
    this.addBarrier(0, 2.0, true);
    this.addBarrier(-6.5, -4.0, false);
    this.addBarrier(5.5, -7.5, true);
    this.addBarrier(-14.5, -1.5, false);
    this.addBarrier(11.5, -13.5, true);
    this.addBarrier(-3.0, 12.0, true);
    this.addBarrier(16.5, 18.0, true);
    this.addBarrier(-16.0, 20.0, false);

    // 油桶
    this.addBarrel(2.6, -6.0, true);
    this.addBarrel(-8.5, -12.2, true);
    this.addBarrel(13.0, 4.0, true);
    this.addBarrel(-12.3, 9.8, true);
    this.addBarrel(6.4, 1.2, false);
    this.addBarrel(-10.8, 5.2, false);
    this.addBarrel(16.8, -7.2, false);
    this.addBarrel(-4.6, -21.0, false);
    this.addBarrel(8.8, 20.5, false);
    this.addBarrel(-19.8, -5.0, false);

    // 灯柱
    this.addLamp(-20.5, 17.0, 1);
    this.addLamp(20.5, -15.0, -1);

    this.buildClutter();
  }

  addCrate(x, z, kind, size, baseY) {
    size = size || 1.2;
    baseY = baseY || 0;
    const mat = kind === 'wood' ? this.mats.crateWood : this.mats.crateOlive;
    return this.addBox(x, z, size, size, size, baseY, mat, { name: 'crate' });
  }

  addBarrier(x, z, alongX) {
    const mat = this.mats.concrete;
    const L = 3.2;
    const w = alongX ? L : 0.55;
    const d = alongX ? 0.55 : L;
    // 下宽上窄
    this.addBox(x, z, alongX ? L : 0.55, alongX ? 0.55 : L, 0.5, 0, mat, { name: 'barrier', obstacle: false });
    this.addBox(x, z, alongX ? L * 0.97 : 0.36, alongX ? 0.36 : L * 0.97, 0.6, 0.5, mat, { name: 'barrier', obstacle: false });
    const box = { min: { x: x - w / 2, y: 0, z: z - d / 2 }, max: { x: x + w / 2, y: 1.1, z: z + d / 2 }, mesh: null, name: 'barrier', explosive: false, hp: 0, dead: false, isBarrel: false };
    this.obstacles.push(box);
  }

  addBarrel(x, z, danger) {
    const color = danger ? '#8f2a21' : (Math.random() < 0.5 ? '#33485b' : '#6f5a2e');
    const sideMat = this.std({ map: Tex.barrel(color, danger), roughness: 0.5, metalness: 0.55, envMapIntensity: 0.75 });
    const topMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color).multiplyScalar(0.55), roughness: 0.62, metalness: 0.5
    });
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 1.0, 18), [sideMat, topMat, topMat]);
    mesh.position.set(x, 0.5, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    const box = {
      min: { x: x - 0.36, y: 0, z: z - 0.36 },
      max: { x: x + 0.36, y: 1.0, z: z + 0.36 },
      mesh, w: 0.72, d: 0.72, h: 1.0, yBase: 0,
      name: 'barrel', explosive: !!danger, hp: danger ? 26 : 0, dead: false, isBarrel: true
    };
    this.obstacles.push(box);
    this.barrels.push(box);
    return box;
  }

  addLamp(x, z, dir) {
    const poleMat = this.std({ color: 0x24282c, roughness: 0.5, metalness: 0.8, envMapIntensity: 0.7 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.1, 5.2, 10), poleMat);
    pole.position.set(x, 2.6, z);
    pole.castShadow = true;
    this.scene.add(pole);
    // 灯臂
    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.09, 0.09), poleMat);
    arm.position.set(x + dir * 0.85, 5.12, z);
    arm.castShadow = true;
    this.scene.add(arm);
    const bulbX = x + dir * 1.65;
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0x1a140e, emissive: 0xffa050, emissiveIntensity: 4.0, roughness: 0.4, metalness: 0.2
    });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), bulbMat);
    bulb.position.set(bulbX, 5.0, z);
    this.scene.add(bulb);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: Tex.glow(), color: 0xffa050, blending: THREE.AdditiveBlending, depthWrite: false,
      transparent: true, opacity: 0.5, toneMapped: false
    }));
    glow.position.copy(bulb.position);
    glow.scale.set(2.2, 2.2, 1);
    this.scene.add(glow);
    const light = new THREE.PointLight(0xffa050, 125, 34, 2);
    light.position.set(bulbX, 4.9, z);
    light.castShadow = false;
    this.scene.add(light);
    const box = {
      min: { x: x - 0.16, y: 0, z: z - 0.16 },
      max: { x: x + 0.16, y: 5.2, z: z + 0.16 },
      mesh: pole, name: 'lamp', explosive: false, hp: 0, dead: false, isBarrel: false
    };
    this.obstacles.push(box);
    this.lamps.push({ light, glow, bulb, base: 125, phase: Math.random() * 6.28 });
  }

  /* ---------------- 装饰 ---------------- */
  buildDecor() {
    // 墙上的标语牌
    const sign1 = new THREE.Mesh(
      new THREE.PlaneGeometry(2.7, 2.7),
      new THREE.MeshBasicMaterial({ map: Tex.sign('B-07', '第七泊位'), fog: true, toneMapped: true, color: 0x7f878d })
    );
    sign1.position.set(-8.5, 4.35, -24.94);
    this.scene.add(sign1);
    const sign2 = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4, 2.4),
      new THREE.MeshBasicMaterial({ map: Tex.sign('限制区域', 'KEEP CLEAR'), fog: true, toneMapped: true, color: 0x7f878d })
    );
    sign2.position.set(24.94, 4.35, -3.5);
    sign2.rotation.y = -Math.PI / 2;
    this.scene.add(sign2);

    // 远处工业区剪影
    const silMat = new THREE.MeshStandardMaterial({ color: 0x0f1620, roughness: 1, metalness: 0, envMapIntensity: 0.1 });
    const skyline = [
      [-48, -48, 18, 12, 26], [-22, -58, 22, 14, 18], [4, -56, 16, 12, 30],
      [30, -52, 24, 16, 16], [52, -36, 18, 12, 24], [58, -8, 16, 20, 14],
      [52, 24, 22, 14, 20], [-55, -12, 16, 16, 14], [-50, 18, 20, 14, 22]
    ];
    for (const [x, z, w, d, h] of skyline) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), silMat);
      b.position.set(x, h / 2 - 0.1, z);
      b.castShadow = false;
      b.receiveShadow = false;
      this.scene.add(b);
    }

    // 港口龙门吊剪影
    this.addCrane(-34, -52, 0.28, 1.0);
    this.addCrane(30, -49, -0.35, 0.92);

    // 湿地面上的积水
    const puddleMat = new THREE.MeshStandardMaterial({
      color: 0x070c10, roughness: 0.22, metalness: 0.18, transparent: true,
      opacity: 0.28, depthWrite: false, envMapIntensity: 0.8
    });
    const puddleGeo = new THREE.CircleGeometry(1, 24);
    puddleGeo.rotateX(-Math.PI / 2);
    const puddles = [
      [-3.5, 6.2, 1.8, 1.0, 0.4], [8.5, 2.6, 2.2, 1.2, 1.2],
      [-11.5, -3.2, 1.6, 0.9, 2.4], [3.8, -11.0, 2.4, 1.3, 0.2],
      [15.5, 11.5, 1.7, 1.0, 1.0], [-14.0, 14.5, 2.0, 1.2, 2.0],
      [19.5, -9.5, 1.4, 0.8, 0.5], [-20.0, 4.0, 1.5, 0.9, 1.8]
    ];
    for (const [x, z, sx, sz, rot] of puddles) {
      const m = new THREE.Mesh(puddleGeo, puddleMat);
      m.position.set(x, 0.013, z);
      m.scale.set(sx, 1, sz);
      m.rotation.y = rot;
      m.renderOrder = 1;
      this.scene.add(m);
    }
  }

  addCrane(x, z, rotY, s) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x0a1118, roughness: 0.9, metalness: 0.2, envMapIntensity: 0.1 });
    const g = new THREE.Group();
    const box = (w, h, d, px, py, pz) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(px, py, pz);
      g.add(m);
      return m;
    };
    const rod = (ax, ay, az, bx, by, bz, th) => {
      const a = new THREE.Vector3(ax, ay, az), b = new THREE.Vector3(bx, by, bz);
      const len = a.distanceTo(b);
      const m = new THREE.Mesh(new THREE.BoxGeometry(th, th, len), mat);
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), b.clone().sub(a).normalize());
      g.add(m);
    };
    // 门架
    box(1.2, 30, 1.2, -4.5, 15, 0);
    box(1.2, 30, 1.2, 4.5, 15, 0);
    box(10.2, 0.7, 0.7, 0, 10, 0);
    box(10.2, 0.7, 0.7, 0, 20, 0);
    box(10.2, 0.7, 0.7, 0, 29, 0);
    rod(-4.5, 11, 0, 4.5, 19, 0, 0.42);
    rod(4.5, 11, 0, -4.5, 19, 0, 0.42);
    // 顶部
    box(9.4, 2.4, 1.2, 0, 31.0, 0);
    box(26, 1.0, 1.4, 8, 31.6, 0);
    box(7, 0.8, 1.2, -8, 31.2, 0);
    rod(0, 32.2, 0, 14, 31.8, 0, 0.32);
    rod(0, 32.2, 0, 19, 31.8, 0, 0.24);
    // 小车与吊着的集装箱
    box(2.4, 1.2, 2.4, 4, 30.6, 0);
    box(2.6, 0.14, 2.6, 4, 22.4, 0);
    box(3.0, 1.5, 1.5, 4, 21.4, 0);
    rod(3.0, 30.0, 0.9, 3.0, 22.4, 0.9, 0.07);
    rod(5.0, 30.0, 0.9, 5.0, 22.4, 0.9, 0.07);
    rod(3.0, 30.0, -0.9, 3.0, 22.4, -0.9, 0.07);
    rod(5.0, 30.0, -0.9, 5.0, 22.4, -0.9, 0.07);
    // 航空障碍灯
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.26, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xe03423, toneMapped: false, fog: false })
    );
    beacon.position.set(0, 32.8, 0);
    g.add(beacon);
    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    g.scale.setScalar(s);
    g.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
    this.scene.add(g);
  }

  buildClutter() {
    // 托盘（矮，可直接跨过，子弹仍会打在木板上）
    const palletMat = this.std({ color: 0x4a3a28, roughness: 0.95, metalness: 0.02, envMapIntensity: 0.2 });
    const addPallet = (x, z, stack) => {
      this.addBox(x, z, 1.2, 1.0, 0.14, 0, palletMat, { name: 'pallet' });
      if (stack) this.addBox(x, z, 1.2, 1.0, 0.14, 0.14, palletMat, { name: 'pallet' });
    };
    addPallet(6.2, 5.6, true);
    addPallet(-3.0, -8.0, false);
    addPallet(13.4, -16.5, false);
    addPallet(-19.2, 9.0, true);

    // 路锥
    const coneMat = this.std({ color: 0xb9572a, roughness: 0.7, metalness: 0.05, envMapIntensity: 0.3 });
    const coneGeo = new THREE.ConeGeometry(0.2, 0.48, 10);
    const cones = [[1.6, 5.7], [-1.4, -2.6], [10.4, 1.0], [-11.5, -4.8], [18.0, 12.5]];
    for (const [x, z] of cones) {
      const c = new THREE.Mesh(coneGeo, coneMat);
      c.position.set(x, 0.24, z);
      c.castShadow = true;
      this.scene.add(c);
    }

    // 水泥管掩体
    this.addPipe(13.5, -2.2, true);
    this.addPipe(-17.6, -13.2, false);
  }

  addPipe(x, z, alongX) {
    const mat = this.std({ map: Tex.concrete(), roughness: 0.85, metalness: 0.03, envMapIntensity: 0.35 });
    const R = 0.6, L = 2.8;
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(R, R, L, 16, 1, false), mat);
    mesh.position.set(x, R, z);
    if (alongX) mesh.rotation.z = Math.PI / 2;
    else mesh.rotation.x = Math.PI / 2;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    const box = {
      min: { x: x - (alongX ? L / 2 : R), y: 0, z: z - (alongX ? R : L / 2) },
      max: { x: x + (alongX ? L / 2 : R), y: R * 2, z: z + (alongX ? R : L / 2) },
      mesh, name: 'pipe', explosive: false, hp: 0, dead: false, isBarrel: false
    };
    this.obstacles.push(box);
  }

  /* ---------------- 雨 ---------------- */
  buildWeather() {
    const max = 260;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 6), 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0x9fb0c2, transparent: true, opacity: 0.26, depthWrite: false, toneMapped: false
    });
    this.rain = new THREE.LineSegments(geo, mat);
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 4;
    this.scene.add(this.rain);
    this.rainDrops = [];
    for (let i = 0; i < max; i++) {
      this.rainDrops.push({
        x: (Math.random() - 0.5) * 36, y: Math.random() * 13, z: (Math.random() - 0.5) * 36,
        speed: 11 + Math.random() * 6, len: 0.24 + Math.random() * 0.34
      });
    }
    this.rainMax = max;
    this.buildLightning();
  }

  buildLightning() {
    const maxSegs = 72;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxSegs * 6), 3));
    geo.setDrawRange(0, 0);
    const mat = new THREE.LineBasicMaterial({
      color: 0xdcecff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
      depthWrite: false, toneMapped: false, fog: false
    });
    const bolt = new THREE.LineSegments(geo, mat);
    bolt.frustumCulled = false;
    bolt.visible = false;
    bolt.renderOrder = 5;
    this.scene.add(bolt);
    this._lightningBolt = bolt;
    this._boltPos = geo.attributes.position;
  }

  triggerLightning(camera) {
    this._lightningFlash = 0.5;
    this._lightningT = U.rand(7, 16);
    const bolt = this._lightningBolt;
    if (!bolt) return;
    const arr = this._boltPos.array;
    let segs = 0;
    const addSeg = (ax, ay, az, bx, by, bz) => {
      if (segs >= 70) return;
      const i = segs * 6;
      arr[i] = ax; arr[i + 1] = ay; arr[i + 2] = az;
      arr[i + 3] = bx; arr[i + 4] = by; arr[i + 5] = bz;
      segs++;
    };
    camera.getWorldDirection(this._ldir);
    const ang = Math.atan2(this._ldir.x, this._ldir.z) + U.rand(-0.65, 0.65);
    const dist = U.rand(55, 90);
    const baseX = camera.position.x + Math.sin(ang) * dist;
    const baseZ = camera.position.z + Math.cos(ang) * dist;
    const startX = baseX + U.rand(-8, 8), startZ = baseZ + U.rand(-8, 8);
    const endX = baseX + U.rand(-10, 10), endZ = baseZ + U.rand(-10, 10);
    const steps = 14;
    let px = startX, py = 56, pz = startZ;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const nx = U.lerp(startX, endX, t) + (i < steps ? U.rand(-4, 4) * (1 - t * 0.7) : 0);
      const nz = U.lerp(startZ, endZ, t) + (i < steps ? U.rand(-4, 4) * (1 - t * 0.7) : 0);
      const ny = U.lerp(56, 2, t);
      addSeg(px, py, pz, nx, ny, nz);
      if ((i === 5 || i === 9) && segs < 60) {
        const side = Math.random() < 0.5 ? -1 : 1;
        let bx = nx, by = ny, bz = nz;
        for (let j = 0; j < 4; j++) {
          const ex = bx + side * U.rand(1.5, 4.5) + U.rand(-1, 1);
          const ey = by - U.rand(2.5, 5.5);
          const ez = bz + U.rand(-2.5, 2.5);
          addSeg(bx, by, bz, ex, ey, ez);
          bx = ex; by = ey; bz = ez;
        }
      }
      px = nx; py = ny; pz = nz;
    }
    this._boltPos.needsUpdate = true;
    bolt.geometry.setDrawRange(0, segs * 2);
    bolt.visible = true;
    window.dispatchEvent(new CustomEvent('berth-lightning'));
  }

  updateWeather(dt, camera) {
    if (!this.rain) return;
    const drops = this.rainDrops, arr = this.rain.geometry.attributes.position.array;
    const cx = camera.position.x, cz = camera.position.z;
    for (let i = 0; i < drops.length; i++) {
      const d = drops[i];
      d.y -= d.speed * dt;
      if (d.y < 0) {
        d.y = 10 + Math.random() * 5;
        d.x = cx + (Math.random() - 0.75) * 34;
        d.z = cz + (Math.random() - 0.75) * 34;
      }
      if (Math.abs(d.x - cx) > 21) d.x = cx + (Math.random() - 0.75) * 34;
      if (Math.abs(d.z - cz) > 21) d.z = cz + (Math.random() - 0.75) * 34;
      const k = i * 6;
      arr[k] = d.x; arr[k + 1] = d.y; arr[k + 2] = d.z;
      arr[k + 3] = d.x + 0.035; arr[k + 4] = d.y - d.len; arr[k + 5] = d.z + 0.02;
    }
    this.rain.geometry.attributes.position.needsUpdate = true;

    this._lightningT -= dt;
    if (this._lightningT <= 0) this.triggerLightning(camera);
    if (this._lightningFlash > 0) {
      this._lightningFlash = Math.max(0, this._lightningFlash - dt);
      if (this._lightningFlash > 0) {
        const k = Math.pow(this._lightningFlash / 0.5, 1.8);
        const flicker = k * (0.65 + 0.35 * Math.sin((0.5 - this._lightningFlash) * 85));
        this.hemi.intensity = this.hemiBase + flicker * 3.2;
        this.sun.intensity = this.sunBase + flicker * 4.8;
        this.fill.intensity = this.fillBase + flicker * 1.3;
        if (this._lightningBolt) this._lightningBolt.material.opacity = Math.min(1, flicker * 1.35);
        if (this.scene.background && this.scene.background.isColor) {
          this.scene.background.copy(this._baseBg).lerp(this._flashColor, flicker * 0.42);
        }
        if (this.scene.fog && this.scene.fog.color) {
          this.scene.fog.color.copy(this._baseFog).lerp(this._flashColor, flicker * 0.32);
        }
      } else {
        this.clearLightningFlash();
      }
    }
  }

  clearLightningFlash() {
    this.hemi.intensity = this.hemiBase;
    this.sun.intensity = this.sunBase;
    this.fill.intensity = this.fillBase;
    if (this._lightningBolt) {
      this._lightningBolt.visible = false;
      this._lightningBolt.material.opacity = 0;
    }
    if (this.scene.background && this.scene.background.isColor) this.scene.background.copy(this._baseBg);
    if (this.scene.fog && this.scene.fog.color) this.scene.fog.color.copy(this._baseFog);
  }

  /* ---------------- 碰撞 / 射线 ---------------- */
  resolveCircle(pos, radius) {
    U.resolveCircle(pos, radius, this.obstacles);
  }

  raycast(origin, dir, maxDist) {
    if (maxDist === undefined) maxDist = Infinity;
    let best = null;
    // 地面 y=0
    if (dir.y < -1e-6) {
      const t = -origin.y / dir.y;
      if (t > 0 && t < maxDist) {
        best = { t, normal: { x: 0, y: 1, z: 0 }, obstacle: null, surface: 'floor' };
      }
    }
    for (let i = 0; i < this.obstacles.length; i++) {
      const box = this.obstacles[i];
      const limit = best ? best.t : maxDist;
      const hit = U.rayAABB(origin, dir, box, limit);
      if (hit && hit.t > 0 && hit.t < limit) {
        best = { t: hit.t, normal: hit.normal, obstacle: box, surface: box.name || 'prop' };
      }
    }
    return best;
  }

  removeObstacle(box) {
    if (box.dead) return;
    box.dead = true;
    box.mesh.visible = false;
    const i = this.obstacles.indexOf(box);
    if (i >= 0) this.obstacles.splice(i, 1);
    this.navTimer = 0;
  }

  reset() {
    for (const b of this.barrels) {
      if (!b.dead) continue;
      b.dead = false;
      b.hp = b.explosive ? 26 : 0;
      b.mesh.visible = true;
      this.obstacles.push(b);
    }
    this.navTimer = 0;
  }

  /* ---------------- 寻路：1m 网格流场 ---------------- */
  initNav() {
    this.navCell = 1;
    this.navMin = -this.half;
    this.navN = Math.floor((this.half * 2) / this.navCell);
    this.navDist = new Int16Array(this.navN * this.navN);
    this.navBlocked = new Uint8Array(this.navN * this.navN);
    this.navQueue = new Int32Array(this.navN * this.navN);
    this.navTimer = 0;
    this.navRadius = 0.53;
  }

  updateNav(dt, px, pz) {
    this.navTimer -= dt;
    if (this.navTimer <= 0) {
      this.navTimer = 0.4;
      this.recomputeNav(px, pz);
    }
  }

  recomputeNav(px, pz) {
    const N = this.navN, min = this.navMin;
    const dist = this.navDist, blocked = this.navBlocked, obs = this.obstacles;
    const navR2 = this.navRadius * this.navRadius;
    for (let iz = 0; iz < N; iz++) {
      for (let ix = 0; ix < N; ix++) {
        const cx = min + ix + 0.5, cz = min + iz + 0.5;
        let b = 0;
        for (let k = 0; k < obs.length; k++) {
          const box = obs[k];
          if (box.max.y < 0.4) continue;
          const qx = U.clamp(cx, box.min.x, box.max.x);
          const qz = U.clamp(cz, box.min.z, box.max.z);
          const ddx = cx - qx, ddz = cz - qz;
          if (ddx * ddx + ddz * ddz < navR2) { b = 1; break; }
        }
        blocked[iz * N + ix] = b;
      }
    }
    dist.fill(-1);
    let ix = U.clamp(Math.floor(px - min), 0, N - 1);
    let iz = U.clamp(Math.floor(pz - min), 0, N - 1);
    const q = this.navQueue;
    let head = 0, tail = 0;
    let startIdx = iz * N + ix;
    if (blocked[startIdx]) {
      // 玩家所在格被标记为阻挡时，找最近的可通行格
      let found = -1;
      for (let r = 1; r <= 4 && found < 0; r++) {
        let bestD = 1e9;
        for (let dz = -r; dz <= r; dz++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
            const jx = ix + dx, jz = iz + dz;
            if (jx < 0 || jz < 0 || jx >= N || jz >= N) continue;
            const j = jz * N + jx;
            if (blocked[j]) continue;
            const dd = dx * dx + dz * dz;
            if (dd < bestD) { bestD = dd; found = j; }
          }
        }
      }
      if (found < 0) return;
      startIdx = found;
    }
    dist[startIdx] = 0;
    q[tail++] = startIdx;
    while (head < tail) {
      const cur = q[head++];
      const cx = cur % N, cz = (cur / N) | 0;
      const cd = dist[cur] + 1;
      if (cx > 0) {
        const n = cur - 1;
        if (!blocked[n] && dist[n] < 0) { dist[n] = cd; q[tail++] = n; }
      }
      if (cx < N - 1) {
        const n = cur + 1;
        if (!blocked[n] && dist[n] < 0) { dist[n] = cd; q[tail++] = n; }
      }
      if (cz > 0) {
        const n = cur - N;
        if (!blocked[n] && dist[n] < 0) { dist[n] = cd; q[tail++] = n; }
      }
      if (cz < N - 1) {
        const n = cur + N;
        if (!blocked[n] && dist[n] < 0) { dist[n] = cd; q[tail++] = n; }
      }
    }
  }

  /** 返回从 (x,z) 前往玩家位置 (tx,tz) 的流场方向，写入 Vector2 out（x,z）。 */
  getFlowDirection(x, z, tx, tz, out) {
    const N = this.navN, min = this.navMin, dist = this.navDist;
    if (!dist) {
      out.set(tx - x, tz - z);
      if (out.lengthSq() < 1e-8) out.set(1, 0);
      out.normalize();
      return true;
    }
    let ix = U.clamp(Math.floor(x - min), 0, N - 1);
    let iz = U.clamp(Math.floor(z - min), 0, N - 1);
    const idx = iz * N + ix;
    const curD = dist[idx];
    if (curD < 0) {
      let bj = -1, bd = 1e9;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dz) continue;
          const jx = ix + dx, jz = iz + dz;
          if (jx < 0 || jz < 0 || jx >= N || jz >= N) continue;
          const j = jz * N + jx;
          if (dist[j] >= 0 && dist[j] < bd) { bd = dist[j]; bj = j; }
        }
      }
      if (bj < 0) {
        out.set(tx - x, tz - z);
        if (out.lengthSq() < 1e-8) out.set(1, 0);
        out.normalize();
        return true;
      }
      out.set(min + (bj % N) + 0.5 - x, min + Math.floor(bj / N) + 0.5 - z);
      if (out.lengthSq() < 1e-8) out.set(tx - x, tz - z);
      out.normalize();
      return true;
    }
    if (curD === 0) {
      out.set(tx - x, tz - z);
      if (out.lengthSq() < 1e-8) out.set(1, 0);
      out.normalize();
      return true;
    }
    let bestD = 1e9;
    const cands = [];
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const jx = ix + dx, jz = iz + dz;
        if (jx < 0 || jz < 0 || jx >= N || jz >= N) continue;
        if (dx && dz) {
          if (this.navBlocked[iz * N + jx] || this.navBlocked[jz * N + ix]) continue;
        }
        const j = jz * N + jx;
        const d = dist[j];
        if (d < 0) continue;
        if (d < bestD) { bestD = d; cands.length = 0; cands.push(jx, jz); }
        else if (d === bestD) { cands.push(jx, jz); }
      }
    }
    if (!cands.length || bestD >= curD) {
      out.set(tx - x, tz - z);
      if (out.lengthSq() < 1e-8) out.set(1, 0);
      out.normalize();
      return true;
    }
    const tdx = tx - x, tdz = tz - z;
    const tl = Math.hypot(tdx, tdz) || 1;
    let bestScore = -1e9, bx = 0, bz = 0;
    for (let i = 0; i < cands.length; i += 2) {
      const cellX = min + cands[i] + 0.5, cellZ = min + cands[i + 1] + 0.5;
      let vx = cellX - x, vz = cellZ - z;
      const vl = Math.hypot(vx, vz) || 1;
      const score = (vx / vl) * (tdx / tl) + (vz / vl) * (tdz / tl);
      if (score > bestScore) { bestScore = score; bx = cellX; bz = cellZ; }
    }
    out.set(bx - x, bz - z);
    if (out.lengthSq() < 1e-8) out.set(tdx, tdz);
    out.normalize();
    return true;
  }

  /* ---------------- 画质 ---------------- */
  setQuality(q) {
    this.quality = q;
    const size = q === 'low' ? 512 : (q === 'medium' ? 1024 : 2048);
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      if (this.sun.shadow.map) {
        this.sun.shadow.map.dispose();
        this.sun.shadow.map = null;
      }
    }
    const lampCount = q === 'low' ? 1 : 2;
    this.lamps.forEach((l, i) => { l.light.visible = i < lampCount; });
    if (this.rain) {
      const drops = q === 'low' ? 110 : (q === 'medium' ? 180 : 260);
      this.rain.geometry.setDrawRange(0, drops * 2);
    }
  }

  update(dt) {
    this.time += dt;
    for (const l of this.lamps) {
      if (!l.light.visible) continue;
      const f = 0.92 + 0.06 * Math.sin(this.time * 7 + l.phase) + 0.025 * Math.sin(this.time * 23 + l.phase * 2);
      l.light.intensity = l.base * f;
    }
  }

  menuCamera(camera, t) {
    if (Math.abs(camera.fov - 55) > 0.01) {
      camera.fov = 55;
      camera.updateProjectionMatrix();
    }
    const a = 0.58 + Math.sin(t * 0.07) * 0.3;
    const r = 20.5;
    camera.position.set(Math.cos(a) * r, 4.7 + Math.sin(t * 0.13) * 0.6, Math.sin(a) * r);
    camera.lookAt(0, 1.6, 0);
  }
}
