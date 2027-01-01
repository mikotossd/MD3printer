# UI 减法审计（起点：2026-12-30）

用户反馈：能用的画布，但小 bug 多、UI 元素太多；不要继续加，要学可画（Canva）的层级和留白，去读 Web Interface Guidelines 与 Refactoring UI 再反思。

## 我读到的原则（公开版本）

- [Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines)：清楚焦点、无死区/可点击范围、手势都有替代、破坏性操作确认或 undo、避免重复状态、减少噪音。
- [Refactoring UI](https://refactoringui.com/)（官方书页及公开摘要）：视觉层级先于装饰；留白与灰阶也分级；不要所有元素都抢注意力；先考虑默认状态和少量 primary 操作。

## 对当时画板的自检（不辩解）

1. **没有层级**：空画板 40 个可见交互控件，选中一个普通方块 57 个。几乎都穿同款浅紫胶囊，主操作和罕见设置一样响。
2. **重复入口**：空画板有 4 个快捷按钮，与顶部工具栏功能重复；顶部还有一个 100% 按钮，与 zoomLabel 双击 / Ctrl+0 重复。
3. **一切常驻**：页面管理、所有说明、所有高级效果字段全在首屏。用户每看一块画布都要先略过它们。
4. **文案/装饰噪音**：DESIGN / CANVAS、BLANK CANVAS 等 eyebrow、长段自述与操作长文铺在界面里。
5. **流程错误**：之前每完成一项就再堆一个控件，没有问「这是默认要看的吗？能复用现有入口吗？能折叠吗？」

## 第一刀（v0.4.0）已改

- 空画板：删除 4 个重复快捷按钮（#emptyAddText / #emptyAddShape / #emptyAddImage / #emptyUseTheme），改成一行说明「画板还是空的」；操作仍可从顶部 文字/形状/图片 工具做。
- 删除顶部 #actualSizeBtn（100%）：100% 仍有 zoomLabel 双击、Ctrl/Cmd+0 与「画板尺寸」旁原路径；不丢功能，只去重复入口。
- 左栏：删掉 DESIGN / CANVAS eyebrow 与长段自述；只留「画板」。
- 页面管理 details 默认收起（summary 显示页数）；操作提示长段落折叠为 summary「操作提示与快捷键」。
- 重测：空画板可见控件 40 → 36；选中状态仍约 57 —— **右栏 inspector 的逐级降噪是下一刀，不假装已解决**。

## 证据

- 第一刀后空态：[ui-reduction-pass1-empty.png](./assets/ui-reduction-pass1-empty.png)
- 第一刀后选中态：[ui-reduction-pass1-selected.png](./assets/ui-reduction-pass1-selected.png)
- 这些变化已更新测试/浏览器 smoke：空态不再有快捷按钮；添加文字改走顶部「文字」工具；100% 由 zoomLabel dblclick 验证。

## 第二刀（v0.4.1）：右栏 inspector 渐进披露

- 把一个选中方块时默认最吵的「基本」（图层名、X/Y/W/H、旋转、opacity、显示/锁定、9 个动作按钮）折成 `<details id="basicProps">`，summary「位置、尺寸与图层操作」。
- 「效果」（模糊、阴影、阴影 blur/XY）也折成 `<details id="effectProps">`，summary「效果（模糊 / 阴影）」。两个都是原生 details：键盘可操作，也能展开。
- 因此选中方块时右栏第一屏直接是 **填充 → 描边 → 换一个形状**，不再先经过一堆坐标字段和一堆等权按钮。
- 去掉 inspector 的装饰 eyebrow（INSPECTOR / 画板、SELECTED OBJECT、MULTI SELECTION）；把「没有选中对象...」缩成一句；删掉 inspector 底部主题说明长文。
- 用 `checkVisibility` 口径：选中方块默认 30 个可见交互元素，两个 details 都展开为 52。展开验证 `#propX` / `#propBlur` 都可见可编辑。
- 截图：[选中态第一屏](./assets/ui-reduction-pass2-selected.png)、[空态](./assets/ui-reduction-pass2-empty.png)、[展开两个 details 后](./assets/ui-reduction-pass2-expanded.png)。

## 还没做完

- 选中态仍 30 个可见控件：右栏没有消除按钮（只折叠/降权），顶部 chrome 与左栏仍可再简化。
- 还没有统一灰阶/边框/按钮重量；浅紫胶囊仍然太多。
- 需要下一次真实截图检查（尤其填充/描边是否被折叠影响、键盘 Tab 顺序、焦点可见）。

## 第三刀（v0.4.2）：顶部层级与按钮重量

- Header 删掉 eyebrow「M3E / MONET THEME LAB」与「M2」小徽章；标题只留 M3E 小画板。
- 主题卡删掉「换主题」按钮：顶部已有「主题实验室」导航，原按钮监听也已删。
- 「适应」「画板尺寸…」「从本地加一张图」从 tonal 胶囊降为 text 按钮；export PNG 仍是唯一 filled 主操作。
- 重测，checkVisibility 口径：空态 28 个可见交互元素，选中态 29；选中后展开两个 details 为 52。之前 40→36 是 rect 口径，两者不混着比。
- 截图：[第三刀空态](./assets/ui-reduction-pass3-empty.png) · [第三刀选中态](./assets/ui-reduction-pass3-selected.png)。
- 自查插曲：第一次去掉「换主题」的 HTML 替换没命中，截图里仍看到按钮；我随即实际删掉 tag，并重跑截图/计数，未把失败替换算做完成。

## 第四刀（v0.4.4）：一次失败尝试 + 一个真正的净减法

- 尝试：把 hex 输入藏在 select 的「自定义颜色…」option 后面，并在 details 里折叠。实际在 Material select 里，custom option 被菜单判为 `md-menu-hidden`/display:none（即使与普通 role option 的 slot/displayText 完全一致、并从顶部插入）；E2E 菜单点击失败。期间还经历提示替换没命中、错误判断 smoke 的 getComputedStyle。
- 处置：**整段回退**，恢复可见 hex 输入（用户不能因为做减法就失去颜色自定义）。不把失败当完成。得到教训：减法的前提是可达性验证；只有 `hidden/visible` 静态数值不算。
- 保留的真实改动：把「画板尺寸…」从全局工具栏移到未选中对象时的 `inspectorEmpty`（按钮「更多画板尺寸选项…」）。选中对象时不再显示与对象属性无关的尺寸入口：selected 29 → 28 (checkVisibility)，空态仍 28 且能打开尺寸对话框。
- 最终真实截图：[选中态](./assets/ui-reduction-pass4-selected.png) · [空态](./assets/ui-reduction-pass4-empty.png)。

## 本轮减法验收（v0.4.4）

- 起点：空态 40、选中 57（全 DOM rect 口径）；当前 checkVisibility：空态 28、选中 28。截图结构：空态只一句指引；重复「主题/换主题/100%/空态快捷按钮」删；页面管理、操作提示、位置尺寸与图层、效果 默认收起；inspector 首屏只呈现填充/描边。
- 保留的功能验证：typecheck、75 tests、build、Edge smoke 全过；键盘焦点可见 (3px solid outline)、Enter 能打开 details；size dialog 仍可从空态 inspector 打开；hex 输入仍能用（回退后）。
- 仍然未做/可继续：剩余浅紫胶囊与按钮重量、顶部和左栏更深层的 IA 重构；不做更多盲目的“藏起来”。
