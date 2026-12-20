'use strict';
/* ============================================================
 *  textures.js — 全部贴图用 Canvas 程序化生成，无外部图片资源
 * ============================================================ */
const Tex = (() => {
  const cache = {};
  const rnd = Math.random;
  const S512 = 512;

  function shade(hex, f) {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = Math.max(0, Math.min(255, Math.round(r * f)));
    g = Math.max(0, Math.min(255, Math.round(g * f)));
    b = Math.max(0, Math.min(255, Math.round(b * f)));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  function make(key, size, draw, opts) {
    if (cache[key]) return cache[key];
    opts = opts || {};
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    draw(g, size);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (opts.repeat) t.repeat.set(opts.repeat[0], opts.repeat[1]);
    t.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    t.anisotropy = opts.anisotropy || 4;
    if (opts.bump) {
      t.userData.bumpMap = makeBump(c, opts.repeat, opts.anisotropy);
      t.userData.bumpScale = opts.bumpScale || 0.035;
    }
    if (opts.normal) {
      t.userData.normalMap = makeNormal(c, opts.repeat, opts.normalStrength || 1.5);
      t.userData.normalScale = opts.normalScale || 1;
    }
    t.needsUpdate = true;
    cache[key] = t;
    return t;
  }

  function makeBump(src, repeat, aniso) {
    const n = 256;
    const c = document.createElement('canvas');
    c.width = c.height = n;
    const g = c.getContext('2d');
    g.drawImage(src, 0, 0, n, n);
    const img = g.getImageData(0, 0, n, n);
    const d = img.data;
    const out = g.createImageData(n, n);
    const od = out.data;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        let sum = 0, cnt = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const xx = (x + dx + n) % n, yy = (y + dy + n) % n;
            const i = (yy * n + xx) * 4;
            sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
            cnt++;
          }
        }
        let v = (sum / cnt - 128) * 1.5 + 128;
        v = Math.max(0, Math.min(255, v));
        const o = (y * n + x) * 4;
        od[o] = od[o + 1] = od[o + 2] = v;
        od[o + 3] = 255;
      }
    }
    g.putImageData(out, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (repeat) t.repeat.set(repeat[0], repeat[1]);
    t.colorSpace = THREE.NoColorSpace;
    t.anisotropy = aniso || 4;
    t.needsUpdate = true;
    return t;
  }

  function makeNormal(src, repeat, strength) {
    const n = 256;
    const c = document.createElement('canvas');
    c.width = c.height = n;
    const g = c.getContext('2d');
    g.drawImage(src, 0, 0, n, n);
    const img = g.getImageData(0, 0, n, n);
    const d = img.data;
    const L = new Float32Array(n * n);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        let sum = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const xx = (x + dx + n) % n, yy = (y + dy + n) % n;
            const i = (yy * n + xx) * 4;
            sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          }
        }
        L[y * n + x] = sum / 9;
      }
    }
    const out = g.createImageData(n, n);
    const od = out.data;
    const s = (strength === undefined ? 1.5 : strength) * 2.0;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const xm = (x - 1 + n) % n, xp = (x + 1) % n;
        const ym = (y - 1 + n) % n, yp = (y + 1) % n;
        const dx = (L[y * n + xp] - L[y * n + xm]) / 255;
        const dy = (L[yp * n + x] - L[ym * n + x]) / 255;
        let nx = -dx * s, ny = dy * s, nz = 1;
        const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
        nx *= inv; ny *= inv; nz *= inv;
        const o = (y * n + x) * 4;
        od[o] = (nx * 0.5 + 0.5) * 255;
        od[o + 1] = (ny * 0.5 + 0.5) * 255;
        od[o + 2] = (nz * 0.5 + 0.5) * 255;
        od[o + 3] = 255;
      }
    }
    g.putImageData(out, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (repeat) t.repeat.set(repeat[0], repeat[1]);
    t.colorSpace = THREE.NoColorSpace;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  }

  /* ---------- 公共绘制 ---------- */
  function speckle(g, S, count, maxA, light) {
    for (let i = 0; i < count; i++) {
      const v = light ? 200 + Math.floor(rnd() * 55) : Math.floor(rnd() * 60);
      g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',' + (rnd() * maxA).toFixed(3) + ')';
      const s = 1 + rnd() * 2;
      g.fillRect(rnd() * S, rnd() * S, s, s);
    }
  }

  function streaks(g, S, count, fromTop, col, maxLen) {
    for (let i = 0; i < count; i++) {
      const x = rnd() * S;
      const y = fromTop ? rnd() * S * 0.55 : rnd() * S * 0.75;
      const len = 30 + rnd() * (maxLen || 170);
      const lg = g.createLinearGradient(0, y, 0, y + len);
      lg.addColorStop(0, 'rgba(' + col + ',' + (0.28 + rnd() * 0.22).toFixed(3) + ')');
      lg.addColorStop(1, 'rgba(' + col + ',0)');
      g.fillStyle = lg;
      g.fillRect(x, y, 2 + rnd() * 5, len);
    }
  }

  function cracks(g, S, count) {
    g.strokeStyle = 'rgba(0,0,0,.35)';
    g.lineWidth = 1;
    for (let i = 0; i < count; i++) {
      let x = rnd() * S, y = rnd() * S;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 5; k++) {
        x += (rnd() - 0.5) * 70;
        y += (rnd() - 0.5) * 70;
        g.lineTo(x, y);
      }
      g.stroke();
    }
  }

  function rivets(g, S, ys, step) {
    for (let k = 0; k < ys.length; k++) {
      for (let x = 12; x < S; x += step) {
        g.fillStyle = 'rgba(0,0,0,.35)';
        g.beginPath(); g.arc(x, ys[k], 3, 0, 6.3); g.fill();
        g.fillStyle = 'rgba(255,255,255,.14)';
        g.beginPath(); g.arc(x - 0.8, ys[k] - 0.8, 1.4, 0, 6.3); g.fill();
      }
    }
  }

  /* ---------- 地面 / 墙体 / 混凝土 ---------- */
  function floor() {
    return make('floor', S512, (g, S) => {
      g.fillStyle = '#272c31';
      g.fillRect(0, 0, S, S);
      for (let i = 0; i < 30; i++) {
        const x = rnd() * S, y = rnd() * S, r = 30 + rnd() * 130;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        const dark = rnd() > 0.45;
        gr.addColorStop(0, dark ? 'rgba(0,0,0,.15)' : 'rgba(190,195,200,.06)');
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      }
      speckle(g, S, 12000, 0.12, false);
      speckle(g, S, 5000, 0.07, true);
      cracks(g, S, 7);
      // 油渍
      for (let i = 0; i < 4; i++) {
        const x = 80 + rnd() * 350, y = 80 + rnd() * 350, r = 25 + rnd() * 45;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, 'rgba(0,0,0,.28)');
        gr.addColorStop(0.7, 'rgba(0,0,0,.12)');
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      }
      // 2×2 地砖缝
      g.fillStyle = 'rgba(0,0,0,.5)';
      g.fillRect(0, 0, S, 3); g.fillRect(0, S / 2, S, 3);
      g.fillRect(0, 0, 3, S); g.fillRect(S / 2, 0, 3, S);
      g.fillStyle = 'rgba(255,255,255,.08)';
      g.fillRect(0, 3, S, 1); g.fillRect(0, S / 2 + 3, S, 1);
      g.fillRect(3, 0, 1, S); g.fillRect(S / 2 + 3, 0, 1, S);
      // 边角磨损
      const vg = g.createLinearGradient(0, 0, 0, S);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, 'rgba(0,0,0,.12)');
      g.fillStyle = vg; g.fillRect(0, 0, S, S);
    }, { repeat: [10, 10], anisotropy: 8, bump: true, bumpScale: 0.06, normal: true, normalStrength: 1.15 });
  }

  function wall() {
    return make('wall', S512, (g, S) => {
      g.fillStyle = '#343b41';
      g.fillRect(0, 0, S, S);
      for (let x = 0; x < S; x += 16) {
        const lg = g.createLinearGradient(x, 0, x + 16, 0);
        lg.addColorStop(0, 'rgba(0,0,0,.3)');
        lg.addColorStop(0.28, 'rgba(255,255,255,.08)');
        lg.addColorStop(0.6, 'rgba(0,0,0,.02)');
        lg.addColorStop(1, 'rgba(0,0,0,.32)');
        g.fillStyle = lg;
        g.fillRect(x, 0, 16, S);
      }
      const seams = [0, Math.round(S * 0.33), Math.round(S * 0.66)];
      for (const y of seams) {
        g.fillStyle = 'rgba(0,0,0,.48)'; g.fillRect(0, y, S, 4);
        g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(0, y + 4, S, 1);
      }
      rivets(g, S, seams.map(y => y + 12), 48);
      streaks(g, S, 24, true, '140,80,40', 200);
      speckle(g, S, 6000, 0.1, false);
      const lg = g.createLinearGradient(0, S * 0.7, 0, S);
      lg.addColorStop(0, 'rgba(0,0,0,0)');
      lg.addColorStop(1, 'rgba(0,0,0,.4)');
      g.fillStyle = lg; g.fillRect(0, S * 0.7, S, S * 0.3);
    }, { repeat: [12, 2], anisotropy: 4, bump: true, bumpScale: 0.08, normal: true, normalStrength: 1.2 });
  }

  function concrete() {
    return make('concrete', S512, (g, S) => {
      g.fillStyle = '#6e7273';
      g.fillRect(0, 0, S, S);
      for (let i = 0; i < 26; i++) {
        const x = rnd() * S, y = rnd() * S, r = 30 + rnd() * 100;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, rnd() > 0.5 ? 'rgba(0,0,0,.14)' : 'rgba(255,255,255,.08)');
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
      }
      speckle(g, S, 9000, 0.14, false);
      speckle(g, S, 4000, 0.1, true);
      g.fillStyle = 'rgba(0,0,0,.18)';
      for (let y = 0; y < S; y += 128) g.fillRect(0, y, S, 2);
      streaks(g, S, 14, true, '70,65,55', 150);
      cracks(g, S, 5);
      // 气孔
      for (let i = 0; i < 90; i++) {
        g.fillStyle = 'rgba(0,0,0,.22)';
        g.beginPath(); g.arc(rnd() * S, rnd() * S, 1 + rnd() * 2, 0, 6.3); g.fill();
      }
    }, { anisotropy: 4, bump: true, bumpScale: 0.06, normal: true, normalStrength: 1.2 });
  }

  /* ---------- 集装箱 ---------- */
  function container(color, label) {
    return make('container:' + color + ':' + label, S512, (g, S) => {
      g.fillStyle = color;
      g.fillRect(0, 0, S, S);
      const lg = g.createLinearGradient(0, 0, 0, S);
      lg.addColorStop(0, 'rgba(255,255,255,.12)');
      lg.addColorStop(0.25, 'rgba(255,255,255,0)');
      lg.addColorStop(1, 'rgba(0,0,0,.3)');
      g.fillStyle = lg; g.fillRect(0, 0, S, S);
      // 波纹板
      for (let x = 0; x < S; x += 26) {
        g.fillStyle = 'rgba(0,0,0,.28)';
        g.fillRect(x, 24, 4, S - 50);
        g.fillStyle = 'rgba(255,255,255,.1)';
        g.fillRect(x + 4, 24, 3, S - 50);
      }
      // 上下横梁
      g.fillStyle = shade(color, 0.62); g.fillRect(0, 0, S, 24); g.fillRect(0, S - 26, S, 26);
      g.fillStyle = shade(color, 1.25); g.fillRect(0, 24, S, 2); g.fillRect(0, S - 28, S, 2);
      // 门缝和门锁
      const dx = S * 0.78;
      g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(dx, 24, 3, S - 50);
      g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(dx + 3, 24, 1, S - 50);
      for (const yy of [S * 0.32, S * 0.68]) {
        g.fillStyle = 'rgba(0,0,0,.55)';
        g.fillRect(dx - 34, yy, 62, 7);
        g.fillStyle = 'rgba(255,255,255,.18)';
        g.fillRect(dx - 34, yy, 62, 2);
      }
      // 锈迹
      streaks(g, S, 16, true, '120,64,28', 160);
      for (let i = 0; i < 10; i++) {
        const x = rnd() > 0.5 ? rnd() * 80 : S - rnd() * 80;
        const y = S - rnd() * 160;
        const r = 15 + rnd() * 45;
        const rg = g.createRadialGradient(x, y, 0, x, y, r);
        rg.addColorStop(0, 'rgba(95,48,20,.5)');
        rg.addColorStop(1, 'rgba(95,48,20,0)');
        g.fillStyle = rg; g.fillRect(x - r, y - r, r * 2, r * 2);
      }
      // 编号
      g.save();
      g.fillStyle = 'rgba(235,235,225,.6)';
      g.font = 'bold 50px monospace';
      g.textAlign = 'center';
      g.fillText(label, S * 0.42, S * 0.44);
      g.font = 'bold 18px monospace';
      g.fillStyle = 'rgba(235,235,225,.42)';
      g.fillText('MAX GROSS 30,480 KG', S * 0.42, S * 0.5);
      g.restore();
      // 底部黄黑警示条
      g.save();
      g.beginPath(); g.rect(0, S - 52, S, 16); g.clip();
      g.fillStyle = 'rgba(20,20,20,.8)'; g.fillRect(0, S - 52, S, 16);
      g.strokeStyle = 'rgba(235,190,50,.75)'; g.lineWidth = 14;
      for (let x = -S; x < S * 2; x += 44) {
        g.beginPath(); g.moveTo(x, S - 36); g.lineTo(x + 26, S - 52); g.stroke();
      }
      g.restore();
      speckle(g, S, 4000, 0.08, false);
    }, { anisotropy: 4, bump: true, bumpScale: 0.065 });
  }

  /* ---------- 木箱 / 弹药箱 ---------- */
  /* 集装箱：长侧面 / 端门 / 箱顶分别出图，并带法线 */
  function containerSide(color, label) {
    return make('containerSide:' + color + ':' + label, S512, (g, S) => {
      g.fillStyle = color; g.fillRect(0, 0, S, S);
      const lg = g.createLinearGradient(0, 0, 0, S);
      lg.addColorStop(0, 'rgba(255,255,255,.10)');
      lg.addColorStop(.35, 'rgba(255,255,255,0)');
      lg.addColorStop(1, 'rgba(0,0,0,.28)');
      g.fillStyle = lg; g.fillRect(0, 0, S, S);
      const ribs = 16, rw = S / ribs;
      for (let i = 0; i < ribs; i++) {
        const x = i * rw;
        const rl = g.createLinearGradient(x, 0, x + rw, 0);
        rl.addColorStop(0, 'rgba(0,0,0,.40)');
        rl.addColorStop(.15, 'rgba(0,0,0,.10)');
        rl.addColorStop(.34, 'rgba(255,255,255,.16)');
        rl.addColorStop(.55, 'rgba(255,255,255,.04)');
        rl.addColorStop(.83, 'rgba(0,0,0,.18)');
        rl.addColorStop(1, 'rgba(0,0,0,.40)');
        g.fillStyle = rl; g.fillRect(x, 0, rw, S);
      }
      g.fillStyle = shade(color, .55); g.fillRect(0, 0, S, 20); g.fillRect(0, S - 22, S, 22);
      g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(0, 20, S, 2); g.fillRect(0, S - 24, S, 2);
      g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(0, 0, S, 2); g.fillRect(0, S - 2, S, 2);
      streaks(g, S, 24, true, '110,58,24', 220);
      streaks(g, S, 9, false, '20,17,12', 110);
      for (let i = 0; i < 16; i++) {
        const x = rnd() > .5 ? rnd() * 120 : S - rnd() * 120;
        const y = S - rnd() * 180;
        const r = 14 + rnd() * 42;
        const rg = g.createRadialGradient(x, y, 0, x, y, r);
        rg.addColorStop(0, 'rgba(95,48,20,.5)');
        rg.addColorStop(1, 'rgba(95,48,20,0)');
        g.fillStyle = rg; g.fillRect(x - r, y - r, r * 2, r * 2);
      }
      for (let i = 0; i < 28; i++) {
        g.strokeStyle = 'rgba(230,225,205,.10)'; g.lineWidth = 1;
        const x = rnd() * S, y = rnd() * S;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - .5) * 70, y + (rnd() - .5) * 18); g.stroke();
      }
      g.save();
      g.fillStyle = 'rgba(228,228,212,.5)';
      g.font = 'bold 15px monospace';
      g.fillText(label, 18, S * .87);
      g.font = '11px monospace';
      g.fillStyle = 'rgba(228,228,212,.33)';
      g.fillText('22G1 · 24,000 KG', 18, S * .92);
      g.restore();
      speckle(g, S, 4200, .09, false);
    }, { anisotropy: 8, normal: true, normalStrength: 2.3 });
  }

  function containerDoor(color, label) {
    return make('containerDoor:' + color + ':' + label, S512, (g, S) => {
      g.fillStyle = color; g.fillRect(0, 0, S, S);
      const lg = g.createLinearGradient(0, 0, 0, S);
      lg.addColorStop(0, 'rgba(255,255,255,.11)');
      lg.addColorStop(.4, 'rgba(255,255,255,0)');
      lg.addColorStop(1, 'rgba(0,0,0,.32)');
      g.fillStyle = lg; g.fillRect(0, 0, S, S);
      g.fillStyle = shade(color, .72); g.fillRect(0, 0, S, 22); g.fillRect(0, S - 24, S, 24);
      g.fillStyle = 'rgba(0,0,0,.32)'; g.fillRect(22, 22, 4, S - 48); g.fillRect(S - 26, 22, 4, S - 48);
      const mid = S / 2;
      g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(mid - 2, 22, 4, S - 48);
      for (const [a, b] of [[28, mid - 6], [mid + 6, S - 28]]) {
        for (let x = a + 6; x < b - 4; x += 18) {
          g.fillStyle = 'rgba(0,0,0,.16)'; g.fillRect(x, 26, 5, S - 56);
          g.fillStyle = 'rgba(255,255,255,.07)'; g.fillRect(x + 5, 26, 2, S - 56);
        }
      }
      for (const x of [S * .21, S * .39, S * .61, S * .79]) {
        g.fillStyle = 'rgba(0,0,0,.5)'; g.fillRect(x - 4, 24, 8, S - 54);
        const rg = g.createLinearGradient(x - 3, 0, x + 3, 0);
        rg.addColorStop(0, 'rgba(150,155,145,.2)');
        rg.addColorStop(.45, 'rgba(205,210,195,.55)');
        rg.addColorStop(1, 'rgba(80,85,75,.25)');
        g.fillStyle = rg; g.fillRect(x - 3, 24, 6, S - 54);
        g.fillStyle = 'rgba(15,16,15,.9)'; g.fillRect(x - 15, S * .53, 30, 9);
        g.fillStyle = 'rgba(200,205,190,.25)'; g.fillRect(x - 15, S * .53, 30, 2);
      }
      g.fillStyle = 'rgba(0,0,0,.55)';
      for (const y of [S * .2, S * .44, S * .68, S * .86]) {
        g.fillRect(14, y, 18, 14); g.fillRect(S - 32, y, 18, 14);
      }
      g.save();
      g.translate(S * .5, S * .31);
      g.textAlign = 'center';
      g.fillStyle = 'rgba(225,225,210,.55)';
      g.font = 'bold 42px monospace';
      g.fillText(label, 0, 0);
      g.font = 'bold 13px monospace';
      g.fillStyle = 'rgba(225,225,210,.38)';
      g.fillText('22G1   MAX GROSS 30,480 KG', 0, 38);
      g.restore();
      streaks(g, S, 18, true, '120,62,24', 190);
      for (let i = 0; i < 12; i++) {
        const x = rnd() > .5 ? rnd() * 150 : S - rnd() * 150;
        const y = S - rnd() * 120;
        const r = 16 + rnd() * 40;
        const rg = g.createRadialGradient(x, y, 0, x, y, r);
        rg.addColorStop(0, 'rgba(95,48,20,.55)');
        rg.addColorStop(1, 'rgba(95,48,20,0)');
        g.fillStyle = rg; g.fillRect(x - r, y - r, r * 2, r * 2);
      }
      const dg = g.createLinearGradient(0, S * .78, 0, S);
      dg.addColorStop(0, 'rgba(0,0,0,0)');
      dg.addColorStop(1, 'rgba(0,0,0,.32)');
      g.fillStyle = dg; g.fillRect(0, S * .78, S, S * .22);
      speckle(g, S, 4200, .09, false);
    }, { anisotropy: 8, normal: true, normalStrength: 1.9 });
  }

  function containerTop(color, label) {
    return make('containerTop:' + color + ':' + label, S512, (g, S) => {
      g.fillStyle = shade(color, .68); g.fillRect(0, 0, S, S);
      const lg = g.createLinearGradient(0, 0, S, S);
      lg.addColorStop(0, 'rgba(255,255,255,.07)');
      lg.addColorStop(.5, 'rgba(255,255,255,0)');
      lg.addColorStop(1, 'rgba(0,0,0,.24)');
      g.fillStyle = lg; g.fillRect(0, 0, S, S);
      g.fillStyle = 'rgba(0,0,0,.22)';
      for (let x = 0; x < S; x += S / 4) g.fillRect(x, 0, 2, S);
      for (let y = 0; y < S; y += S / 2) g.fillRect(0, y, S, 2);
      for (let i = 0; i < 18; i++) {
        const x = rnd() * S, y = rnd() * S, r = 18 + rnd() * 55;
        const rg = g.createRadialGradient(x, y, 0, x, y, r);
        rg.addColorStop(0, rnd() > .45 ? 'rgba(80,42,20,.45)' : 'rgba(10,14,16,.4)');
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = rg; g.fillRect(x - r, y - r, r * 2, r * 2);
      }
      for (let i = 0; i < 24; i++) {
        g.strokeStyle = 'rgba(230,225,205,.10)'; g.lineWidth = 1;
        const x = rnd() * S, y = rnd() * S;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - .5) * 80, y + (rnd() - .5) * 20); g.stroke();
      }
      speckle(g, S, 5000, .1, false);
    }, { anisotropy: 4, normal: true, normalStrength: 1.25 });
  }

  function crate(kind) {
    return make('crate:' + kind, S512, (g, S) => {
      const olive = kind !== 'wood';
      const base = olive ? '#3b4031' : '#4a3a29';
      g.fillStyle = base;
      g.fillRect(0, 0, S, S);
      const lg = g.createLinearGradient(0, 0, 0, S);
      lg.addColorStop(0, 'rgba(255,255,255,.12)');
      lg.addColorStop(1, 'rgba(0,0,0,.28)');
      g.fillStyle = lg; g.fillRect(0, 0, S, S);
      if (olive) {
        for (let x = 40; x < S; x += 56) {
          g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(x, 34, 3, S - 68);
          g.fillStyle = 'rgba(255,255,255,.07)'; g.fillRect(x + 3, 34, 2, S - 68);
        }
      } else {
        for (let y = 40; y < S; y += 74) {
          g.fillStyle = 'rgba(0,0,0,.26)'; g.fillRect(34, y, S - 68, 3);
          g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(34, y + 3, S - 68, 2);
        }
      }
      // 外框
      g.strokeStyle = olive ? '#2f3324' : '#45301d';
      g.lineWidth = 32;
      g.strokeRect(16, 16, S - 32, S - 32);
      g.strokeStyle = 'rgba(255,255,255,.1)';
      g.lineWidth = 3;
      g.strokeRect(32, 32, S - 64, S - 64);
      // 交叉加固条
      g.strokeStyle = olive ? '#3a402b' : '#573d27';
      g.lineWidth = 22;
      g.beginPath();
      g.moveTo(34, 34); g.lineTo(S - 34, S - 34);
      g.moveTo(S - 34, 34); g.lineTo(34, S - 34);
      g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.07)';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(35, 43); g.lineTo(S - 43, S - 35);
      g.moveTo(S - 35, 43); g.lineTo(43, S - 35);
      g.stroke();
      // 铆钉
      g.fillStyle = 'rgba(0,0,0,.5)';
      for (const [x, y] of [[26, 26], [S - 26, 26], [26, S - 26], [S - 26, S - 26]]) {
        g.beginPath(); g.arc(x, y, 5, 0, 6.3); g.fill();
      }
      // 喷涂字样
      g.save();
      g.translate(S / 2, S * 0.46);
      g.rotate(-0.05);
      g.textAlign = 'center';
      g.fillStyle = olive ? 'rgba(228,214,160,.82)' : 'rgba(40,26,12,.72)';
      g.font = 'bold 76px monospace';
      g.fillText(kind === 'wood' ? 'FRAGILE' : 'AMMO', 0, 0);
      g.font = 'bold 34px monospace';
      g.fillStyle = olive ? 'rgba(228,214,160,.6)' : 'rgba(40,26,12,.55)';
      g.fillText(kind === 'wood' ? 'THIS SIDE UP' : '7.62 × 51  /  1200', 0, 52);
      g.restore();
      // 磨损划痕
      g.strokeStyle = 'rgba(0,0,0,.18)';
      g.lineWidth = 1;
      for (let i = 0; i < 50; i++) {
        const x = rnd() * S, y = rnd() * S;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 90, y + (rnd() - 0.5) * 16); g.stroke();
      }
      speckle(g, S, 4000, 0.1, false);
    }, { anisotropy: 4, bump: true, bumpScale: 0.04, normal: true, normalStrength: 1.05 });
  }

  /* ---------- 油桶 ---------- */
  function barrel(color, danger) {
    return make('barrel:' + color + ':' + (danger ? 1 : 0), S512, (g, S) => {
      g.fillStyle = color;
      g.fillRect(0, 0, S, S);
      const vg = g.createLinearGradient(0, 0, S, 0);
      vg.addColorStop(0, 'rgba(0,0,0,.4)');
      vg.addColorStop(0.28, 'rgba(255,255,255,.18)');
      vg.addColorStop(0.55, 'rgba(255,255,255,.02)');
      vg.addColorStop(1, 'rgba(0,0,0,.45)');
      g.fillStyle = vg; g.fillRect(0, 0, S, S);
      // 桶箍
      for (const y of [S * 0.26, S * 0.5, S * 0.74]) {
        g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(0, y, S, 14);
        g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(0, y, S, 3);
      }
      g.fillStyle = 'rgba(0,0,0,.5)'; g.fillRect(0, 0, S, 16); g.fillRect(0, S - 16, S, 16);
      // 标签
      g.save();
      g.translate(S * 0.5, S * 0.5);
      g.fillStyle = danger ? '#e8c53a' : '#d7d7cf';
      g.fillRect(-96, -64, 192, 128);
      g.strokeStyle = danger ? '#1c1c1c' : '#6a6a60';
      g.lineWidth = 8; g.strokeRect(-96, -64, 192, 128);
      g.fillStyle = danger ? '#1c1c1c' : '#4a4a42';
      g.textAlign = 'center';
      g.font = 'bold 46px sans-serif';
      g.fillText(danger ? '危险' : '机油', 0, -4);
      g.font = 'bold 20px monospace';
      g.fillText(danger ? 'FLAMMABLE' : 'OIL 10W-40', 0, 34);
      g.restore();
      streaks(g, S, 14, true, '110,55,24', 200);
      speckle(g, S, 5000, 0.1, false);
      for (let i = 0; i < 30; i++) {
        g.strokeStyle = 'rgba(255,255,255,.08)';
        g.lineWidth = 1;
        const x = rnd() * S, y = rnd() * S;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 60, y + (rnd() - 0.5) * 20); g.stroke();
      }
    }, { anisotropy: 4, bump: true, bumpScale: 0.04, normal: true, normalStrength: 1.05 });
  }

  /* ---------- 标语牌 ---------- */
  function sign(text, sub) {
    return make('sign:' + text, 256, (g, S) => {
      g.fillStyle = '#171c20'; g.fillRect(0, 0, S, S);
      g.strokeStyle = '#e0b04a'; g.lineWidth = 10; g.strokeRect(10, 10, S - 20, S - 20);
      g.fillStyle = '#f0f3f4';
      g.textAlign = 'center';
      g.font = 'bold 48px monospace';
      g.fillText(text, S / 2, S * 0.46);
      g.fillStyle = '#e0b04a';
      g.font = 'bold 18px monospace';
      g.fillText(sub, S / 2, S * 0.64);
      g.fillStyle = 'rgba(224,176,74,.9)';
      for (let x = 26; x < S - 26; x += 28) g.fillRect(x, 24, 14, 8);
      speckle(g, S, 1200, 0.12, false);
    }, { anisotropy: 4 });
  }

  /* ---------- 特效贴图 ---------- */
  function softDot() {
    return make('softDot', 64, (g, S) => {
      const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
      gr.addColorStop(0, 'rgba(255,255,255,1)');
      gr.addColorStop(0.35, 'rgba(255,255,255,.85)');
      gr.addColorStop(0.7, 'rgba(255,255,255,.25)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, S, S);
    }, { srgb: false });
  }

  function glow() {
    return make('glow', 128, (g, S) => {
      const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
      gr.addColorStop(0, 'rgba(255,240,210,1)');
      gr.addColorStop(0.25, 'rgba(255,200,130,.65)');
      gr.addColorStop(0.6, 'rgba(255,140,60,.18)');
      gr.addColorStop(1, 'rgba(255,120,40,0)');
      g.fillStyle = gr; g.fillRect(0, 0, S, S);
    }, { srgb: false });
  }

  function muzzle() {
    return make('muzzle', 128, (g, S) => {
      const c = S / 2;
      g.clearRect(0, 0, S, S);
      g.save();
      g.translate(c, c);
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 7; i++) {
        g.rotate((Math.PI * 2) / 7 + rnd() * 0.25);
        const len = 26 + rnd() * 34;
        const w = 5 + rnd() * 7;
        const gr = g.createLinearGradient(0, 0, len, 0);
        gr.addColorStop(0, 'rgba(255,250,230,.95)');
        gr.addColorStop(0.4, 'rgba(255,200,110,.7)');
        gr.addColorStop(1, 'rgba(255,120,30,0)');
        g.fillStyle = gr;
        g.beginPath();
        g.moveTo(0, -w); g.lineTo(len, 0); g.lineTo(0, w); g.closePath();
        g.fill();
      }
      g.restore();
      const gr = g.createRadialGradient(c, c, 0, c, c, c * 0.62);
      gr.addColorStop(0, 'rgba(255,255,245,1)');
      gr.addColorStop(0.22, 'rgba(255,235,180,.95)');
      gr.addColorStop(0.5, 'rgba(255,160,70,.5)');
      gr.addColorStop(1, 'rgba(255,120,30,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, S, S);
    }, { srgb: false });
  }

  function bulletHole() {
    return make('bulletHole', 64, (g, S) => {
      const c = S / 2;
      g.clearRect(0, 0, S, S);
      g.strokeStyle = 'rgba(0,0,0,.55)';
      for (let i = 0; i < 7; i++) {
        const a = rnd() * Math.PI * 2;
        const len = 10 + rnd() * 16;
        g.lineWidth = 1 + rnd() * 1.5;
        g.beginPath();
        g.moveTo(c + Math.cos(a) * 5, c + Math.sin(a) * 5);
        g.lineTo(c + Math.cos(a + (rnd() - 0.5) * 0.5) * len, c + Math.sin(a + (rnd() - 0.5) * 0.5) * len);
        g.stroke();
      }
      const gr = g.createRadialGradient(c, c, 0, c, c, 14);
      gr.addColorStop(0, 'rgba(5,5,5,.98)');
      gr.addColorStop(0.45, 'rgba(20,18,15,.9)');
      gr.addColorStop(0.7, 'rgba(60,50,38,.5)');
      gr.addColorStop(1, 'rgba(60,50,38,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, S, S);
    }, { srgb: false });
  }

  function scorch() {
    return make('scorch', 128, (g, S) => {
      const c = S / 2;
      g.clearRect(0, 0, S, S);
      const gr = g.createRadialGradient(c, c, 0, c, c, c);
      gr.addColorStop(0, 'rgba(8,6,4,.85)');
      gr.addColorStop(0.4, 'rgba(15,10,6,.55)');
      gr.addColorStop(0.8, 'rgba(30,20,10,.12)');
      gr.addColorStop(1, 'rgba(30,20,10,0)');
      g.fillStyle = gr; g.fillRect(0, 0, S, S);
    }, { srgb: false });
  }

  return {
    floor, wall, concrete,
    container, containerSide, containerDoor, containerTop, crate, barrel, sign,
    softDot, glow, muzzle, bulletHole, scorch
  };
})();
