# v1.1 · 个人主页小工具版：范围修订、Monet 取色与 MD3/MD3E 组件实测

> 2026-12-22 · 产品经理补充修订  
> **本文件生效后，优先于 v1.0 的商业/团队范围。** 01–05 仍然保留，作为通用调研和完整产品版参考；凡是账号、工作台、协作、付费、运营等范围，一律不进入本版。  
> **v1.2 补记**：[07-取色模型修正与现有工具调研.md](./07-取色模型修正与现有工具调研.md) 修正了本文第 2–3 节里「先上传一张参考图、取色一次」的单向流程：Monet 应当是**多图源、随时可重选、可快照的主题层**；并补做 59 个够不够与相邻竞品（M3E Canvas、Material Theme Builder）的判断。

## 0. 一分钟结论

1. **形态变了**：这是一个挂在个人主页下的静态小工具，不需要账号、后端、协作、工作台或商业化。一个人的浏览器里完成「打开 → 改一点 → 导出」就够了。
2. **核心价值可以更聚焦**：把「画布中任意图片可随时作 Monet 色源 → 取色并给出色调建议 → 一键把这套色应用到你的小画板 → 导出 PNG」做成主流程（v1.2 修正：不是一次性上传步骤）。比通用模板站小，但比普通画板更有记忆点。
3. **组件数量（可安装的 npm latest 2.5.0，2026-12-22 实测）**：稳定 MD3 **43** 个自定义元素标签 + Expressive Labs `labs/gb` **16** 个标签 = **59** 个官方标签；另有 11 个更早的 Labs 实验标签，不建议纳入。**GitHub main / nightly 里还有 12 个尚未进入 latest 的 lab 标签**，到时候是 43 + 28 = **71** 个。这些是标签数（含变体和辅助元素），不等于 59 种完全不同的控件。详见第 5 节与 [component-inventory.csv](./assets/component-inventory.csv)。
4. **能混，但要分两层看**：代码层它们同属 `@material/web`，标签不冲突、同为 Lit、颜色和形状 token 可以共用；但「npm latest 的 16 个 Expressive 控件 + 43 个 M3 baseline」不是官方说的「完整 Expressive 组件套件」。视觉上，颜色可以统一，**字体角色、密度、动效和缺少的组件族**会让整体更像「同一个色板的 M3 baseline + Expressive 点缀」，除非专门对齐（见第 6 节）。
5. **Monet 取色可行，且最适合本机做**：官方 Material Color Utilities（`@material/material-color-utilities@0.4.0`，Apache-2.0）就有从图片量化、评分、得出种子色、生成 MD3 色板的算法；不需要服务器，不需要 AI 生图。

---

## 1. 范围怎么改：从「产品」到「主页小工具」

| 维度 | v1.0 的假设（已存档） | **v1.1 个人版** |
|---|---|---|
| 使用场景 | 对外提供的在线设计产品 | 个人主页下的一个好玩的小工具，自己用、朋友偶尔试 |
| 商业 | 订阅、团队、计费、增长指标 | **完全没有商业目标**；不谈定价、不追 KPI、不做增长埋点 |
| 账号 | 邮箱登录、工作台、我的设计 | **无账号、无登录、无后台**；打开就能用 |
| 数据 | 云端保存、版本、权限 | **本机浏览器保存**（IndexedDB/localStorage），最多一份或少数几份草稿；可导出 JSON 备份 |
| 协作 | 分享链接、评论、实时协作 | **全部不做**；分享就是导出的 PNG 或链接本页 |
| 组织 | 工作台、模板中心、多项目列表 | 不需要 dashboard；个人主页上的一张入口卡 + 一个独立工具页 |
| 入口 | 官网、SEO 模板页、定价页 | 在个人主页放一个「MD3 小画板」入口卡，点击进 `/tools/md3`（全屏单页工具） |
| 主流程 | 模板优先 → 改字 → 换主题 → 导出 | **图片/灵感图 → Monet 取色与色调建议 → 一键套色 → 改字 → 导出** |
| 首版模板 | 24 套精审模板 | 只留 3–6 个能体现取色的起始构图（也可以先无模板，用预设画板） |
| 工程 | 前端 + 后端 + 账号 + 支付 | **纯前端静态站**；可部署到 GitHub Pages/Cloudflare Pages/Vercel，零运维 |

**一句话重新定义**：

> **M3E 小画板：给个人主页的一个 MD3 取色小玩具。丢一张图进去，Monet 从图里取色，给你几组「更像 Material」的色调建议；选一个，就在小画板上做一张自己的卡片并导出。**

### 1.1 明确不做（本版）

- 账号、登录、工作台、云同步、多人协作、评论、通知。
- 付费、套餐、配额、计费、团队/企业、模板市场、运营后台。
- 实时协作、复杂版本历史、权限管理、审批。
- 通用的大型设计工具（网页原型、开发者交付、视频、白板、文档）。
- AI 生图/滤镜——Monet 是**取色/配色算法**，不是风格迁移；不要把两件事混起来。

---

## 2. 新核心体验：Monet 取色应该成为「第一屏」

### 2.1 主线

```text
个人主页 ─ 入口卡「MD3 小画板 · 从一张图开始」
   │ 点击
   ▼
/tools/md3 （纯前端，无登录）
   1. 丢进一张图 / 粘贴截图 / 选一张内置示例
   2. Monet 在本机分析：取 3–5 个种子色 + 3 种左右的色调方案 + 亮/暗
   3. 选一个方案 → 画板上的背景/文字/形状按 MD3 角色一起换色
   4. 改自己的标题/文字（可选换图）
   5. 导出 PNG（可选：存草稿在浏览器本地）
```

**为什么这次先做取色而不是先做模板**：模板站解决「不知道做什么」；小工具只有几秒钟的注意力，必须有一个**立刻有回报**的瞬间——「这张图把颜色变成了我的主题」。取色正好是 MD3「动态色彩（Dynamic Color）/ Monet」最有辨识度的部分，也天然属于个人表达，而不是商业内容生产。

### 2.2 用户看到的「色调建议」应该是什么

不要只丢一个主色 hex。对个人小工具，建议用「色板卡」形式展示：

- **种子建议**：从图里挑出来的 3–5 个「适合生成主题」的颜色（不是简单出现次数最多的颜色）。每张卡：色块 + hex + 一句短评（如「偏冷的蓝」「高饱和的橙」）。
- **色调方案**（选一个种子后）：推荐 3 张卡，每张显示 `primary` / `secondary` / `tertiary` / `surface` 四个色块和中文标签：
  - **Expressive（主推）**：`SchemeExpressive`，更跳、更有个性；
  - **标准 Material You**：`SchemeTonalSpot`，更稳的默认 M3 动态主题；
  - **贴近原图**：`SchemeContent`（或 `SchemeFidelity`），尽量保留图片的色相气质；
  - 可选的「更鲜艳」`SchemeVibrant`、「中性/单色」`SchemeNeutral` / `SchemeMonochrome` 放在「更多」里。
- 每套方案给**亮色/暗色切换**；默认跟用户上次选择或 `prefers-color-scheme`。
- 选「应用」时用一句话说明：「将更新 12 个图层 · 撤销一次可还原」。应用后出现小 snackbar：`Monet 主题已应用 · 来自你的图片 · 撤销`。

中文标签是我们给用户起的名字，不是 Material 官方中文术语；实现时标签和底层 `Scheme*` 类保持一一对应即可。

---

## 3. Monet 取色/色调建议：能否实现？能，而且可以完全本机、无后端

### 3.1 依据与库

- Material Design 3 官方说：动态颜色从壁纸或图片中取源色，通过 **quantization**（量化）选出一个 source color；这套算法由 **Material Color Utilities（MCU）** 提供。[S03]
- 官方仓库的 [Color Extraction 说明](https://github.com/material-foundation/material-color-utilities/blob/main/concepts/color_extraction.md) 给出的步骤是：quantize → score → 用排好序的种子色生成 scheme 候选 → 用户选 → 生成 tonal palettes → 映射 Material color roles → 应用 token。这正好就是本工具第 2 步的规格。[S43]
- npm 包：`@material/material-color-utilities@0.4.0`，Apache-2.0，TypeScript 源码，导出 `QuantizerCelebi`、`Score`、`Hct`、`SchemeExpressive`、`SchemeTonalSpot`、`SchemeContent`、`SchemeVibrant`、`SchemeMonochrome`、`MaterialDynamicColors`、`sourceColorFromImage` 等。[S44][S45]

### 3.2 最小可行管线（给实现的规格）

1. **输入图片**：拖拽/选择本地图片（PNG/JPEG/WebP）。也可以把画布里已经放的一张图作为参考；先验证「上传一张图」就够了。
2. **在本机预处理**：`createImageBitmap(file, { imageOrientation: 'from-image' })`（或降级到 `<img>` + canvas）→ 缩到长边约 256–512 px → 画到离屏 canvas → `getImageData`。**不上传服务器**。
3. **量化**：透明像素去掉；`QuantizerCelebi.quantize(pixels, 128)`，得到「颜色 → 像素数」的 Map。
4. **评分**：`Score.score(result, { desired: 5 })`，得到最多 5 个适合当主题种子的 ARGB。这一步会过滤掉灰扑扑/太少的颜色，并奖励色相分布与合适彩度。
5. **每个种子生成主题**：转 `Hct.fromInt(argb)`，分别用 `SchemeExpressive` / `SchemeTonalSpot` / `SchemeContent`（`isDark=false/true`, contrastLevel=0）生成亮/暗两套。用 `MaterialDynamicColors` 取出角色：`primary`、`onPrimary`、`primaryContainer`、`onPrimaryContainer`、`secondary`、`tertiary`、`surface`、`surfaceContainer`、`onSurface`、`outline` 等。
6. **展示建议**：种子卡 + 3 个方案卡（见 2.2）。用户点选 → 将角色写成 CSS 自定义属性（`--md-sys-color-*`），同时把画板的对象样式绑定到角色。
7. **对比度检查**：对文字/背景组合做 WCAG 对比度（小字 4.5:1、大字 3:1），只用一对匹配的角色通常安全；用户若手动改色，显示提示，但别阻止他导出（这是个人玩具，不是审核系统）。[S04][S06]
8. **兜底**：纯黑/纯白/灰图没有合适彩度时，要有 fallback seed（比如默认紫 `#6750A4` 或用户上次用的颜色）；显示「这张图颜色比较安静，给你中性方案」。

### 3.3 关键取舍（PM 版）

| 问题 | 建议 |
|---|---|
| 用 AI 模型做吗？ | **不用。** MCU 是确定性的色彩算法，快、可解释、离线、免费、没有幻觉。 |
| 只取一个主色够吗？ | 不够。**给 3–5 个种子 + 3 个方案**才有「被建议」的感觉；只给 hex 会让用户自己配，失去产品价值。 |
| 图片要传服务器吗？ | 不。**全在本机**，既省后端，又是隐私卖点（个人工具尤其重要）。 |
| 图片很大怎么办？ | 先用 createImageBitmap 降采样到 256–512 px；量化在 Web Worker 里跑，避免卡界面。 |
| 能顺便给「审美建议」吗？ | 建议只做**有依据的色彩建议**：亮/暗、对比度、角色、主辅色和「为什么推荐」。不要输出玄学评分或假装 AI 的文案。 |
| 怎么让配色更「MD3 灵魂」？ | 重点不是换几个 hex，而是**一次换整套 color roles**：背景→surface；标题→onSurface；主按钮→primary/onPrimary；容器→primaryContainer。 |

### 3.4 验收（个人工具版）

- 上传一张彩色照片，3 秒内能得到 ≥3 个明显不同的种子候选和 3 套主题；点击「应用」后画布主色/容器/文字一起变；「撤销」一次恢复。
- 无网络时依旧可用（字体/库已打包）；图片不发送任何网络请求（DevTools Network 可验证）。
- 纯灰/过曝/全透明图片不崩溃，给出中性/默认结果。
- 用户点「换一张图」时，旧主题不会被静默替换：取消即保留当前主题。

---

## 4. 个人版页面：取消工作台，只留「主页入口卡 + 单页画板」

### 4.1 个人主页上的入口卡（唯一的新页面元素）

```text
┌──────────────────────────────────────────────────────────┐
│  MD3 小画板                                              │
│  [色彩斑斓的小画板缩略图]  丢一张图，取出 Material 的色   │
│                             做一个自己的卡片。            │
│                             [ 打开小画板  → ]            │
└──────────────────────────────────────────────────────────┘
```

- 用一小块 `aside` / `section` 嵌入主页即可；不需要 iframe，直接链接到 `/tools/md3` 新页面更简单、性能更好。
- 卡片上不用登录、不要弹窗；最多写一句「图片只在你的浏览器里处理」。
- 缩略图建议用一张已经用 Monet 主题做出来的示例成品；这是最直观的说明。

### 4.2 `/tools/md3` 的单页布局

```text
┌────────────────────────────────────────────────────────────────────────┐
│ M3E 小画板  ·  已保存在本机   ↶ ↷              [重置]      [导出 PNG] │
├───────────────┬─────────────────────────────────┬──────────────────────┤
│ 图源 / 色调   │                                 │ 选中对象属性          │
│ [上传参考图]  │           画布 / 画板            │ 文字 / 填充 / 描边    │
│ 种子 1 2 3 4 5 │       小工具条：选择 文字 形状   │ 字号 / 颜色角色       │
│ 色调方案 A/B/C │            图片 撤销…             │ MD3 对比度提示        │
│ 亮 / 暗       │                                 │                      │
│ 模板（少量）  │                                 │                      │
│ 图层（简列表）│                                 │                      │
├───────────────┴─────────────────────────────────┴──────────────────────┤
│ 已保存 14:32 · 1080×1080 · 64%   （底部小状态条，可并入顶栏）          │
└────────────────────────────────────────────────────────────────────────┘
```

- **顶栏**：只有标题、保存状态、撤销/重做、重置、导出。**没有头像、分享、评论、套餐**。
- **左栏（280–304 px）**：第一优先是「图源 / 色调」：上传/拖动图、种子候选、色调建议、亮暗。把模板和图层放进「更多」，不要抢首屏。
- **中栏**：画布 + 最少工具条（选择、文字、矩形/椭圆、图片）。可以只有 1 个画板，不做多画板切换。
- **右栏（300 px）**：选中对象属性（字体、字号、颜色角色、填充、透明度）。无选中时显示「画板」和当前主题。
- **响应式**：最少在 ~1000–1200 px 桌面宽度上完整编辑；<840 px 显示只读预览 + 下载即可。手机端不投入。
- **本地保存**：没有「保存」按钮也可以——顶栏显示「已保存在本机」。草稿只留在当前浏览器；提供「导出草稿 JSON」作为备份（可选）。

### 4.3 个人版 P0（就这些，不做大而全）

| 模块 | 只保留的 P0 内容 |
|---|---|
| 入口 | 个人主页的一张入口卡；直达 `/tools/md3` |
| 画板 | 单画板；预设 1080×1080 / 1080×1350 / 1600×900 / 自定义；画布拖动缩放 |
| 基础编辑 | 添加文字、矩形/圆形、图片；选择、移动、缩放；删除/复制；z-order；简单图层列表；撤销/重做 ≥50 步 |
| 文字 | 字体（含中文可用字体/回退）、字号、字重、行高、颜色、对齐；够用即可，不做富文本分段 |
| 图片 | 本地图片置入、等比缩放/裁剪填充（简单版）、替换、透明度；不承诺自动抠图 |
| 颜色绑定 | 背景、文字、形状可绑定 MD3 color role（primary / onSurface / surfaceContainer 等）；也允许自定义 hex（标记为自定义） |
| **Monet** | **上传参考图 → 3–5 个种子 → 3 个色调方案 → 亮/暗 → 应用整套角色 → 对比度提示 → 撤销** |
| 本地 | IndexedDB/localStorage 自动保存；刷新恢复；导出 PNG（1×/2×）；清除草稿 |
| 安全 | 所有处理本机；不上传图片；依赖固定版本、许可证声明 |

### 4.4 P1（有空再加）与不做

- **P1**：3–6 个预设构图/小模板；内置示例图；Material Symbols 图标选择；全局主题切换；文字预设角色；键盘快捷键；导出草稿 JSON；暗色工具界面；简单 hover/选中动效。
- **不做**：账号、登录、云端、协作、评论、分享权限、计费、团队、模板市场、批量导出、多画板、PDF/SVG、真实多人、复杂文字排版、自动抠图、AI 生图、生成视频/动画。

---

## 5. MD3 + MD3E 到底多少个：本地安装审计（2026-12-22）

**口径**：统计真正的 custom element 标签名（通过官方包的 `customElements.define` 和 `@customElement` 装饰器扫描）。「标签数」包含变体与辅助元素（例如 `md-elevation`、`md-focus-ring`、`md-ripple`），不是「唯一控件类型数」。

| 通道 | 稳定 M3 `md-*` | Expressive `md-gb-*` | 其他 Labs（旧 labs / ARIA） | **MD3 + MD3E 小计** | 全部标签 |
|---|---:|---:|---:|---:|---:|
| **npm latest：`@material/web@2.5.0`（推荐该小工具使用）** | **43** | **16** | 11 | **59** | 70 |
| **npm nightly / GitHub main：`2.5.1-nightly.86a9ab8.0`（同一提交）** | **43** | **28** | 21（11 旧 + 10 个 `md-aria-*`） | **71** | 92 |

**读法**：

1. **npm 能直接安装的最新版是 2.5.0。** 它带 43 个稳定 M3 标签 + 16 个 Expressive `labs/gb` 标签 = 59 个。不是 43 + 30 = 73：`main` 上的 `all.ts` 有 30 个 import，但其中包含工具/样式入口，实际 custom element 是 28 个；且这 28 个还没全部发到 2.5.0。
2. **2.5.0 的 16 个 `md-gb-*`**：badge、button、card、checkbox、divider、fab、icon、icon-button、list、list-item、menu、menu-group、menu-item、radio、split-button、switch。
3. **nightly/main 比 2.5.0 多 12 个 `md-gb-*`**：app-bar、button-group、chip、nav-bar、nav-bar-item、nav-rail、nav-rail-item、slider、snackbar、tab、tabs、toolbar。它们仍在动、没有进入最新稳定发布；对一个个人玩具可以尝试，但要 **pin exact version** 并当消耗品。
4. **不要混入另一种计数**：另外 11 个旧 labs（card、navigation bar、segmented button 等）和最晚 main 的 10 个 `md-aria-*` 是实验/ARIA 原语，不是本次说的 MD3/MD3E 组件。完整逐条清单：[component-inventory.csv](./assets/component-inventory.csv)（92 行，自行筛选列）。
5. **稳定 43 标签的概念结构**：按钮 5 个变体、图标按钮 4、FAB 2、Chips 5、文本框 2、Field 2、Select 3、Tabs 3、Menu 3、List 2、Progress 2，以及 checkbox / dialog / divider / icon / radio / slider / switch 各 1，再加 3 个辅助（elevation / focus-ring / ripple）。按功能族粗分约 **18 个 UI 族 + 3 个辅助原语**——不是 43 种按钮。
6. **Expressive 16 标签的概念结构**：约 13 族——badge、button、card、checkbox、divider、fab、icon、icon-button、list、menu、radio、split-button、switch。注意：slider 在 2.5.0 的 `labs/gb` 里**没有**，要到 nightly/main 才有；不要把 nightly 的 28 个标签当成现在就能装到的数量。main 再加 12 标签后约 22 族。

### 5.1 对「小画板」该选哪一套？

**推荐：npm latest 2.5.0 stable 43 + gb 16，固定在 2.5.0；不追 nightly。** 对个人工具的收益/风险最好：

- 用官方 gb 控件：`md-gb-button`、`md-gb-icon-button`、`md-gb-fab`、`md-gb-card`、`md-gb-list/item`、`md-gb-menu/item`、`md-gb-divider`、`md-gb-switch`/`checkbox`/`radio`、`md-gb-badge`；
- 用官方 stable 补缺：`md-outlined-text-field`、`md-outlined-select`、`md-dialog`、`md-linear-progress`、`md-filter-chip` 等；
- 顶栏/工具条/简单侧栏：**自己用语义 HTML + CSS token 写**（不要为了这几个壳去接 nightly；官方没有稳定 top app bar/nav rail）。
- 如果有一天你真的很想要 `md-gb-toolbar` / `md-gb-app-bar` / `md-gb-chip` / `md-gb-tabs`：把 nightly 当可丢弃的实验，固定日期版本，并接受随时可能改 API 的代价。

---

## 6. 兼容吗？视觉一致吗？——实测结论与混用配方

### 6.1 代码/运行时：可以同页共存

- 两者都在同一个官方包 `@material/web` 中，同一个版本里；都是 Lit 的自定义元素；标签前缀不同（`md-*` vs `md-gb-*`），**没有任何标签冲突**。
- 颜色(role)、形状、动效缓动、基础字体等 token 的命名体系大体共用：`--md-sys-color-*`、`--md-sys-shape-*`、`--md-ref-typeface-*` 等。用同一套根变量，两边会一起变色。
- **Expressive 需要额外加载系统样式表**：官方 demo 用 `labs/gb/styles/m3.cssresult.js` + `adoptStyles(document, [m3Styles])`；它会写入默认色板、形状、字体和字阶。不是 import 了组件就自动有完整主题。
- **构建坑（我实测的）**：原样用 Vite 8.4.5 打包 `@material/web@2.5.0` 的 `md-gb-button` 会报错（`MISSING_EXPORT: default is not exported by button.css`）。因为 `labs/gb` 的 npm 产物里使用了原生 CSS module import：`import styles from './button.css' with { type: 'css' }`；vanilla Vite 不把 CSS 文件当默认导出 CSSStyleSheet。官方 demo 走的是它自己的构建管线。
  - 实测：加一个 10 行的 Vite pre-resolve 插件，把 `labs/gb` 下的 `.css` import 改指向同目录现成的 `.cssresult.js` 后，stable + gb 混合构建通过；样例（filled-button、outlined-text-field、gb-button、gb-icon-button、gb-icon）产物约 155 KB / gzip 32.8 KB。
  - 也有人用 `vite-plugin-standard-css-modules` 处理 `with { type: 'css' }`；社区包 `react-material-web` 的 README 同样说需要重写到 `.cssresult.js` 的 bundler rule。**这不是不能用，而是不能「复制 import 就完事」**。
  - 无构建原生 import map 只在支持 CSS module scripts 的浏览器工作：Chrome ≥123、Firefox ≥147；**Safari 仍不支持**（Web Platform Features Explorer 检索时标记 blocked）。所以如果要给任何人用，还是要打包。
- **结论**：代码层「兼容」；工具链层默认不完全兼容，要一处小改造；最适合统一打包 + 固定版本。

### 6.2 视觉：可以统一，但不是天然一模一样

| 维度 | 一致性 | 说明 / 需要做的统一 |
|---|---|---|
| **颜色** | ★★★★★ | 强。都读取 `--md-sys-color-*`；把 Monet 生成的 role 写到根变量，两边统一换色。不要同时套两套不同的主题根变量。 |
| **形状** | ★★★★☆ | 共用 corner token；`md-gb-button` 自带 xs/sm/md/lg/xl（32/40/56/96/… px），默认 sm 40px 与 baseline 按钮 40px 对齐；但 baseline 的圆角/描边/状态有自己的默认值，显式选同一 token 更稳。 |
| **字体/排版** | ★★★☆☆ | 有代沟。baseline 用旧的 `--md-sys-typescale-*-size/weight/font` 拆分 token（默认 Roboto）；gb 用新缩写 token（`--md-sys-typescale-label-lg` + emphasized 变体、Roboto Flex 与 `ROND` 等轴）。m3.css 会把基础字体指向 Roboto Flex，但 baseline 的粗/强调和行高仍可能与 gb 标签不同。**统一字体加载（含中文 Noto Sans SC 回退），别在同一页混排两种字号体系**。 |
| **密度/尺寸** | ★★★★☆ | gb 按钮默认 sm 40px 能对上；但 gb 支持更大的变体，baseline 按钮没有对应大号。选统一尺寸，别把 gb 的 lg 放在 stable 的普通输入旁边。 |
| **状态/动效** | ★★★☆☆ | gb 的按钮圆角 transition 有 overshoot、整体更「弹」；baseline 更克制。个人工具可以接受，但整站只用少量动效，并尊重 reduced-motion。 |
| **组件覆盖** | ★★★☆☆（latest） | latest 的 gb 只有 16 个标签：没有 text field、select、dialog、progress，也没有 app bar / tabs / toolbar / nav / chip。于是表单和反馈仍是 baseline 外观：**结果是「M3 baseline 的工具 + Expressive 的颜色/按钮/菜单点缀」**，不是百分之百的 Expressive 成品。 |
| **无障碍/稳定性** | ★★☆☆☆（Labs） | `labs/gb` 官方标为实验，不建议生产、可在 minor 破坏；个人 tool 可以接受，但别把它宣传为正式标准。 |

### 6.3 混用配方（建议直接照做）

1. **同一种控件只选一代**：按钮用 `md-gb-button`，就不要在同一个界面再放 `md-filled-button`；输入框用 `md-outlined-text-field`（stable）；下拉/弹窗/进度用 stable；卡片/列表/菜单/FAB 用 gb。不同时并排同一个控件的两代。
2. **根主题只定义一次**：把 Monet 的 color role 写成 `--md-sys-color-*`，全局共用；根上设明确的 `color-scheme: light` 或 `dark`（不要交给 `light-dark()` 默认盲走）。
3. **加载 m3.css 的系统样式**：`adoptStyles(document, [m3.cssresult 的 styles])`；再把 Material Symbols 字体、Roboto Flex / 中文回退字体一次加载好。可以同时设置 baseline 的旧 typescale 变量来对齐标签字体。
4. **先做一个小页面确认视觉**：静态画板里放 gb 主按钮 + stable 输入框 + gb 菜单 + stable dialog + gb 卡片；截图对照后再定你的组件对。
5. **接受「1.5 代 Mix」**：颜色、形状、角色是 MD3 的；不用每次追求每个控件都是 Expressive；个人工具能好看、顺手、有辨识度就够了。

### 6.4 已验证 / 未验证

- 已验证：本地安装 `@material/web@2.5.0` 和 nightly 并扫描实际自定义标签数；原样 Vite 构建报错、加 CSS-result 映射后构建通过；MCU 的 API/类名和官方提取文档。
- 未验证（留给实现时）：真实浏览器中的像素级视觉差异/跨浏览器截图、Labs 组件在键盘和读屏下的实际体验、量化在低端机上的耗时。上线前请做一个 1 页成品的快速人工验收。

---

## 7. 建议的个人版实现顺序（先证明 Monet，再补画板）

| 阶段 | 做什么 | 完成判据 |
|---|---|---|
| **Weekend 1** | 静态 `/tools/md3` 页：上传本地图片 → 在本机量化/评分 → 3–5 个种子 → 3 套 scheme → 色板预览 → 亮/暗 | 丢一张照片，几秒内获得颜色建议并可切换方案；无后端 |
| **Weekend 2** | 把选择的方案写成 CSS 变量，做一张固定版式的小卡片（可改标题文字）；主题切换 + 撤销；导出 PNG | 生成一张 1080×1080 的成图并下载 |
| **Weekend 3** | 简单画布编辑器：加文字/形状/图片、移动缩放、图层/删除、localStorage 草稿 | 刷新后恢复；可做一张自己的卡片 |
| **Weekend 4** | 3–6 个起始模板/内置示例图、gb 控件样式统一、对比度提示、细节 polish | 主页入口卡 + 工具页可以挂出去 |

**停止线**：只要有一天觉得「取色后的配色不够稳」或者「画板做起来太费劲」，就先停在 Weekend 1–2 的「图片取色 → 生成配色卡 → 导出/复制色板」也可以。Monet 本身就是可以独立存在的小工具。

此外，建议一开始就定：**不存云端，不接账号，所有图片本地处理；数据放 IndexedDB，删除按钮可见**。这些都是小工具最讨喜、也最省事的选择。

---

## 8. 沿用/作废说明（读旧文档时看这段）

- [01-在线设计网站研究.md](./01-在线设计网站研究.md)：通用竞品/构成研究仍然有效；其中商业平台与团队功能只是背景，不是当前范围。
- [02-PRD-M3E画板.md](./02-PRD-M3E画板.md)：保留作为「完整产品版」存档。**账号、工作台、团队、付费、24 套模板、成功指标等条款已在个人版作废**；个人版范围以本文件为准。
- [03-页面布局与交互规范.md](./03-页面布局与交互规范.md)：五区布局与许多交互细节仍可参考；账号/工作台/头像/分享/评论/任务等在本版不出现。本版布局按第 4 节。
- [04-技术可行性与组件来源审计.md](./04-技术可行性与组件来源审计.md)：判断逻辑与风险仍有效；精确计数、nightly/latest 区别和 CSS 构建坑以本文件第 5–6 节为准（下一轮会把旧数字同步标注）。
- [05-证据与来源.md](./05-证据与来源.md)：保留旧证据 + 文末新增 S43–S48（MCU、CSS modules 浏览器支持、本地包审计）。
- [component-inventory.csv](./assets/component-inventory.csv)：本轮实测的 92 个 main 标签清单，含 `in_npm_2_5_0` 与 `in_nightly_86a9ab8` 两列，可筛选出 59/71 个。

**本轮不再需要你拍板「接不接受 Mode B 商业上线」**——个人工具不需要上线排期。现在只剩三个轻决策：① 入口用独立 `/tools/md3` 页面还是主页内嵌；② 是否接受只在本机保存、无云端；③ 先做 Monet→配色卡→导出的最窄版本，还是一次到位加画布编辑。默认推荐分别是：**独立页面 / 接受 / 先做最窄版本**。
