# M3E 小画板 · 开发目标与 TODO

> 版本：v1.2 · 2026-12-22  
> 定位：挂在个人主页下的纯前端爱好小工具；免登录、无后端、无协作、无商业化。  
> 动机：想给自己做一张 MD3 风格的 QSL 卡。**QSL 只是第一张验收样张 / 灵感来源，不增加 QSL 专用功能**（不做呼号、UTC、双面印刷等专用字段）；产品仍是通用的 MD3 小画板。  
> 依据：[README.md](./README.md)、[06-个人版范围修订与Monet取色.md](./06-个人版范围修订与Monet取色.md)、[07-取色模型修正与现有工具调研.md](./07-取色模型修正与现有工具调研.md)

**用法**：从上到下做；完成一项把 `[ ]` 改成 `[x]`。每个里程碑末尾有「验收」，不过不进入下一个主里程碑。P1 是可选愿望清单，不是承诺。

> **执行状态 · 2026-12-29：M1、M2、M2.5、M2.6、M2.7、M2.8 进行中（goal active）。** `npm test` 75 passed；`npm run build` passed；`npm run test:browser`（真实 Edge）passed。实现见 [M1-实现说明.md](./M1-实现说明.md) · [M2-实现说明.md](./M2-实现说明.md) · [M2.5-交互修正.md](./M2.5-交互修正.md) · [M2.6-阶段fix处理.md](./M2.6-阶段fix处理.md)；**下一个主阶段 M3 尚未开始**。

---

## 0. 目标与边界

### 最终目标（一句话）

**一个挂在个人主页的 Monet 主题小画板：画布里每张图片都能当色源，主题随时换，版式不用重排；做一张 MD3 风格小海报，导出 PNG。**

### 本次要交付的最小成品（Definition of Done）

- [ ] 从个人主页的入口卡能进入 `/tools/md3`，**不用登录**，没有账号/工作台。
- [ ] 放一张图片（或内置示例图）→ 选它为色源 → 看到 3–5 个种子色与 3 套色调方案 → 点「应用」。
- [ ] 在画布上能做出一张 1080×1080 卡片（第一张就试着做自己的 MD3 风 QSL 样张）：文字 + 矩形/圆形 + 图片；能选中、移动、缩放、删除、撤销。
- [ ] 选中另一张图 → 应用新主题：绑定的背景/文字/形状一起换色，**版式没有变**；手动改过的颜色不被静默覆盖。
- [ ] 主题快照可切回；替换源图后不自动改成品，只会提示「重新提取」。
- [ ] 刷新/重开浏览器后草稿仍恢复（本机浏览器内）。
- [ ] 能导出 PNG（1× 和 2×）；图片只在浏览器本机处理，无后端请求。

### 明确不做（出现就从待办删掉）

- ❌ 账号、登录、云同步、云数据库、协作、评论、分享权限、通知。
- ❌ 收费、团队、套餐、计费、运营后台、增长/转化 KPI。
- ❌ 多画板、模板市场、插件体系、完整 Figma/Canva 复刻。
- ❌ PDF/SVG 导出、AI 生图、自动抠图、视频/动效导出、复杂富文本排版。
- ❌ 为了完整的 Expressive 外观去升级 nightly；本轮只用 npm latest 2.5.0。

### 已定默认选择（如无异议就照此做）

- **入口**：独立 `/tools/md3` 页面，不嵌入 iframe；主页只放一张入口卡。
- **保存**：只存本机（IndexedDB 存草稿与图片，localStorage 存 UI 偏好）；没有服务端。
- **依赖版本**：`@material/web@2.5.0`（精确锁版本）、`@material/material-color-utilities@0.4.0`。
- **界面组件**：稳定 MD3 43 标签按需取用；Expressive 只用 latest 自带的 16 个 `md-gb-*`；不追 nightly 的 12 个未发布标签。
- **画布实现**：建议 Vite + TypeScript + HTML Canvas 2D（先做小，不引入大型设计工具框架）；下面任务不绑定 React。
- **字体**：Roboto Flex + 中文 Noto Sans SC/回退 + Material Symbols（需加载字体，别用系统碰运气）。

---

## M0 · 准备与风险验证（先做，别直接写画布）

- [ ] 先花 30 分钟用一遍 [M3E Canvas](https://lnkiai.github.io/m3e-canvas/) 和 [Material Theme Builder](https://material-foundation.github.io/material-theme-builder/)；写下 3 个「它们没做到、我想要」的点。
- [ ] 如果这 3 点写不出来：停下来重新考虑是否要做（这不是失败）。
- [x] 建 Vite + TypeScript 项目；确认目标部署路径（比如 `/tools/md3` 或 GitHub Pages 子路径）。
- [x] 安装并**精确锁定** `@material/web@2.5.0`、`@material/material-color-utilities@0.4.0`（不要用 `^`/`latest` 漂移），提交 lockfile。
- [x] 抄/实现 07 中验证过的 Vite 小插件：把 `labs/gb/**/*.css` import 解析到同目录 `.cssresult.js`，解决 gb 的原生 CSS module 打包报错。参考：`resolveId(source, importer)` 命中 `@material/web/labs/gb/` 下的 `.css` → 返回 `*.cssresult.js`。
- [x] 在入口里加载 Expressive 系统样式：`labs/gb/styles/m3.cssresult.js` + `adoptStyles(document, [styles])`；确认颜色/形状 token 写在 `:root`。
- [x] 字体：加载 Roboto Flex + 中文回退字体 + Material Symbols；为统一视觉做好显式设置。
- [ ] 做一个极简混合烟测页：一个 `md-gb-button` + 一个 `md-outlined-text-field` + 一个 `md-gb-icon-button`；确认自定义元素注册、样式正常、无 console 报错。
- [x] 确认 `npm run build` 成功；确认不使用 nightly、不引其它第三方 UI 库。

**验收**：`npm run build` 通过；烟测页可以显示上述 3 个官方控件；Labs CSS 的 Vite 构建坑已用插件解决；记录下包版本与许可证。

---

## M1 · Monet 主题实验室（最高优先级；先于画布）

> 这一阶段先做「选图 → 取色 → 色调建议 → 主题快照 → 一张预览卡」。它本身就能当主页小玩具；好玩再继续 M2。

### 1.1 图片输入与预处理

- [x] 本地文件选择 + 拖拽 + 粘贴（至少支持选择/拖拽）；支持 PNG/JPEG/WebP，限制大小并给错误文案。
- [x] 用 `createImageBitmap`（或降级 `<img>` + canvas）读图，处理 EXIF 方向，缩到长边 256–512 px；离屏 canvas `getImageData`。
- [x] 透明像素过滤；图片内容**不上传**（真正纯本机）。
- [x] 放一张内置示例图，零上传也能立即体验。
- [x] 大规模量化放到 Web Worker（或先保证 ≤256 px 时主线程不卡），记录耗时。

### 1.2 取色与色调建议（Monet）

- [x] 实现：`QuantizerCelebi.quantize(pixels, 128)` → `Score.score(map, {desired:5})` → 取种子列表。
- [x] 每个种子：`Hct.fromInt(seed)` + `SchemeExpressive` / `SchemeTonalSpot` / `SchemeContent` → `MaterialDynamicColors` 取出角色：至少 `primary`、`onPrimary`、`primaryContainer`、`onPrimaryContainer`、`secondary`、`tertiary`、`surface`、`surfaceContainer`、`onSurface`、`outline`。
- [x] 展示「种子色卡」×3–5（色块 + hex + 一句短评）与「色调方案卡」×3（Expressive / 标准 Material You / 贴近原图）；每套可切亮/暗。
- [x] 手动种子：允许输入任意 hex；无图也能开始。
- [x] 失败兜底：灰/白/黑/透明图不崩溃，回退到默认种子（如 `#6750A4`）或中性方案。
- [x] 「应用」时写当前主题（`--md-sys-color-*` CSS 变量 + 内部 role 对象）；先做一张固定版式的小预览卡（不改画布）。
- [x] 对比度检查：必要文字用 WCAG 4.5:1（小字）/ 3:1（大字）提示，只提醒、不阻止。

### 1.3 主题层与多色源（v1.2 的核心）

- [x] 数据模型：`ThemeSource {kind: image|manual, imageId?, label}`；`ThemeSnapshot {id, name, sourceId, seed, scheme, isDark, createdAt}`；当前主题 id。
- [x] 主题面板**始终可用**，不是首次上传的一次性向导；显示当前主题名称、色源缩略图。
- [x] 任何图片层选中后，属性面板出现「用这张图取色」；不是只能用第一张上传图。M1 阶段以「色源卡片」实现，画布图层属性待 M2。
- [x] 点击「用这张图取色」→ 只预览候选；点「应用」才改当前主题。
- [x] 应用前显示影响说明（如「将更新 12 个绑定图层」）；应用后 snackbar/提示提供「撤销」。
- [x] 主题快照：保存／切回最近 5 个（至少当前 + 上一个）；主题名称可自动生成「来自产品图 · Expressive · 亮」。
- [x] 替换/移动色源图：不自动改主题，只提示「色源已变化，可重新提取」；只有用户点重新提取/应用才更新。
- [ ] 用户手动改过的颜色保留，显示「N 个自定义颜色未变」；不静默覆盖。**（M2 图层颜色绑定才适用；M1 无图层自定义色）**
- [ ] 最多留一个可选的「取色篮」占位（P1 再实现多图混合）；本轮不要提前做。**（P1，本轮未做）**
- [x] 持久化：刷新后恢复当前主题 + 快照（与草稿一起存 IndexedDB/localStorage）。

**M1 验收**（M1 已实现；1–4 有自动测试覆盖；真实浏览器视觉/交互待人工打开确认）：

1. 一个彩色图片 → 3 秒内出现 3–5 个明显不同的种子 + 3 套方案，亮暗可切。
2. 选 A 图方案 → 应用 → 预览卡换色；再选 B 图 → 应用 → 换色；旧主题能从快照切回。
3. 替换源图后当前主题不变；「撤销」能还原上一次主题应用。
4. 纯灰/全透明图不崩，有兜底；Network 面板没有上传图片的请求。

---

## M2 · 最小画布（把主题变成作品）

### 2.1 文档与渲染

- [x] 文档模型：`Document {width,height,backgroundRole,layers[],themeId}`；图层类型：`text | rect | ellipse | image`；每层有 id/name/x/y/w/h/rotation?/opacity/locked?/visible/style。 （M2 中 themeId 存于 PersistedState.currentThemeId）
- [x] 画板：默认 1080×1080；预设 1080×1350、1600×900；支持简单自定义宽高（16–4096 px）。**先只做单画板**。
- [x] HTML Canvas 2D 渲染：缩放时按 devicePixelRatio 处理；高 DPI 清晰；窗口 resize 适配。
- [x] 画布视图：只做适合小工具的最小集——滚轮缩放/空格拖拽/「适配画布」/百分比显示（或先做简单缩放按钮）。
- [x] 保证最终导出与屏幕预览一致（同渲染函数/同一状态）。

### 2.2 基础编辑

- [x] 点击选中最上层；Shift/Ctrl 多选可选；删除；复制/偏移；选中框和 8 个手柄（可先只做四角）。 （可选的多选本轮未做，只有单选）
- [x] 移动、缩放、删除/复制；每次拖拽只记一个撤销步骤；Esc 取消当前操作。
- [x] 文本图层：双击打字（可通过临时输入框/覆盖层实现），字体、字号、字重、颜色、对齐；`Enter` 换行；退出后提交。
- [x] 图片图层：从本地上传或素材区加入；等比填充；基本裁剪填充；替换；透明度；简单圆角（能做就做）。 （M2.5 改为默认 contain 等比完整显示；cover 只能显式选；自由裁剪框未做）
- [x] 形状：矩形、圆形/椭圆；纯色填充；线宽/描边可后置；圆角滑块可选。 （M2.5 补 35 个 MD3 Expressive 形状；未做线宽/描边）
- [x] 图层列表：名称、简单排序（上移/下移或拖拽）、删除；选中与画布同步。
- [x] 撤销/重做：至少 50 步；覆盖移动、文字、样式、图层顺序、主题应用。
- [x] 自动保存：任何修改后防抖 300–800ms 存 IndexedDB；刷新恢复；「重置草稿」要确认。
- [x] 键盘：Delete、Ctrl/Cmd+Z、Shift+Ctrl/Cmd+Z、方向键 ±1、Shift+方向键 ±10；基础快捷键帮助可后置。

### 2.3 颜色角色绑定（让「随时换肤」成立）

- [x] 填充/文字颜色可选择：`surface`、`surfaceContainer`、`onSurface`、`primary`、`onPrimary`、`primaryContainer`、`secondary`、`tertiary` 等（下拉菜单 + 色块）。
- [x] 每个绑定只存 role 引用，不存 hex；换主题重算实际色；手动 hex 存为自定义并显示标记。
- [x] 背景/底色也可绑定角色（如画板 background = surface 或 primaryContainer）。
- [x] 主题应用后，自定义颜色不动，并显示/计数「3 个自定义颜色未变」之类提示。
- [x] 单次撤销能还原一次主题应用和它引起的全部图层颜色变化。

### 2.4 三区界面

- [x] 顶栏（自写 `<header>`）：`M3E 小画板`、`已保存在本机`、撤销/重做、重置、`导出 PNG`。**无头像/分享/评论**。
- [x] 左栏：色源/主题（M1 内容）；下面折叠放「图层」；不需要 24 套模板。 （M1 完整面板在「主题实验室」标签；画板左栏显示当前主题摘要/素材/可折叠图层）
- [x] 中栏：画布 + 极少工具（选择、文字、矩形、椭圆、图片）；先不要复杂浮动工具条。
- [x] 右栏：选中对象的属性（文字/填充/字号/绑定角色/透明度）；无选中时显示画板/主题摘要。
- [x] 宽度 ≥1200 px 做完整三栏；<840 px 显示只读/提示「请用桌面端编辑」即可，不做手机编辑。
- [x] 用官方组件：gb button/icon-button/fab/card/list/list-item/menu/menu-item/switch/badge 等；stable textfield/select/dialog/progress/slider/tabs（按需）；不自造已有控件；不并排同一个控件的两代。 （主操作、工具、对话框用官方 Web 组件；密集属性字段用原生 input/select/textarea）
- [x] 加上极简「MD3 适配」提示：文字与背景对比度；仅提醒，不阻止。
- [x] 空状态：给「添加文字 / 添加形状 / 添加图片 / 用示例图取色」四个起点。

**M2 验收**（2026-12-23：M2 已实现；初始 38 项自动测试覆盖 1–4 的模型/DOM/几何；已在真实 Edge（Playwright headless）走通核心链路并通过 1×/2× 实际下载校验；2026-12-24 M2.5 后合计 46 passed）：

1. 从空画板做出一张 1080×1080 卡片（标题 + 形状 + 图片），保存后刷新仍恢复。
2. 切到另一张图当色源 → 应用 → 绑定的背景/文字变；版式位置完全不变；手动色保留。
3. 撤销/重做 50 步没问题；拖拽手柄结束只撤销一次。
4. 导出 1× PNG 尺寸精确 1080×1080，2× 为 2160×2160；内容和画布一致。
5. 没有登录/后端/网络上传；图片只在本机处理。

---


---

## M2.5 · 交互修正（2026-12-24，用户反馈后补）

参考 Figma、Excalidraw、Penpot、tldraw 的公开交互约定，详见 [M2.5-交互修正.md](./M2.5-交互修正.md)。

- [x] 画板尺寸常驻入口：画布工具条「画板尺寸…」dialog（宽高/比例锁/presets，16–4096；只改边界，不缩放图层；一条 undo）。
- [x] 图片默认等比缩放，不再把 cover 当缩放：`imageFit` 默认 `contain`（完整显示），cover 明确标「会裁切」，stretch 可选；旧数据自动 contain。
- [x] 图片手柄默认锁源图宽高比（主导轴算法；Shift 放开），不再越拖越裁原图。
- [x] 接入 AndroidX MaterialShapes 的 35 个 MD3 Expressive 形状：MD3 形状面板（35 个 vector 轮廓）→ 加图层；选中形状可换。
- [x] 测试补 6 个 shape/aspect 单测 + 2 个 M2 集成：合计 46 passed；`npm run test:browser` 也覆盖 size dialog/35 shape tiles。

**仍未做**：画板拖边缘缩放、旋转/多选/描边、真正可拖 crop 工具、对齐吸附/morph 动画——加入后续交互候选，不影响当前主阶段。

---

## M2.6 · 阶段 fix 处理（2026-12-24）

- [x] 素材按 fingerprint 去重 + 旧重复来源合并；素材条内部拖到画板不会新增素材。
- [x] 删除「矩形/椭圆」重复工具（统一 MD3 形状库）；删除导出倍数下拉，改成明确 1×/2× 的导出 dialog。
- [x] 保存状态固定宽度，顶部控件不再跳动；点击画布内非顶层对象自动置顶（同一条 undo）。
- [x] 颜色 role 改为 `md-outlined-select`（每项 swatch + hex）；字段/下拉统一为 `md-outlined-text-field` / `md-outlined-select`。
- [x] 修复控件聚焦后的 Space+左键平移；画板无选中时右/下/右下可拖手柄直接改大小（+undo/Esc）。
- [x] 形状库移除内部 grid 滚动条 → 只留 md-dialog 的单一 scroller。
- [x] 主题换色后角色选项的 swatch/hex 同步当前 tokens；role 名称改简体中文（主色、主色浅底、主文字…）。
- [x] 背景/填充 select 与下方 hex 字段同宽同高并留间隙；菜单里的「自定义 hex…」去重，保留下方输入框（custom 状态显示「自定义颜色」）。
- [x] 图层列表改为 `md-list` + `md-list-item`；行内动作移到 inspector（复制/上移/下移/删除）。
- [x] `MD3组件视觉分类.md` 归档为元素库导航参考（不是官方分类）；完整元素库待做。
- [ ] 完整 MD3 元素库（按点/条/面）、画板左/上边拖柄、真正 crop 工具。


---

## M2.7 · Excalidraw 对照 + 旋转 + 基础形状/线条

- [x] 下载并读完 Excalidraw MIT 源码（element schema / transformHandles / resizeElements）。
- [x] 所有图层加 rotation（0 缺省）：旋转手柄 + Shift 15° 吸附 + 旋转数值字段 + 旋转后 hit/resize/export。
- [x] 形状库拆基础区：矩形、圆角矩形、椭圆、菱形、三角形、五边形、六边形、星形、直线、箭头；自由手绘是工具栏模式（不是形状库 tile）。
- [x] 回归：49 passed；build、真实 Edge smoke 覆盖。
- [x] 手绘自由曲线：pointer 采样 PathLayer + 中点二次贝塞尔平滑 + 圆头线帽 + 线宽。
- [ ] 压力/速度变宽、线性元素端点编辑、描边样式、多选/分组/对齐/分布/翻转（按 Excalidraw 的公共字段思路继续）。

---

## M2.8 · Excalidraw 交互对齐（选择/视图第一刀）

- [x] Shift 点击多选 / 空白拖矩形框选 / 悬停轮廓 / 多选拖动一次 undo；Esc/Delete/方向键以选区为单位。
- [x] 100% 按钮；所有图层水平/垂直翻转（flipX/flipY）。
- [x] 对齐表：[M2.8-Excalidraw交互对齐.md](./M2.8-Excalidraw交互对齐.md)；51 passed + real Edge。
- [x] 多选共有属性面板（六向对齐、统一 opacity、flip、delete；单对象字段隐藏）。
- [x] group/ungroup：groupId、点组员选整组、Shift 整组增删、组移动/删除/undo。
- [x] snapping & guides：其他对象边/中心 + 画板中心，8屏px阈值、Alt暂停、竖/横参考线；等间距/缩放吸附待做。
- [x] Alt 中心对称缩放（单层）+ 多选外框缩放/旋转（Shift 比例、Alt 中心、一次 undo）。
- [x] gap 中心等距：水平/竖直 gap 中点吸附 + 「等距」线；side gap / gap 尺寸标签仍未做。
- [x] 形状描边：可选 stroke role/hex、描边宽度、solid/dashed/dotted；形状/导出渲染接入。
- [x] 通用模糊 + 阴影（blur 0–80、shadow 开关/模糊/XY 偏移）；明确是自加扩展，Excalidraw core 无此字段。
- [x] 图片 crop：归一化 crop source rect，视觉裁剪 dialog（拖矩形、暗色遮罩、重置/应用）、contain/cover/stretch 和 aspect 共用；替换素材清 crop。
- [x] 自由手绘节点编辑：节点 overlay、最近节点 hit、拖动重算 bbox/points、undo/autosave。
- [x] 内部剪贴板：Ctrl/Cmd+C/X/V、Ctrl/Cmd+Shift+V 原地、Ctrl/Cmd+Alt+C/V 样式；id/groupId 重映射、一次 undo。
- [x] 多画板页面：pages/currentPageId 持久化、新页/复制/删除/前移后移/切换；旧页自动迁移；reload 恢复。
- [x] crop 8 个边角手柄（12px hit、固定对边、最小 2% crop、同一条 undo）。
- [x] line/arrow 端点编辑：2点 PathLayer、node 优先于重合的 resize 手柄、箭头向量、path stroke 颜色 UI、旧 shape 迁移。
- [x] 路径节点增删：双击线段插入投影点、Alt+点击/按钮/Delete 删节点、最少2点、line/arrow 折线。
- [x] 系统剪贴板 JSON：m3e-layers payload via navigator.clipboard writeText/readText，跨标签 Ctrl+V、重复偏移、纯文本不误贴回退。
- [x] text/image/path stroke 统一：text strokeText 轮廓、image 圆角边框、path 线型，strokeStyle 三种。
- [x] 系统剪贴板纯文本粘贴为 text layer：多行、viewport 居中、选中不进 editor、一条 undo。
- [x] 每页独立 undo/redo：pageHistories Map，切页保存/恢复；新页空栈。
- [x] 页面重命名（pageNameInput），zoomLabel 双击 100%，Ctrl/Cmd+0 resetZoom。
- [x] group 内深选 Ctrl/Cmd+click：deepSelectedGroupId、组内单对象/Shift 组内切换、Esc/选区离开自动解除。
- [x] 系统剪贴板图片粘贴：clipboard.read image/*→File→已有导入管线→image layer/source。
- [ ] 页面拖拽排序/导出多页；曲线切线手柄。
- [x] 最终验收：typecheck / 75 tests / build / Edge smoke / 逐轮截图与未做清单（M2.8 文档末尾）。

## M3 · 挂到个人主页（发布闭环）

- [ ] 导出 PNG：1×/2×；宽度精确等于画板×倍率；透明背景可选；导出失败显示原因与重试。
- [ ] 可选：导出草稿 JSON 备份（P1）。
- [ ] 个人主页加入口卡：缩略图 + 一句「每张图都能当 Monet 色源」+ 链接到 `/tools/md3`。
- [ ] 隐私说明一句：「图片只在你的浏览器里处理，不上传」。
- [ ] 静态部署（GitHub Pages/Cloudflare Pages/Vercel 任选）；确认子路径下的资源加载正确。
- [ ] 最终自测清单（见下）；用手机只验证「能打开、能看静态说明」，不要求手机编辑。
- [ ] 可选的 README/发帖说明：不是 Google 官方产品；只写事实「使用 Google Material Web 组件 + Material Color Utilities」，不写「100% 官方 Expressive」或「首个/唯一」。

**M3 验收**：主页入口卡可点 → 工具页无登录 → 选示例图 → 生成主题 → 做 1 张卡片 → 导出 PNG → 全程无后端。

---

## 最终自测 / QA 清单

- [ ] `npm run build` 通过；`npm run preview` 在目标子路径正常。
- [ ] 两个浏览器（至少 Chrome 桌面最新版 + 一个你重视的浏览器）打开无 console error。
- [ ] 图片：大图降采样不卡；灰色/全透明/非图片文件有错误文案。
- [ ] 取色：彩色图得到 3–5 个不同种子；亮/暗切换正常；三次切换后仍稳定。
- [ ] 主题模型：替换源图不自动改；旧快照可切回；手动色不被覆盖；主题应用一次撤销能还原。
- [ ] 画布：单画板、选中、移动、缩放、删除、复制、图层排序；≥50 步撤销/重做。
- [ ] 保存：完成编辑后刷新恢复；明确显示「已保存在本机」；清理草稿需确认。
- [ ] 导出 PNG 1×/2× 的宽高、透明背景、文字/图片内容正确。
- [ ] 网络：DevTools 里没有图片上传；应用可离线（字体/依赖都打包）。
- [ ] 键盘：Tab 顺序、可见焦点、Esc、撤销快捷键；主要控件有 aria-label/可读文字。
- [ ] `prefers-reduced-motion` 下没有夸张动画；对比度提示可用。
- [ ] 许可证：项目内有 `@material/web`、MCU、字体的来源与许可声明；产品文案有非官方声明。

---

## P1 · 有余力再做的愿望清单（不是本轮目标）

- [ ] 多图「取色篮」：合并多张图的降采样像素 → 量化 → Score → 混合种子；权重可设。
- [ ] 主题快照列表 + 重命名 + 删除；亮/暗快捷切换。
- [ ] 3–6 个起始版式/模板 + 2–3 张内置示例图。
- [ ] Material Symbols 图标选择器；文字预设角色；画布参考线/网格/标尺。
- [ ] 画板内复制粘贴、简单的旋转/对齐/分布；裁剪增强。
- [ ] 导出/导入草稿 JSON；复制主题色 API；从画板已有颜色取色。
- [ ] 颜色对比度一键修复建议；一键生成整套亮/暗配色的 UI。
- [ ] 键盘帮助弹层；命令搜索；小工具内的首次 30 秒指引。

## 明确不做 / 别被带偏（再次提醒）

- [ ] 提醒自己：这是 **个人主页下的爱好小工具**，不是商业产品。有人喜欢就用，没人用也不立项 KPI。
- [ ] 提醒自己：59 个官方元素覆盖的是操作壳，不是画布内核；重点工期在画布与主题层。
- [ ] 提醒自己：如果照着做开始出现账号、后端、数据库或多人协作，回到 07 的「不做」清单删除它。

---

## 参考与事实底稿

- [README.md](./README.md)：v1.2 速览；59 个标签的计数、兼容和视觉一致性的短答。
- [06-个人版范围修订与Monet取色.md](./06-个人版范围修订与Monet取色.md)：个人版范围、Monet 算法管线、精确计数、构建实测。
- [07-取色模型修正与现有工具调研.md](./07-取色模型修正与现有工具调研.md)：连续/多源主题模型、59 个够不够、M3E Canvas / Material Theme Builder 等先例。
- [05-证据与来源.md](./05-证据与来源.md)：带链接的来源（S01–S54）。
- [component-inventory.csv](./assets/component-inventory.csv)：92 个标签逐条清单，`in_npm_2_5_0=yes` 筛出 59 个。

**外部参考**：[M3E Canvas](https://github.com/lnkiai/m3e-canvas) · [Material Theme Builder](https://material-foundation.github.io/material-theme-builder/) · [Material Color Utilities](https://github.com/material-foundation/material-color-utilities/blob/main/concepts/color_extraction.md)
