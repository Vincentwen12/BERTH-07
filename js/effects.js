'use strict';
/* ============================================================
 *  effects.js — 粒子 / 曳光弹 / 弹孔 / 爆炸闪光（全部对象池）
 * ============================================================ */
const FXUtil = {
  rndSphere(out) {
    const u = Math.random() * 2 - 1;
    const a = Math.random() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    out.set(s * Math.cos(a), u, s * Math.sin(a));
    return out;
  }
};

class ParticlePool {
  constructor(scene, camera, max, additive) {
    this.camera = camera;
    this.max = max;
    this.items = [];
    this.cursor = 0;
    this.any = false;
    this._m = new THREE.Matrix4();
    this._s = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._zero = new THREE.Matrix4().makeScale(0, 0, 0);
    this._tmpColor = new THREE.Color();

    const mat = new THREE.MeshBasicMaterial({
      map: Tex.softDot(),
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
      color: 0xffffff
    });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.mesh);

    for (let i = 0; i < max; i++) {
      this.mesh.setColorAt(i, this._tmpColor.setHex(0xffffff));
      this.mesh.setMatrixAt(i, this._zero);
      this.items.push({
        life: 0, maxLife: 1, size: 1, sizeEnd: 0, gravity: 0, drag: 0, dim: false,
        pos: new THREE.Vector3(), vel: new THREE.Vector3(), color: new THREE.Color()
      });
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  spawn(o) {
    const p = this.items[this.cursor];
    this.cursor = (this.cursor + 1) % this.max;
    p.pos.copy(o.pos);
    p.vel.copy(o.vel);
    p.life = p.maxLife = o.life;
    p.size = o.size;
    p.sizeEnd = o.sizeEnd === undefined ? 0 : o.sizeEnd;
    p.gravity = o.gravity === undefined ? 9 : o.gravity;
    p.drag = o.drag === undefined ? 0.6 : o.drag;
    p.dim = !!o.dim;
    p.color.setHex(o.color === undefined ? 0xffffff : o.color);
  }

  update(dt) {
    let any = false;
    const camQ = this.camera.quaternion;
    for (let i = 0; i < this.max; i++) {
      const p = this.items[i];
      if (p.life <= 0) continue;
      any = true;
      p.life -= dt;
      if (p.life <= 0) {
        this.mesh.setMatrixAt(i, this._zero);
        continue;
      }
      p.vel.y -= p.gravity * dt;
      if (p.drag > 0) {
        const f = Math.exp(-p.drag * dt);
        p.vel.x *= f; p.vel.y *= f; p.vel.z *= f;
      }
      p.pos.addScaledVector(p.vel, dt);
      if (p.pos.y < 0.02 && p.vel.y < 0) {
        p.pos.y = 0.02;
        p.vel.y *= -0.25;
        p.vel.x *= 0.5; p.vel.z *= 0.5;
      }
      const k = p.life / p.maxLife;
      const size = U.lerp(p.sizeEnd, p.size, k);
      this._s.set(size, size, size);
      this._m.compose(p.pos, camQ, this._s);
      this.mesh.setMatrixAt(i, this._m);
      if (p.dim) this._tmpColor.copy(p.color).multiplyScalar(Math.pow(k, 0.6));
      else this._tmpColor.copy(p.color);
      this.mesh.setColorAt(i, this._tmpColor);
    }
    if (any || this.any) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
    this.any = any;
  }

  clear() {
    for (let i = 0; i < this.max; i++) {
      this.items[i].life = 0;
      this.mesh.setMatrixAt(i, this._zero);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.any = false;
  }
}

class TracerPool {
  constructor(scene, max) {
    this.pool = [];
    this.cursor = 0;
    this.max = max;
    for (let i = 0; i < max; i++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      const mat = new THREE.LineBasicMaterial({
        color: 0xffd08a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
        depthWrite: false, toneMapped: false
      });
      const line = new THREE.Line(geo, mat);
      line.frustumCulled = false;
      line.visible = false;
      line.renderOrder = 6;
      scene.add(line);
      this.pool.push({ line, geo, mat, life: 0, maxLife: 0.06 });
    }
  }

  spawn(start, end, color, life) {
    const t = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % this.max;
    const arr = t.geo.attributes.position.array;
    arr[0] = start.x; arr[1] = start.y; arr[2] = start.z;
    arr[3] = end.x; arr[4] = end.y; arr[5] = end.z;
    t.geo.attributes.position.needsUpdate = true;
    t.mat.color.setHex(color === undefined ? 0xffd08a : color);
    t.life = t.maxLife = life || 0.06;
    t.mat.opacity = 1;
    t.line.visible = true;
  }

  update(dt) {
    for (const t of this.pool) {
      if (t.life <= 0) continue;
      t.life -= dt;
      if (t.life <= 0) {
        t.line.visible = false;
      } else {
        t.mat.opacity = U.clamp(t.life / t.maxLife, 0, 1);
      }
    }
  }

  clear() {
    for (const t of this.pool) { t.life = 0; t.line.visible = false; }
  }
}

class DecalPool {
  constructor(scene, max, texture) {
    this.pool = [];
    this.cursor = 0;
    this.max = max;
    this._z = new THREE.Vector3(0, 0, 1);
    this._n = new THREE.Vector3();
    this._q1 = new THREE.Quaternion();
    this._q2 = new THREE.Quaternion();
    const geo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < max; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: texture, transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
        toneMapped: true, color: 0xffffff
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.renderOrder = 1;
      scene.add(mesh);
      this.pool.push(mesh);
    }
  }

  spawn(point, normal, size) {
    const mesh = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % this.max;
    mesh.visible = true;
    mesh.position.set(
      point.x + normal.x * 0.012,
      point.y + normal.y * 0.012,
      point.z + normal.z * 0.012
    );
    this._n.set(normal.x, normal.y, normal.z);
    if (this._n.lengthSq() < 1e-6) this._n.set(0, 1, 0);
    this._n.normalize();
    this._q1.setFromUnitVectors(this._z, this._n);
    this._q2.setFromAxisAngle(this._z, Math.random() * Math.PI * 2);
    mesh.quaternion.copy(this._q1).multiply(this._q2);
    mesh.scale.setScalar(size || 0.14);
  }

  clear() {
    for (const m of this.pool) m.visible = false;
  }
}

class FX {
  constructor(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    this.sparks = new ParticlePool(scene, camera, 190, true);
    this.matter = new ParticlePool(scene, camera, 130, false);
    this.tracers = new TracerPool(scene, 14);
    this.bulletDecals = new DecalPool(scene, 44, Tex.bulletHole());
    this.scorchDecals = new DecalPool(scene, 10, Tex.scorch());
    this.flash = new THREE.PointLight(0xffb060, 0, 30, 2);
    this.flash.position.set(0, 2, 0);
    scene.add(this.flash);
    this.flashT = 0;
    this.flashMax = 0;
    this.flashBase = 0;
    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._p = new THREE.Vector3();
  }

  /* 弹着点火花 */
  worldImpact(point, normal, withDecal, size) {
    const n = this._v.set(normal.x, normal.y, normal.z).normalize();
    const count = 6;
    for (let i = 0; i < count; i++) {
      FXUtil.rndSphere(this._v2);
      this._p.set(point.x, point.y, point.z).addScaledVector(n, 0.03);
      const dir = this._v2.clone().multiplyScalar(0.65).addScaledVector(n, 0.75).normalize();
      const speed = U.rand(2.2, 7.5);
      this.sparks.spawn({
        pos: this._p, vel: dir.multiplyScalar(speed),
        color: U.pick([0xffe2a0, 0xffb45a, 0xfff3d0, 0xff8a3a]),
        life: U.rand(0.12, 0.34), size: U.rand(0.035, 0.085), sizeEnd: 0.008,
        gravity: 11, drag: 1.1
      });
    }
    // 烟尘
    if (Math.random() < 0.7) {
      this.matter.spawn({
        pos: point, vel: new THREE.Vector3(n.x * 0.8 + U.rand(-0.3, 0.3), 0.4 + U.rand(-0.1, 0.4), n.z * 0.8 + U.rand(-0.3, 0.3)),
        color: 0x6f6a62, life: U.rand(0.4, 0.8), size: 0.09, sizeEnd: 0.32,
        gravity: -0.4, drag: 1.2, dim: true
      });
    }
    if (withDecal) this.bulletDecals.spawn(point, normal, size || U.rand(0.1, 0.17));
  }

  /** 命中敌人：血液效果 */
  blood(point, normal) {
    const n = normal ? this._v.set(normal.x, normal.y, normal.z) : this._v.set(0, 0, 1);
    for (let i = 0; i < 7; i++) {
      FXUtil.rndSphere(this._v2);
      const dir = this._v2.clone().multiplyScalar(0.9).addScaledVector(n, -0.5);
      dir.y += 0.35;
      dir.normalize().multiplyScalar(U.rand(0.8, 3.6));
      this._p.set(point.x + U.rand(-0.03, 0.03), point.y + U.rand(-0.03, 0.03), point.z + U.rand(-0.03, 0.03));
      this.matter.spawn({
        pos: this._p, vel: dir,
        color: U.pick([0x6e0f0a, 0x8f150d, 0x54100c]),
        life: U.rand(0.25, 0.55), size: U.rand(0.045, 0.11), sizeEnd: 0.01,
        gravity: 15, drag: 0.5, dim: true
      });
    }
    // 少量向后飞溅的雾状
    for (let i = 0; i < 3; i++) {
      FXUtil.rndSphere(this._v2);
      this.matter.spawn({
        pos: point, vel: this._v2.clone().multiplyScalar(U.rand(0.2, 1.3)),
        color: 0x3a0c08, life: U.rand(0.3, 0.6), size: 0.16, sizeEnd: 0.5,
        gravity: -0.2, drag: 2.2, dim: true
      });
    }
  }

  muzzleSmoke(pos, dir) {
    for (let i = 0; i < 2; i++) {
      this.matter.spawn({
        pos, vel: new THREE.Vector3(dir.x * 1.2 + U.rand(-0.4, 0.4), U.rand(0.1, 0.6), dir.z * 1.2 + U.rand(-0.4, 0.4)),
        color: 0x8a8378, life: U.rand(0.35, 0.7), size: 0.1, sizeEnd: 0.42,
        gravity: -0.5, drag: 1.6, dim: true
      });
    }
  }

  /** 敌人刷新时的红色光雾 */
  spawnPuff(pos) {
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = U.rand(0.1, 0.5);
      this.sparks.spawn({
        pos: new THREE.Vector3(pos.x + Math.cos(a) * r, U.rand(0.1, 0.9), pos.z + Math.sin(a) * r),
        vel: new THREE.Vector3(Math.cos(a) * 0.6, U.rand(0.8, 2.2), Math.sin(a) * 0.6),
        color: 0xff4a32, life: U.rand(0.35, 0.8), size: U.rand(0.08, 0.2), sizeEnd: 0.01,
        gravity: -0.4, drag: 1.2
      });
    }
  }

  explosion(point) {
    // 闪光灯
    this.flash.position.copy(point);
    this.flash.position.y = Math.max(point.y, 0.8);
    this.flashT = 0.38;
    this.flashMax = 0.38;
    this.flashBase = 110;
    this.flash.intensity = this.flashBase;
    // 火花
    for (let i = 0; i < 34; i++) {
      FXUtil.rndSphere(this._v2);
      const speed = U.rand(4, 15);
      this._p.set(point.x, Math.max(0.2, point.y), point.z);
      this.sparks.spawn({
        pos: this._p, vel: this._v2.clone().multiplyScalar(speed).add(new THREE.Vector3(0, speed * 0.25, 0)),
        color: U.pick([0xffd27a, 0xffb04a, 0xff7a2a, 0xfff3cc]),
        life: U.rand(0.3, 0.9), size: U.rand(0.07, 0.22), sizeEnd: 0.01,
        gravity: 10, drag: 0.5
      });
    }
    // 烟
    for (let i = 0; i < 20; i++) {
      FXUtil.rndSphere(this._v2);
      this.sparks.spawn({
        pos: new THREE.Vector3(point.x + U.rand(-0.3, 0.3), point.y + U.rand(0, 0.5), point.z + U.rand(-0.3, 0.3)),
        vel: new THREE.Vector3(this._v2.x * U.rand(0.8, 3.2), U.rand(0.6, 2.6), this._v2.z * U.rand(0.8, 3.2)),
        color: 0xff5a2a, life: U.rand(0.25, 0.6), size: U.rand(0.35, 0.7), sizeEnd: 0.1,
        gravity: -0.6, drag: 1.2
      });
    }
    for (let i = 0; i < 16; i++) {
      FXUtil.rndSphere(this._v2);
      this.matter.spawn({
        pos: new THREE.Vector3(point.x + U.rand(-0.4, 0.4), point.y + U.rand(0, 0.6), point.z + U.rand(-0.4, 0.4)),
        vel: new THREE.Vector3(this._v2.x * U.rand(0.5, 3.5), U.rand(0.5, 3.0), this._v2.z * U.rand(0.5, 3.5)),
        color: U.pick([0x2e2a25, 0x403a31, 0x575046]),
        life: U.rand(1.0, 2.2), size: U.rand(0.4, 0.9), sizeEnd: U.rand(1.6, 2.4),
        gravity: -0.5, drag: 1.6, dim: true
      });
    }
    // 焦痕
    const floorHit = { x: point.x, y: 0.02, z: point.z };
    this.scorchDecals.spawn(floorHit, { x: 0, y: 1, z: 0 }, U.rand(3.2, 4.6));
  }

  update(dt) {
    this.sparks.update(dt);
    this.matter.update(dt);
    this.tracers.update(dt);
    if (this.flashT > 0) {
      this.flashT -= dt;
      this.flash.intensity = Math.max(0, this.flashT / this.flashMax) * this.flashBase;
    } else {
      this.flash.intensity = 0;
    }
  }

  clear() {
    this.sparks.clear();
    this.matter.clear();
    this.tracers.clear();
    this.bulletDecals.clear();
    this.scorchDecals.clear();
    this.flashT = 0;
    this.flash.intensity = 0;
  }
}
