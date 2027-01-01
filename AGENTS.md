# 项目开发约定

## 项目与兼容范围

`dsh-thinking-enhancer`（思考增强）是 DeepSeek Harness 的 Host 与 Web Client 插件，提供原生思考整理、思考翻译与 AI 阶段摘要。零外部运行时依赖，使用原生 ESM JavaScript；Node 与 DSH 兼容范围以 [package.json](package.json) 的 `engines` 和 `peerDependencies` 为准。

## 代码入口

- [src/index.js](src/index.js)：Host 插件入口、`Config`（全量 `.volatile()`）、会话投影、摘要调度与 `/thinking-enhancer-retry` 命令。
- [src/core.js](src/core.js)：流式切分、阶段解析与失败分类。
- [src/reasoning.js](src/reasoning.js)：Host 与 Web Client 共享的文本指纹、原生标题拆分、展示重组与翻译范围判断。
- [src/translation.js](src/translation.js)：增量/批量翻译调度及 Google、Google2、Bing / Edge、Google Cloud、Microsoft Translator 适配器。
- [src/client.js](src/client.js)：Web Client 槽位包装、摘要/译文渲染、插件设置页与中英文词条。
- [scripts/build.mjs](scripts/build.mjs)：将 `src/` 构建到 `lib/` 并生成 `window.__ModuleLoader__` 包装的 `lib/client.js`。
- [cordis.patch.yml](cordis.patch.yml) 与 [locale/zh.json](locale/zh.json)、[locale/en.json](locale/en.json)：bundle 清单与插件元信息。

## 实现约束

- **标识与兼容**：包名、模块加载器 ID 和配置槽位键使用 `dsh-thinking-enhancer`；Cordis 条目 ID、投影名、语言命名空间和日志前缀使用 `thinking-enhancer`。新会话记录写入 `plugin:thinking-enhancer/delta`，重放继续兼容旧版 `plugin:thinking-summary/delta` 与 `plugin:thinking-summary/block`。
- **跨版本接口**：DSH `0.2.3-alpha.4` 已提供投影注册句柄的 `stateOf(session)`，但没有 `getProjections()`。Web 端关联服务的注入键保留 `remote.models`、`remote.commands`：旧 Cordis 只识别点号，新版会将其规范化为冒号。
- **零运行时依赖**：DSH 宿主包及 `react` / `zod` 仅声明在 `peerDependencies`，不引入打包器或额外运行时依赖。
- **密钥与日志安全**：翻译密钥环境变量（`DSH_THINKING_GOOGLE2_KEY`、`DSH_THINKING_GOOGLE_KEY`、`DSH_THINKING_MICROSOFT_KEY`、`DSH_THINKING_MICROSOFT_REGION`）仅由 Host 读取，不写入配置、会话记录或日志；日志仅输出安全失败分类与错误码，不记录思考原文或接口响应。
- **Web Client 规范**：仅使用宿主 `--dsw-alias-*` 主题变量，不 `require` 宿主内部 UI 组件包；样式、槽位与词条注册均通过 `ctx.effect` 自动释放。
- **构建产物同步**：修改 `src/` 后必须运行 `npm run check && npm run build` 同步更新 `lib/`。

## 构建、验证与发布

```sh
npm run check
npm run build
npm pack --pack-destination artifacts
```

- `lib/` 为实际运行入口；本地调试修改源码后需重新构建并重载/重启 DSH（Web 端改动需刷新页面）。
- 发布由 [.github/workflows/release.yml](.github/workflows/release.yml) 驱动：更新 [package.json](package.json) 的 `version` 并提交后，推送匹配的 `vX.Y.Z` 标签即可自动构建、通过 npm Trusted Publishing 发布至 npm 并创建 GitHub Release。
- GitHub Release 的「更新内容」优先使用附注标签的正文；没有正文时，自动列出自上一版以来的非合并提交标题，详见 [README.md](README.md#开发与发布)。

## 文档与提交

- [README.md](README.md) 同时作为 DSH 插件详情页展示，保持纯 Markdown（不使用原始 HTML）、内容精简准确，功能或配置变更时同步更新 `README.md` 与 `locale/*.json`。
- 提交遵循 Conventional Commits，不提交 `node_modules/`、`artifacts/` 或 `*.tgz`。
