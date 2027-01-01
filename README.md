# M3E 小画板 · 个人主页小工具版（v1.2）

**一个挂在个人主页下、纯前端、免登录、自己玩的小画板：画布里每张图都能当 Monet 色源 → 随时取色、换主题不重排 → 导出 PNG。**

> 2026-12-22 · 非商业个人项目  
> **最新主文档：v1.2 [07-取色模型修正与现有工具调研.md](./07-取色模型修正与现有工具调研.md)**，以及 v1.1 [06-个人版范围修订与Monet取色.md](./06-个人版范围修订与Monet取色.md)。07 修正「Monet 是随时可改的主题层」、回答 59 个够不够，并补充竞品先例与“是否重复造轮子”。v1.0 的完整产品报告/PRD 保留在下方，作为调研资料与旧版存档。  
> **v1.2 一句话**：不是「上传一张图生成一次主题」，而是**每张图都能当色源；主题随时重选、重调，换肤不重排。**

> **M1 + M2 可运行原型已落地（2026-12-23）**：`npm install && npm run dev`。顶栏切换 **主题实验室**（图片本地导入/拖拽/粘贴、Monet 种子、三套方案、亮暗、手动种子、完整 color roles、预览卡、对比度提醒、快照）和 **画板**（1080×1080 及 4:5/16:9、自定义尺寸，文字/矩形/椭圆/图片图层，拖动缩放与 8 手柄，文字覆盖层编辑，图层列表，颜色 role 绑定，换主题不动版式，100 步撤销/重做，IndexedDB 自动保存，1×/2× PNG 导出）。说明：[M1-实现说明.md](./M1-实现说明.md) · [M2-实现说明.md](./M2-实现说明.md) · 进度：[todo.md](./todo.md)。**M3 部署尚未开始。** 真实 Edge（headless, 1440×1000）已走通核心链路并拿到 1080/2160 PNG；`npm run test:browser` 可重跑。 截图：[assets/m2-editor-real.png](./assets/m2-editor-real.png)。
> **M2.5 交互修正（2026-12-24）**：[M2.5-交互修正.md](./M2.5-交互修正.md)。画板尺寸常驻入口（`画板尺寸…`：宽高、比例锁、preset）；图片默认 `contain` 等比显示、手柄默认锁源图比例（Shift 放开），cover 只能显式选并标注「会裁切」；接入 AndroidX `MaterialShapes` 的 **35 个 MD3 Expressive 形状**（`MD3 形状` 面板 + inspector 换形状）。测试 46 passed；`npm run test:browser` 也覆盖了 size dialog 与 35 tiles。
> **M2.6 · 阶段 fix 处理（2026-12-24）**：[M2.6-阶段fix处理.md](./M2.6-阶段fix处理.md)。按 [阶段fix.md](./阶段fix.md) 修：素材指纹去重/内部拖拽、删掉矩形・椭圆及导出倍数重复入口、保存宽度不抖、点击画布元素置顶、颜色 role 改为带 swatch+hex 的 `md-outlined-select`、字段/下拉改为 MD3 组件、空格平移修复、画板右/下/右下可拖手柄改大小（+ undo/Esc）。测试 47 passed；真实 Edge 验过。
> **M2.7 · Excalidraw 对照 + 旋转 + 基础形状 + 自由手绘（2026-12-27）**：[M2.7-Excalidraw对照与基础形状.md](./M2.7-Excalidraw对照与基础形状.md)。下载 Excalidraw（138k★、MIT、TS/Canvas）对照；所有图层可旋转（手柄+15°吸附+数值+旋转后 hit/resize/export）；形状库新增基础区（8 个形状 + 圆头直线/箭头；自由手绘是工具栏模式）。自由手绘由 pointer 采样点定义，不是固定模板。49 passed。
> **M2.8 · Excalidraw 交互对齐（2026-12-28）**：[M2.8-Excalidraw交互对齐.md](./M2.8-Excalidraw交互对齐.md)。按用户六类基本盘逐条对表；落地位：Shift 点击多选、空白拖框选 marquee、悬停 outline、多选 group move 一条 undo、Esc/Delete/箭头对多选、100% 视图、水平/垂直翻转；**多选共有属性面板、group/ungroup、基础 snapping+guides、Alt中心对称缩放、多选外框缩放/旋转、gap 中心等距、形状描边色/宽度/线型、通用模糊/阴影（扩展）、图片裁剪、自由手绘节点编辑、内部剪贴板与样式剪贴板、多画板页面、crop 8 边角手柄、line/arrow 端点编辑、路径节点增删、系统剪贴板 JSON 跨标签、text/image/path stroke 统一、纯文本剪贴板粘贴、每页独立 undo、页面重命名、双击/Ctrl+0 重置 100%、group 内深选、系统剪贴板图片粘贴**。75 passed；其余仍按表未做，不冒充 1:1 完工。
> **组件分类参考**：[MD3组件视觉分类.md](./MD3组件视觉分类.md)（按视觉形态的参考，不是官方分类）。**追加修正**：形状库移除了内部 grid 的嵌套滚动条，只保留 dialog 单一滚动容器（[m26-shape-library-single-scroll.png](./assets/m26-shape-library-single-scroll.png)）。**主题色刷新**：颜色下拉选项随当前主题 tokens 同步，role 名改简体中文（主色 / 主色浅底 / 主文字）。**颜色字段对齐**：两个框同为 288×56、间隔 10px；菜单去掉重复的自定义 hex 项（由下方 hex 输入框承担）。

---

## 0. 现在的产品一句话

**不用注册、不接后端、不做协作。** 主页上放一张入口卡，点开 `/tools/md3` 就是全部：画布里每张图片都能选为色源，Monet 给 3–5 个种子色和 3 套色调方案；挑一套，背景/文字/形状按 MD3 color roles 一起变色。再选中另一张图，还能随时换主题或回到旧主题快照；版式不用重排。草稿存在本机浏览器里。

**为什么这是 MD3 的「灵魂」**：不是给画板涂紫色，而是用 Material 的动态色彩（Monet）把一张真实图片变成一套有语义的 color roles；再让整张画板跟着这套角色换肤。官方 Material Color Utilities 0.4.4（Apache-2.0）已经有量化、评分、HCT/种子色、`SchemeExpressive` 等实现，**100% 可以在浏览器本机做，不需要服务器/AI**。

---

## 1. 你的三个问题的短答

### Q1：MD3 + MD3E 的 Web 组件一共多少个？

**按 npm 最新可安装的 `@material/web@2.5.0` 实测：43 个稳定 MD3 标签 + 16 个 Expressive Labs 标签 = 59 个官方标签。** 另有 11 个更早的 Labs 实验标签，不建议纳入。

| 安装通道 | 稳定 MD3 | Expressive `labs/gb` | 其他 Labs | MD3 + MD3E |
|---|---:|---:|---:|---:|
| **npm latest 2.5.0（推荐）** | **43** | **16** | 11 | **59** |
| nightly / GitHub main `2.5.1-nightly.86a9ab8.0` | 43 | **28** | 21（11 旧 + 10 ARIA 原语） | 71 |

- **最新版 2.5.0 的 gb 只有 16 个**：badge、button、card、checkbox、divider、fab、icon、icon-button、list、list-item、menu、menu-group、menu-item、radio、split-button、switch。**没有** text field、select、dialog、progress、app bar、tabs、toolbar、chip、nav rail、slider、snackbar——这些要从**稳定 MD3 43** 里用，或自己简单写壳。
- **nightly 比 2.5.0 多 12 个 gb**：app-bar、button-group、chip、nav-bar(+item)、nav-rail(+item)、slider、snackbar、tab、tabs、toolbar。**还没进 npm latest**；个人玩具可以 pin 日期版本尝试，主推的稳定路子还是 2.5.0 + 稳定版补缺。
- **数字是自定义元素标签数**（含变体与 `md-elevation`/`md-focus-ring`/`md-ripple` 辅助原语），不是「59 种完全不同的控件」。逐条： [component-inventory.csv](./assets/component-inventory.csv) · 计数方法：[06 第 5 节](./06-个人版范围修订与Monet取色.md) · 证据：[05 证据表](./05-证据与来源.md) S46。
- **59 个够不够？** 做按钮/菜单/输入/列表/弹窗的壳基本够；做**画板本体**不够：画布渲染、选框手柄、吸附、裁剪、取色器、渐变、画布文本、图层拖拽全都得自研。59 个里真正会用到的可能只有 15–20 个。详见 [07 第 2 节](./07-取色模型修正与现有工具调研.md)。

### Q2：兼容吗？

**同包、同 Lit、标签不冲突；代码层能混；工具链要补一处。**

- 两者同属 `@material/web`，`md-*` 与 `md-gb-*` 不重名；颜色/形状 token 可共用；Expressive Labs 额外需要 `labs/gb/styles/m3.cssresult.js` + `adoptStyles(document,[...])`。
- **实测的坑**：Vite 8.4.5 原样打包含 `md-gb-button` 的页面会报 CSS `default export` 错误（上游用了 `import … from './x.css' with { type: 'css' }`）。加一个把 `labs/gb` 的 `.css` import 重写到同目录 `.cssresult.js` 的小型 Vite pre-resolve 插件后，稳定 + gb 混合样例构建通过（97 modules，约 155 KB / gzip 32.8 KB）。
- **Safari 仍不支持 CSS module scripts**（Chrome 123+、Firefox 147+ 可以）。所以别依赖裸 import map，交给 bundler 打包。

### Q3：视觉一致吗？

**同一色板、同几种圆角，但不是同一代。**: 颜色最容易统一（共用 `--md-sys-color-*`）；形状可共用 corner token；**字体/字号体系、密度、动效和控件覆盖**会有明显代沟。

- latest 的 gb 覆盖的只是「按钮/菜单/卡片/列表/开关」等；输入框、下拉、对话框、进度自然是 M3 baseline 的样子。最终是 **「M3 baseline 的工具 + Expressive 的颜色和动作点缀」**，不是 100% Expressive 成品。
- latest 的 gb 按钮默认 40px 能对上 stable；但 gb 还有 56/96px 等尺寸、更弹的圆角动效；stable 的旧 typescale token 与 gb 的新 `label-lg/emphasized` 命名也不是一一对应。
- **混用配方**：同一种控件只用一代（按钮用 gb，就别放 `md-filled-button`）；根色只定义一次；加载 m3 系统样式；字体统一（Roboto Flex + 中文回退）；先做一页实物对照，不追求整站 100% Expressive。

### Q4：有人做过吗？我在重复造轮子吗？

**有很接近的相邻产品，没有找到完全相同的交集。**

- **[M3E Canvas](https://github.com/lnkiai/m3e-canvas)**（2026-09，MIT，约 1.1 万 stars）：浏览器本地、免登录、真实 M3E 部件、主题、项目、PNG/prompt；但它是**应用界面草图工具**，不是平面海报画板，源码未发现图片 Monet 取色。
- **[Material Theme Builder](https://material-foundation.github.io/material-theme-builder/)**（Google 官方）：**图片→MD3 配色官方早就做了**；但它是主题构建器，没有自由画布/成品排版。
- 所以：你重复的是「取色」和「画布」这些成熟轮子；**「多图随时取色的 MD3 平面小海报画板」**这个窄交集，在本次桌面+GitHub 检索内没找到直接替代。不是大发明，但对个人爱好完全成立。详见 [07](./07-取色模型修正与现有工具调研.md)。

---

## 2. 现在生效的范围（个人爱好版）

**要做的**：

- 个人主页上一张「MD3 小画板」入口卡 → `/tools/md3` 单页工具（无工作台）。
- 单页三区：左侧「色源/主题」（Monet 主角，随时可换）、中间小画布、右侧属性；顶栏只要「本机保存状态、撤销/重做、重置、导出 PNG」。
- 精简画板：单画板；文字；矩形/圆形；图片；选择/移动/缩放；简图层；撤销/重做；本机自动保存。
- **Monet 核心**：任何图片/手动颜色都可作色源 → 3–5 个种子色 → 3 套色调方案（Expressive 主推；标准 Material You；贴近原图）→ 亮/暗 → 应用成套 color roles → 对比度提示 → 导出。主题快照可切回；替换源图不会自动改成品。
- 纯前端静态站；图片只在本机处理；不登录；不上传；不收费；3–6 张起始构图即可。

**明确不做**：账号、工作台、云同步、协作、评论、分享权限、收费、团队、模板市场、批量导出、多画板、PDF/SVG、AI 生图、自动抠图。

**建议的第一步**：先玩 30 分钟 M3E Canvas 和 Material Theme Builder 找差异；再只做「Monet 主题实验室」这个半独立小件——能选 1–几张图（或手填种子），得到 3–5 个种子与 3 套方案、存主题快照，甚至先不做画布。觉得好玩，再接小画板。

---

## 3. 文件地图（读到旧文时的顺序）

| 文件 | 现在怎么读 |
|---|---|
| **[todo.md](./todo.md)** | **开发执行清单**：M0 验证 → M1 Monet 主题实验室 → M2 最小画布 → M3 主页发布；带验收、QA 与 P1 愿望清单（M1 已勾选） |
| **[M1-实现说明.md](./M1-实现说明.md)** | 本轮实现：运行方式、功能清单、代码地图、29 个测试、未验证项（真实浏览器截图） |
| **[M2-实现说明.md](./M2-实现说明.md)** | M2 最小画板：结构化图层、Canvas 2D 渲染/导出、拖动缩放、文字覆盖层编辑、颜色 role 绑定、统一 100 步历史、自动保存、38 项测试与已知边界 |
| **[M2.5-交互修正.md](./M2.5-交互修正.md)** | 用户反馈后的交互修补：Fig/Excalidraw/Penpot/tldraw 对照、画板尺寸常驻入口、图片 contain 默认与比例锁、35 个 MaterialShapes、46 项测试 |
| **[M2.6-阶段fix处理.md](./M2.6-阶段fix处理.md)** | 阶段 fix 十条逐条处理：去重、MD3 fields/select、导出 dialog、自动置顶、Space pan、画板边框 resize |
| [`scripts/browser-smoke.mjs`](./scripts/browser-smoke.mjs) | `npm run test:browser`：真实 Edge 冒烟，专门抓 `npm run build` / happy-dom 看不到的 dev 预打包故障 |
| **[07-取色模型修正与现有工具调研.md](./07-取色模型修正与现有工具调研.md)** | **最新 v1.2 主文档**：Monet 作为持续/多源主题层、59 个够用度、M3E Canvas / Material Theme Builder 等相邻先例、是否重复造轮子 |
| **[06-个人版范围修订与Monet取色.md](./06-个人版范围修订与Monet取色.md)** | v1.1 基础范围：个人版范围、Monet 可行性/管线、精简布局、组件计数与兼容实测（取色流程以 07 为准） |
| [component-inventory.csv](./assets/component-inventory.csv) | 92 个 main 标签逐条清单；`in_npm_2_5_0` 可筛出 59 个、`in_nightly_86a9ab8` 可筛出 71 个 |
| [01-在线设计网站研究.md](./01-在线设计网站研究.md) | 通用行业/竞品调研背景（v1.0）；商业团队内容不属于个人版范围 |
| [02-PRD-M3E画板.md](./02-PRD-M3E画板.md) | v1.0 完整产品版存档；范围以 06 为准 |
| [03-页面布局与交互规范.md](./03-页面布局与交互规范.md) | v1.0 详细交互资料；个人版页见 06 第 4 节，不再有工作台/协作/账号 |
| [04-技术可行性与组件来源审计.md](./04-技术可行性与组件来源审计.md) | 组件覆盖、风险与 Gate 0 分析；计数已按 v1.1 实测更正 |
| [05-证据与来源.md](./05-证据与来源.md) | 54 条证据；新增 MCU 取色、CSS modules 兼容性、本地包审计、相邻竞品 |
| [旧版编辑器布局示意](./assets/editor-layout.png) · [工作台布局示意](./assets/dashboard-layout.png) | 都是 v1.0 完整版的示意；个人版**没有工作台**，不要按这两张图实现账号/协作/计费区域 |

---

## 4. 资料与证据（关键出处）

- [Start building with Material 3 Expressive](https://m3.material.io/blog/building-with-m3-expressive)（M3E 官方发布；46 项研究/18,000+ 参与者、14 组件、35 形状、motion physics）
- [Material Color Utilities – Color Extraction](https://github.com/material-foundation/material-color-utilities/blob/main/concepts/color_extraction.md)（quantize → score → 种子 → scheme → color roles）
- [Material Color Utilities @0.4.4](https://www.npmjs.com/package/@material/material-color-utilities)（官方 TypeScript 算法库，Apache-2.0）
- [Material Design 3 for Web](https://m3.material.io/develop/web) · [Material Web 仓库](https://github.com/material-components/material-web) · [labs/README](https://github.com/material-components/material-web/blob/main/labs/README.md)（官方页面仍写 maintenance / Expressive not implemented on Web；仓库有实验性 gb 组件）
- 组件计数与构建实测为 2026-12-22 本地审计：`latest 2.5.0` 与 `2.5.1-nightly.86a9ab8.0`，完整来源与局限见 [05-证据与来源.md](./05-证据与来源.md)。

---

## 5. 有没有还在等的决定？

没有商业决策了。只剩三个轻选择（默认值已给，觉得可以就按默认走）：

1. **入口**：独立 `/tools/md3` 页面（默认）还是在个人主页内嵌？推荐独立单页，链接简单、无 iframe 麻烦。
2. **保存**：本机浏览器保存（默认）还是导出 JSON 备份？推荐本机自动存 + 可选 JSON 备份。
3. **刚开始做到哪**：先做「Monet 取色 → 色板建议」最窄版（默认）还是直接带画布？推荐先做最窄版。

> 名称说明：M3E 小画板是工作名，不是 Google 官方产品；Material Design、Material 3、Google 等为各自权利人商标。个人自用也请保留许可证声明；素材/字体的授权要求不因非商业而自动消失。


UI 减法审计：见 [UI-减法审计.md](./UI-减法审计.md)。

<!-- git credential test -->

