# MD3 组件视觉分类

> 来源：[Material Design 3 · Components](https://m3.material.io/components)（查看日期：2026-12-24）
> 
> 说明：官网首段的六类（Action / Containment / Communication / Navigation / Selection / Text input）是按**用途**划分的。本文改按**视觉形态**归纳，只作为元素库/画板分类的参考，不是官方分类。

## 结论

页面当前共列出 **36 个组件条目**。按主导视觉形态可以分为 **6 类**；再往上抽象，可以看成「点、条、面」三种母形。

| 视觉类别 | 视觉特征 | 包含组件 | 数量 |
|---|---|---|---:|
| 胶囊 / 圆钮类 | 短小、紧凑；胶囊形、圆形或圆角方形，文字或图标居中；填充、描边、阴影只是变体 | Buttons、Icon buttons、FAB、Extended FAB、FAB menu、Split button、Button groups、Segmented buttons、Chips | 9 |
| 轨道 / 勾选小控件 | 面积小；用勾、圆点、滑块或开关 thumb（拇指）的位置表达状态 | Checkbox、Radio button、Switch、Slider | 4 |
| 输入框形 | 宽扁的圆角矩形，内部有占位文字或前置图标 | Text fields、Search | 2 |
| 块面 / 浮层 | 大圆角矩形表面，有底色与阴影或遮罩，内部承载内容；分常驻容器与临时浮层两种观感 | Cards、Lists、Carousel、Dialogs、Bottom sheets、Side sheets、Navigation drawer、Menus、Snackbar、Tooltips、Date pickers、Time pickers | 12 |
| 条 / 导轨 | 长宽比大，沿屏幕边缘排成横条或竖栏 | App bars、Toolbars、Navigation bar、Navigation rail、Tabs | 5 |
| 线 / 点指示器 | 没有承载内容的实体表面，只有细线、小圆点或进度弧，靠颜色或动画提示状态 | Divider、Badges、Loading indicator、Progress indicators | 4 |

合计：9 + 4 + 2 + 12 + 5 + 4 = **36**。

## 更粗的一层：点、条、面

- **点**：胶囊 / 圆钮类、轨道 / 勾选小控件，以及线 / 点指示器里的 Badges、Loading indicator 等小件。
- **条**：条 / 导轨类，以及 Divider、Slider、Progress indicators 等以线或轨道为外观的组件。
- **面**：块面 / 浮层，以及输入框形。

如果在元件库里只设一层顶层导航，6 类最实用；如果需要极简分组，可以用「点、条、面」3 类。

## 归类时的边界情况

- 按**默认外观 / 主导轮廓**归类，不按交互行为；同一组件有 filled、outlined、elevated 等变体，轮廓家族不变。
- **Search**：兼有输入框和条带的外形，按输入框家族归。
- **Chips**：也有筛选、输入等用途，但视觉上是胶囊，归入胶囊 / 圆钮类。
- **Snackbar**：兼有浮层和条带的外形，按小面积浮层归入块面 / 浮层。
- **Navigation drawer**：是整块侧边面板，归入块面 / 浮层，不归入条 / 导轨。
- **Date pickers / Time pickers**：内部是完整的选择器交互，但外轮廓是对话框式的面，归入块面 / 浮层。

## 官方用途分类（仅作对照）

官网 Components 页面将组件按 purpose 分为：Action、Containment、Communication、Navigation、Selection、Text input。本文的 6 类和它**不是一一对应**关系。
