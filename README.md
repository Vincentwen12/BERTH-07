# 泊位七 · BERTH 07

一个浏览器里的 3D 射击游戏：单人波次生存 + 2–8 人联机死斗。接管夜间集装箱码头，用手里的 M4 和一支手枪撑到增援抵达，或者创建一个房间和朋友互相猎杀。
模型和音频已经内嵌进本地文件，单人模式双击打开即可离线玩；联机模式需要先启动游戏目录里自带的零依赖 Node 服务器。

## 运行

**单人模式最简单**：双击 [index.html](index.html)（推荐 Firefox / Chrome / Edge）。

如果浏览器限制本地文件，也可以在本目录执行：

```bash
python3 -m http.server 8000
# 打开 http://127.0.0.1:8000/index.html
```

> 注意：Python 静态服务器只能玩单人波次；联机必须使用下面的 `node server.js`。

点击「进入堆场」后鼠标会被锁定；按 **ESC** 释放鼠标并暂停。点击「继续」重新锁定。

## 联机对战（创建房间）

联机模式是 **2–8 人自由死斗**：先到 **10 杀**，或 5 分钟内击杀最多者获胜。阵亡 2.2 秒后自动重生；房主可在结算后再开一局。服务器只用 Node.js 内置模块实现，**不需要 npm install**。

1. 安装 Node.js 18+（如果本机还没有）。
2. 在游戏目录运行 `node server.js`；Windows 可直接双击 `start-online.bat`，Linux/macOS 可运行 `start-online.sh`。
3. 用浏览器打开服务器显示的地址，默认是 <http://localhost:8080/>。终端还会打印局域网地址（如 `http://192.168.x.x:8080/`）。
4. 点击「联机对战」→ 输入代号 →「创建房间」。
5. 把 **房间号** 或 **邀请链接** 发给朋友；朋友需要打开同一个服务器地址（只发房间号最稳妥，避免把 localhost 链接发出去）。
6. 至少 2 人加入后，房主点击「开始对战」。所有玩家随后各点一次「进入战场」，点击会锁定鼠标。
7. 阵亡等待重生；对局结束后，房主点「再来一局」，所有人重新点一次「进入战场」。

> **远程联机**：需要朋友能访问运行服务器的机器。同一局域网可以用终端打印的局域网地址；跨互联网需要把 `server.js` 和整个游戏目录部署到有公网 IP 的机器上，或者做端口转发。用 HTTPS 域名访问时，页面会自动改走 `wss://`，反向代理需要支持 WebSocket upgrade。默认端口被占用时可执行 `PORT=9000 node server.js`，然后打开对应端口。
>
> **用 localhost 打开时**，邀请链接只在房主本机有效；要发给远程朋友请改用终端打印的局域网/公网地址重新打开页面，或直接发 4 位房间号。
>
> 规则提示：自由死斗、无队伍；最多 8 人；开局后不能中途加入；不支持断线重连；2 人即可开局，少于 2 人房主无法开始。

![联机死斗](screenshot-pvp.png)

![房间大厅](screenshot-lobby.png)

## 操作

| 按键 | 作用 |
| --- | --- |
| W A S D（或方向键） | 移动 |
| 鼠标 | 瞄准 |
| 左键 | 开火 |
| 右键 | 机瞄（步枪准星收束、视野拉近、移动变慢） |
| R | 换弹（空仓换弹更慢） |
| 1 / 2 / 滚轮 | M4A1 卡宾枪 / P-9 手枪 |
| Shift | 冲刺（冲刺时不能开火） |
| 空格 | 跳跃 |
| C | 蹲下 / 起身 |
| ESC | 暂停 / 释放鼠标（联机暂停菜单里可「离开对局」） |

## 生存要点

- **爆头**：步枪爆头约 2.8 倍伤害，手枪约 3.2 倍。敌人头盔挡不住你的准星。
- **双手托枪的敌人**：步兵和机枪手会架枪瞄准、两连发/四连发点射、打空换弹；交火时会横移，挨打会换位。别再把他们当成站桩靶。
- **红色油桶会炸**：范围伤害并连锁引爆，能清场；离远点。
- **生命不会自动恢复**。医疗包（+40）和弹药箱（+30 / +10）由敌人掉落，走近自动拾取。
- **每波结束**：补给 +15 生命、+30 步枪弹、+10 手枪弹。
- 敌人从外围刷新，会沿流场绕开集装箱和掩体；重装兵从第 4 波开始出现。

## 画质

主菜单 / 暂停 →「设置」：

- **自动**：按 CPU/内存/软件渲染自动选低或中；帧率不足时自动降级。
- **低**：0.8× 渲染分辨率、512 阴影贴图、5 个同屏敌人、1 盏路灯点光源。
- **中**：1× 分辨率、1024 阴影贴图、6 个同屏敌人、2 盏路灯。
- **高**：最高 1.5× 分辨率、2048 阴影贴图、8 个同屏敌人。

低画质仍保留实时阴影、枪灯、粒子、雨、爆炸和全部玩法。界面右上角有 FPS。

## 这一版改了什么（针对“AI 味”和真实感）

- 新增 **2–8 人联机死斗**：零依赖 Node 房间服务器 + 浏览器原生 WebSocket；创建/加入房间、房主开始、阵亡重生、击杀/死亡计分、结算和再来一局。远程玩家复用 KolosStudios 士兵模型，带头顶姓名与血条。
- 场景从“橙色落日 + 光滑地面”改成冷色夜班码头：雨、湿冷空气、龙门吊、探照灯、手电；地面、墙面、混凝土、木箱都加了法线/凹凸贴图，并新增冷色补光，让夜里的材质细节能看出来。
- 集装箱重做：长侧面、端门、箱顶分别出图，波纹板/门锁/锈迹/漆面磨损全部带法线贴图；又加了真实几何的立柱、上下横梁、角件和门锁杆。不再是一块贴了条纹的平滑长方体。
- 第一人称手臂是直接从下载的 **KolosStudios Soldier** 模型上裁出来的真实手臂，和同一模型的 M4 一起保持双手持枪姿态；之前用方块拼的手套和袖子已删除。
- 步兵和机枪手换成 **KolosStudios 的双手持枪士兵**，绑定了走路迈腿和瞄准时的轻微呼吸；突击手使用 Quaternius **SWAT** 的奔跑/死亡动画。
- 枪声、手枪声、脚步和爆头提示使用 **CC0 实录采样**（qubodup、DarkShroom、EricsSoundschmiede、sqeeeek 等），枪声再叠加合成的低频冲击和户外回声；扳机、换弹、无线电等仍是 WebAudio 实时合成。
- 敌人被击中会中断瞄准并换位，交火中持续横移；你露头太久会被交叉火力压制。

## 素材与致谢

### 3D 模型（Poly Pizza / Quaternius / KolosStudios）

- **SWAT** — Quaternius，CC0 — <https://poly.pizza/m/Btfn3G5Xv4>
- **Assault Rifle（M4）** — Quaternius，CC0 — <https://poly.pizza/m/Bgvuu4CUMV>（仍随包内嵌，作为备用武器资产）
- **Soldier** — KolosStudios，**CC-BY 3.0** — <https://poly.pizza/m/XT8jgwSesV>
  - 本作对模型做了尺寸归一化、材质压光、阵营着色和程序化腿部动画，并把它的手臂和 M4 裁出来用作第一人称视图。原始模型版权归 KolosStudios 所有，按 CC-BY 3.0 署名。
- 模型以 base64 形式内嵌在 `assets/models/*.js` 中，离线也能用。`assets/models/*.glb` 保留原始文件以便查验。

### 音效（CC0）

- `M4A1 Rifle Shot 10` — qubodup — Freesound #854231
- `M9_noisegate-17.80.wav` — DarkShroom — Freesound #645317
- `footstep_concrete_walking_running…` — EricsSoundschmiede — Freesound #476697
- `FPS Footsteps Loop` / `Dry Footsteps Loop` — qubodup — Freesound #816019 / #816017
- `sqeeeek_bell_ting2.wav` — sqeeeek — Freesound #237105
- 采集渠道与授权清单：<https://github.com/paddione/bachelorprojekt/blob/main/assets/audio/CREDITS.md>（全部 CC0）。
- 其余枪声尾音、机械声、无线电、环境雨声与风声为 WebAudio 实时合成。

### 引擎

- Three.js r159（MIT），本地打包了 `GLTFLoader` 与 `SkeletonUtils`，见 `lib/three.bundle.js`。
- 联机服务器和 WebSocket 协议由本项目自带的 `server.js` 实现，没有第三方依赖；客户端使用浏览器原生 WebSocket。

## 已知限制

- 浏览器里的低多边形实时渲染，不是 3A 写实画面；低配电脑无法承受高模和重后处理。
- 步兵/机枪手的走路由骨架迈腿程序驱动，不是逐帧动作捕捉；突击手才用完整烘焙动画。
- 第一人称手臂是角色模型的裁切静态姿态，没有独立的换弹/检视手臂动画；P-9 仍是程序化建模。
- 联机必须运行 `node server.js` 并通过服务器地址打开；直接双击 `index.html`（file://）只能玩单人模式。
- 联机目前是自由死斗，没有队伍、匹配、中途加入和断线重连；开局后新玩家需要等下一局或新建房间。
- 联机时移动和命中由客户端上报，服务器负责血量/击杀/计时等结果判定；没有做反作弊，适合朋友间休闲对局，不适合公开竞技。
- 单机 PVE 仍不支持触屏。

## 文件结构

```
3d-shooter/
├─ index.html
├─ server.js
├─ start-online.sh / start-online.bat
├─ css/style.css
├─ js/
│  ├─ util.js / audio.js / textures.js
│  ├─ world.js / effects.js / enemy.js / game.js / online.js
├─ lib/three.bundle.js
├─ assets/
│  ├─ models/  (soldier.js / swat.js / m4.js 及原始 .glb)
│  ├─ sounds.js
├─ screenshot.png / screenshot-pvp.png / screenshot-lobby.png / screenshot-entry.png
├─ screenshot-container.png / screenshot-container-door.png
└─ README.md
```

## 调试模式

- `?test=1`：自动瞄准 + 无敌，快速验证关卡。
- `?test=1&frames=600&showframe=1`：同步模拟 10 秒后冻结一帧，用于无头截图。
- `?showframe=1`：把 WebGL 首帧转成图片覆盖显示。
- 控制台可用 `window.__game`、`__game.debug.*` 修改状态。
