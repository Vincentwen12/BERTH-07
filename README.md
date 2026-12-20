# 泊位七 · BERTH 07

一个浏览器里的 3D 射击游戏：单人波次生存 + 2–8 人联机死斗。接管夜间集装箱码头，用手里的 M4、P-9 和 M870 霰弹枪撑到增援抵达，或者创建一个房间和朋友互相猎杀。
模型和音频已经内嵌进本地文件，单人模式双击打开即可离线玩；联机模式需要先启动游戏目录里自带的零依赖 Node 服务器。

## 运行

**完整启动（单人 + 联机服务器）**：在游戏目录执行：

```bash
npm start
# 然后打开 http://localhost:8080/
```

`npm start` 等价于 `node server.js`，**不需要先执行 `npm install`**（没有第三方依赖），只需要 Node.js 18+。端口被占用时可用 `PORT=9000 npm start`。

**单人离线最简单**：双击 [index.html](index.html)（推荐 Firefox / Chrome / Edge）。如果浏览器限制本地文件，也可以用 `python3 -m http.server 8000`，但静态服务器只能玩单人波次。

> 需要联机时必须使用 `npm start`（或 `node server.js` / `start-online.bat` / `start-online.sh`）。

### 部署到 Pxxl

联机不能部署成 Pxxl 的 **Static App**：那只会发布静态文件，不会运行 `server.js`，浏览器就会提示“与服务器的连接已断开”。

把 Pxxl 项目的目标类型改为 **Web Service**（或新建一个 Web Service 项目绑定同一个仓库）。仓库根目录已带 `pxxl.toml`，会使用 Node / `npm start` / 端口 8080；重新部署后网页和 WebSocket `/ws` 都由同一个服务提供。Pxxl 代理支持 WebSocket，不需要额外配置。

点击「进入堆场」后鼠标会被锁定；按 **ESC** 释放鼠标并暂停。点击「继续」重新锁定。

## 联机对战（创建房间）

联机模式是 **2–8 人自由死斗**：先到 **10 杀**，或 5 分钟内击杀最多者获胜。阵亡 2.2 秒后自动重生；房主可在结算后再开一局。服务器只用 Node.js 内置模块实现，**不需要 npm install**。

1. 安装 Node.js 18+（如果本机还没有）。
2. 在游戏目录运行 `npm start`（等价于 `node server.js`）；Windows 也可以双击 `start-online.bat`，Linux/macOS 可以运行 `start-online.sh`。
3. 用浏览器打开服务器显示的地址，默认是 <http://localhost:8080/>。终端还会打印局域网地址（如 `http://192.168.x.x:8080/`）。
4. 点击「联机对战」→ 输入代号 →「创建房间」。
5. 把 **房间号** 或 **邀请链接** 发给朋友；朋友需要打开同一个服务器地址（只发房间号最稳妥，避免把 localhost 链接发出去）。
6. 至少 2 人加入后，房主点击「开始对战」。所有玩家随后各点一次「进入战场」，点击会锁定鼠标。
7. 阵亡等待重生；对局结束后，房主点「再来一局」，所有人重新点一次「进入战场」。

> **远程联机**：需要朋友能访问运行服务器的机器。同一局域网可以用终端打印的局域网地址；跨互联网需要把 `server.js` 和整个游戏目录部署到有公网 IP 的机器上，或者做端口转发。用 HTTPS 域名访问时，页面会自动改走 `wss://`，反向代理需要支持 WebSocket upgrade。默认端口被占用时可执行 `PORT=9000 npm start`（Windows PowerShell：`$env:PORT=9000; npm start`），然后打开对应端口。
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
| 右键 | 机瞄（准星收束、视野拉近、移动变慢；M870 机瞄保留准星） |
| R | 换弹（空仓换弹更慢） |
| 1 / 2 / 3 / 滚轮 | M4A1 卡宾枪 / P-9 手枪 / M870 霰弹枪（3 与 M870 仅单机；联机只用前两把） |
| Shift | 冲刺（冲刺时不能开火） |
| 空格 | 跳跃 |
| C | 蹲下 / 起身 |
| ESC | 暂停 / 释放鼠标（联机暂停菜单里可「离开对局」） |

## 生存要点

- **爆头**：步枪爆头约 2.8 倍伤害，手枪约 3.2 倍。敌人头盔挡不住你的准星。
- **双手托枪的敌人**：步兵和机枪手会架枪瞄准、两连发/四连发点射、打空换弹；交火时会横移，挨打会换位。别再把他们当成站桩靶。
- **红色油桶会炸**：范围伤害并连锁引爆，能清场；离远点。
- **生命不会自动恢复**。医疗包（+40）和弹药箱（+30 / +10）由敌人掉落，走近自动拾取。
- **每波结束**：补给 +15 生命、+30 步枪弹、+10 手枪弹；单机还会 +12 霰弹。
- **连杀**：4.2 秒内连续击杀会累积连杀等级。2 连杀起 HUD 会出现连杀提示；3 连杀启动“肾上腺素”（移动 +8%、换弹提速 15%）；每 5 连杀回复 8 生命并给所有武器 +8 备弹。
- **狙击手**：第 3 波起可能随队出现。他开枪前会亮起红色激光，瞄准时间较长，看到红线就要移动或找掩体。
- **M870 霰弹枪**：单机专属，按 `3` 切换；每发 8 颗霰弹，近距离清场极强，机瞄时保留准星辅助。联机仍只用步枪和手枪。
- 敌人从外围刷新，会沿流场绕开集装箱和掩体；狙击手从第 3 波开始出现，重装兵从第 4 波开始出现。

## 画质

主菜单 / 暂停 →「设置」：

- **自动**：按 CPU/内存/软件渲染自动选低或中；帧率不足时自动降级。
- **低**：0.8× 渲染分辨率、512 阴影贴图、5 个同屏敌人、1 盏路灯点光源。
- **中**：1× 分辨率、1024 阴影贴图、6 个同屏敌人、2 盏路灯。
- **高**：最高 1.5× 分辨率、2048 阴影贴图、8 个同屏敌人。

低画质仍保留实时阴影、枪灯、粒子、雨、爆炸和全部玩法。界面右上角有 FPS。

启动优化：脚本全部使用 `defer`，主菜单先绘制；`assets/sounds.js` 不再阻塞首屏，会在菜单出现后由后台动态加载，点击“进入堆场”之前通常已经就绪。

## 本次升级：战术狂潮

- **新武器 M870 泵动霰弹枪**：单机专属，按 `3` 切换；每发 8 颗独立弹丸，带近距离衰减、较大散布、强后座、泵动护木动画、两段泵动声和更大的枪口焰。对付冲脸的突击手和成群步兵非常解压。
- **连杀与肾上腺素**：4.2 秒连杀窗口、HUD 连杀标题（双杀/三杀/五连杀/无人能挡等）和剩余时间条。3 连杀起获得移动与换弹加成，5 连杀奖励生命和全武器备弹。联机死亡会清零连杀，HUD 也会显示连杀，但不会触发单机奖励。
- **新敌人：狙击手**：第 3 波起加入波次，保持中远距离，单发高伤害、低射速；瞄准阶段用明显的红色激光预警，被打中会中断瞄准。狙击枪声与普通敌人不同。
- **雷暴闪电**：夜间码头会随机出现闪电和延迟雷声，闪电会短暂照亮天空、雾、环境光和箱体，同时有分叉闪电几何体。
- **氛围升级**：叠加动态电影颗粒（纯 CSS 噪声，不增加请求）；霰弹枪、狙击手、连杀都有独立反馈；`hitmarker`/音效/后座共同强化命中和击杀的手感。
- **npm 启动**：新增 `package.json` 和 `npm start` 脚本（等价于 `node server.js`），仍然零依赖、无需 `npm install`；服务器同时提供网页和 WebSocket 联机。
- **性能取舍**：新内容没有下载或内嵌任何外部模型/图片，全部使用现有模型、程序化几何与 WebAudio 采样；首屏反而更轻了。
- **联机兼容**：服务端协议未改，步枪/手枪、房间、计分、复活逻辑保持原样；M870 与狙击手只出现在单人模式。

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
- 第一人称只有 M4 使用角色模型的裁切手臂；P-9 和 M870 是程序化视图模型，M870 有泵动后座动画，但仍没有逐帧换弹/检视手臂动画。
- 联机必须运行 `npm start`（或 `node server.js`）并通过服务器地址打开；直接双击 `index.html`（file://）只能玩单人模式。
- 联机目前是自由死斗，没有队伍、匹配、中途加入和断线重连；开局后新玩家需要等下一局或新建房间。联机武器仍只有 M4A1 和 P-9；M870 与狙击手为单机内容，联机只保留连杀 HUD，不提供肾上腺素/回血奖励。
- 联机时移动和命中由客户端上报，服务器负责血量/击杀/计时等结果判定；没有做反作弊，适合朋友间休闲对局，不适合公开竞技。
- 单机 PVE 仍不支持触屏。

## 文件结构

```
3d-shooter/
├─ index.html
├─ server.js
├─ package.json
├─ pxxl.toml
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
- `__game.debug.spawnEnemy('sniper')`：立即生成一名狙击手（需要先在单人模式中开局）。
- `__game.debug.registerKill(true, 100)` / `__game.debug.resetCombo()`：手动测试连杀系统。
- `__game.debug.lightning()`：立即触发一次闪电和雷声。
