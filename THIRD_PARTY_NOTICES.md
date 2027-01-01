# 第三方与许可说明（M1 原型）

本项目是个人爱好原型，**不是 Google 官方产品**。

运行时依赖（package-lock 固定）：

- `@material/web` 2.5.0 — Apache-2.0，Google Material Web Components（稳定入口 + Labs Expressive `labs/gb`）。
- `@material/material-color-utilities` 0.4.0 — Apache-2.0，Material Color Utilities（Monet 量化/评分/HCT/Scheme 等）。
- `material-shapes-ts` 0.3.0 — Apache-2.0，AndroidX Graphics Shapes / Compose `MaterialShapes` 的 TypeScript port（M2.5 的 35 个 MD3 Expressive 形状几何；`https://github.com/ruanspies/material-shapes-ts`）。
- 运行时由上述包带入的 `lit` / `@lit/context` 等依赖，各自按其许可证分发。

字体（经 Google Fonts 加载，目前未自托管）：

- Roboto Flex — SIL Open Font License 1.1
- Noto Sans SC — SIL Open Font License 1.1
- Material Symbols Rounded — Apache-2.0（Google Material Symbols）

开发/测试依赖：Vite、TypeScript、Vitest、happy-dom、fake-indexeddb、Playwright、@resvg/resvg-js、pngjs 等，见 `package.json` 与 lockfile；不进入运行时产物。

内置示例图 `src/assets/monet-sample.svg` 为本项目自绘的抽象风景，不来自第三方照片。界面中未使用 Google 商标作为产品标识；「Material」「Google」等为各自权利人的商标。

发布或给朋友使用前：保留依赖的 LICENSE/NOTICE；若要求完全离线，请把上面三款字体也改为自托管并加入对应的许可证。
