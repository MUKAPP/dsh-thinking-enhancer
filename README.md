# 思考增强 (`dsh-thinking-enhancer`)

DeepSeek Harness 的 Host 与 Web Client 插件：自动整理原生思考标题、按范围翻译思考过程，并可为指定模型流式生成阶段摘要与折叠概述。

支持 DSH `0.2.3-alpha.4`、0.3 系列（从 `0.3.0-alpha.1` 起）和 0.4 系列（含 `0.4.0-rc.2` 和 `0.4.1-alpha.2`）。更早的 0.2 版本缺少独立的会话存储包，无法加载本插件。

插件本身要求 Node.js 22+。通过 npm 运行 DSH 时还需满足宿主要求，例如 `0.4.1-alpha.2` 要求 Node.js `^24.22.3 || >=26.13.1`。

## 安装

### 通过 DSH 插件管理器（推荐，npm 预编译包）

- **Web / 桌面端**：打开左侧 **插件 → 添加插件**，输入 `dsh-thinking-enhancer`（指定版本可用 `dsh-thinking-enhancer@<版本号>`）。
- **命令行**（以 `web` profile 为例）：

```sh
dsh plugin --profile web add dsh-thinking-enhancer
```

### 其他安装方式

- **GitHub Releases**：下载 [Releases](https://github.com/MUKAPP/dsh-thinking-enhancer/releases) 中的 `.tgz` 安装包，在 **添加插件** 中填入地址或路径。
- **本地目录**：在插件管理器中安装本地目录（`link:<项目路径>`）。

安装或升级后按提示启用、重载或重启 DSH（仅刷新页面不会重载 Host 插件）。

## 功能与配置

在插件管理器中打开 **思考增强** 详情页即可直接配置，保存后对新请求生效：

- **总开关**：关闭会立即保存并取消正在进行的摘要与翻译，恢复原生显示；开启及其他改动需点击保存。
- **原生思考增强（本地处理）**：自动将加粗标题与正文分段，包括连续的独立标题和紧贴句末标点的行尾标题。折叠时实时预览最新标题，展开后可随时切换查看原文。
- **思考翻译**：默认关闭，默认服务为 Google2（公开批量）。开启后可按范围（全部非摘要模型 / 仅指定 / 排除）翻译标题与正文。启用“跳过疑似目标语言的内容”后，中文句子夹有 React、JSON 等术语时也可跳过。
  - 遇到限流、超时等临时故障，单批最多自动重试两次。仍失败时保留该批原文，继续翻译后续片段。缺少必要密钥或服务拒绝访问时，停止当前思考块的翻译。

| 服务 | 批量 | 密钥配置（Host 环境变量） |
| --- | --- | --- |
| Google2 翻译（公开批量，默认） | 是 | 内置公开密钥，可用 `DSH_THINKING_GOOGLE2_KEY` 覆盖 |
| Google 翻译（公开接口） | 否 | 无需密钥（文字出现在 URL 中，可能限流） |
| Bing / Edge 翻译（公开批量） | 是 | 无需密钥（公开端点，可能限流） |
| Google Cloud 翻译 | 是 | `DSH_THINKING_GOOGLE_KEY` |
| Microsoft Translator | 是 | `DSH_THINKING_MICROSOFT_KEY`（区域资源另设 `DSH_THINKING_MICROSOFT_REGION`） |

- **AI 阶段摘要**：仅对勾选的源模型生效（优先级高于翻译，不重复翻译），使用所选摘要模型、推理强度和语言流式生成阶段标题、正文摘要与折叠概述。阶段标题和概述完整保存，折叠预览仅在宽度不足时显示省略号。失败或中断后可在展开区点击 **继续生成摘要**（命令 `/thinking-enhancer-retry`）从断点恢复。
  - 展开已完成的摘要，选择 **重新生成概述** 可保留各阶段，只用阶段摘要和原始思考末尾（最多 800 个 UTF-16 代码单元）更新折叠概述，沿用原摘要语言。
  - **重新生成全部摘要** 会按当前配置从原始思考重新分段、总结。两种操作都需源模型仍被勾选，确认后会产生额外模型用量。生成期间保留原结果，成功后替换。
  - 命令格式：`/thinking-enhancer-retry <turn>/<step>/<index> [overview|full]`。省略操作时从断点继续；`overview` 仅更新概述，`full` 重新生成全部摘要。

## 隐私与存储

- **外发说明**：开启 AI 摘要会将对应源模型的可见思考发送至摘要模型（产生额外用量）；开启翻译会将范围内的新思考片段发送至所选第三方翻译服务，勿对含机密内容的模型开启。
- **会话存储**：摘要与译文以 `plugin:thinking-enhancer/delta` 增量记录随会话保存（兼容重放旧版 `plugin:thinking-summary/delta` 与 `plugin:thinking-summary/block`），不修改模型消息和提示词，随会话删除或分支继承。
- **密钥与日志**：环境变量密钥仅由 Host 进程读取（修改后需重启宿主），不写入配置和会话；宿主日志 `thinking-enhancer: <stage>/<kind>` 仅记录失败分类与错误码，不记录思考原文。

## 开发与发布

无需安装外部依赖，使用 Node.js 22+：

```sh
npm run check
npm run build
```

推送与 `package.json` 中 `version` 一致的 `vX.Y.Z` 标签会触发 GitHub Actions，自动校验构建、通过 npm Trusted Publishing 发布至 npm，并创建带 `.tgz` 资产的 GitHub Release。

Release 顶部的「更新内容」默认列出自上一版以来的非合并提交标题，首版列出全部非合并提交。要手写更新内容，可在附注标签的标题后空一行填写 Markdown 正文，正文会替代提交列表。例如，版本更新并提交后，在本地创建标签：

```sh
git tag -a vX.Y.Z -m "Release X.Y.Z" -m "- 修复译文预览和正文定位问题。"
```
