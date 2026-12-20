'use strict';
/* ============================================================
 *  util.js — 数学 / 射线检测 / 碰撞工具
 * ============================================================ */
const U = (() => {
  const clamp = (v, a, b) => (v < a ? a : (v > b ? b : v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
  const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
  const randInt = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  const smooth = t => t * t * (3 - 2 * t);

  function angleDiff(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  /** 射线 vs 轴对齐盒。box = {min:{x,y,z}, max:{x,y,z}}。返回 {t, normal} 或 null。 */
  function rayAABB(ro, rd, box, maxDist) {
    if (maxDist === undefined) maxDist = Infinity;
    let tmin = 0, tmax = maxDist;
    let hitAxis = -1, hitSign = 0;
    const axes = ['x', 'y', 'z'];
    for (let i = 0; i < 3; i++) {
      const a = axes[i];
      const o = ro[a], d = rd[a], mn = box.min[a], mx = box.max[a];
      if (Math.abs(d) < 1e-9) {
        if (o < mn || o > mx) return null;
        continue;
      }
      const inv = 1 / d;
      let t1 = (mn - o) * inv, t2 = (mx - o) * inv, s = -1;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
      if (t1 > tmin) { tmin = t1; hitAxis = i; hitSign = s; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return null;
    }
    if (hitAxis < 0) return null; // 起点在盒内 —— 视为未命中
    const normal = { x: 0, y: 0, z: 0 };
    normal[axes[hitAxis]] = hitSign;
    return { t: tmin, normal };
  }

  /** 射线 vs 球。rd 需归一化。返回最近正 t 或 null。 */
  function raySphere(ro, rd, center, radius) {
    const ox = ro.x - center.x, oy = ro.y - center.y, oz = ro.z - center.z;
    const b = ox * rd.x + oy * rd.y + oz * rd.z;
    const c = ox * ox + oy * oy + oz * oz - radius * radius;
    const disc = b * b - c;
    if (disc < 0) return null;
    const s = Math.sqrt(disc);
    let t = -b - s;
    if (t < 0) t = -b + s;
    return t >= 0 ? t : null;
  }

  /** 求线段 AB 上离点 P 最近的点，返回距离平方。用于命中判定。 */
  function pointSegmentDistSq(p, a, b) {
    const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
    const apx = p.x - a.x, apy = p.y - a.y, apz = p.z - a.z;
    const ab2 = abx * abx + aby * aby + abz * abz;
    let t = ab2 > 1e-12 ? (apx * abx + apy * aby + apz * abz) / ab2 : 0;
    t = clamp(t, 0, 1);
    const dx = p.x - (a.x + abx * t), dy = p.y - (a.y + aby * t), dz = p.z - (a.z + abz * t);
    return dx * dx + dy * dy + dz * dz;
  }

  /** 让圆（XZ 平面）从所有障碍物中推出。会修改 pos.x / pos.z。 */
  function resolveCircle(pos, radius, obstacles) {
    for (let iter = 0; iter < 2; iter++) {
      for (let k = 0; k < obstacles.length; k++) {
        const box = obstacles[k];
        if (box.max.y < 0.4) continue; // 低矮杂物可以直接跨过去
        const cx = clamp(pos.x, box.min.x, box.max.x);
        const cz = clamp(pos.z, box.min.z, box.max.z);
        let dx = pos.x - cx, dz = pos.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= radius * radius) continue;
        if (d2 > 1e-10) {
          const d = Math.sqrt(d2);
          const push = radius - d;
          pos.x += (dx / d) * push;
          pos.z += (dz / d) * push;
        } else {
          // 圆心在盒子投影内：往最近的边推
          const left = pos.x - box.min.x, right = box.max.x - pos.x;
          const front = pos.z - box.min.z, back = box.max.z - pos.z;
          const m = Math.min(left, right, front, back);
          if (m === left) pos.x = box.min.x - radius;
          else if (m === right) pos.x = box.max.x + radius;
          else if (m === front) pos.z = box.min.z - radius;
          else pos.z = box.max.z + radius;
        }
      }
    }
  }

  function formatTime(sec) {
    sec = Math.max(0, Math.floor(sec));
    const m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  return { clamp, lerp, damp, rand, randInt, pick, smooth, angleDiff, rayAABB, raySphere, pointSegmentDistSq, resolveCircle, formatTime };
})();
