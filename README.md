<div align="center">
  <img src="public/mark.svg" alt="TeXloom" width="64" height="64" />
  <h1>TeXloom</h1>
  <p><strong>专为与 AI Agent 协作打造的本地优先（Local-First）LaTeX 实时编辑器</strong></p>
  <p>
    <a href="https://github.com/ultralyj/texloom/actions/workflows/ci.yml"><img src="https://github.com/ultralyj/texloom/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT" /></a>
    <img src="https://img.shields.io/badge/Node.js-%3E%3D22.13-339933?logo=node.js&logoColor=white" alt="Node.js >= 22.13" />
    <img src="https://img.shields.io/badge/Platform-macOS%20%7C%20Ubuntu%20%7C%20Windows-5740d5" alt="Platform: macOS | Ubuntu | Windows" />
  </p>
  <p>
    <b>简体中文</b> | <a href="README_EN.md">English</a>
  </p>
  <p>
    <a href="#为什么选择-texloom-与-agent-协作">Agent 协作流</a> ·
    <a href="#核心特性">核心特性</a> ·
    <a href="#多平台安装与配置教程">多平台教程</a> ·
    <a href="#快捷键">快捷键</a> ·
    <a href="#常见问题排查">常见问题</a>
  </p>
</div>

---

## 为什么选择 TeXloom 与 Agent 协作？

在用 **Claude Code、Codex、Cursor、Antigravity、OpenCode** 等本地 AI Agent 一起撰写学位论文、期刊论文或技术报告时，传统云端编辑器（如 Overleaf）存在明显割裂：源码不在本机、需要反复同步，而纯文本编辑器又缺乏直观的 PDF 对照与审阅批注手段。

**TeXloom** 填补了「人类精细审阅」与「AI Agent 批量改写」之间的最后一公里：

```mermaid
flowchart LR
  A["1. 开启修订模式<br/>阅读 PDF / 审阅源码"] --> B["2. 直接修改 LaTeX<br/>或在源码 / PDF 划词添加要求"]
  B --> C["3. 打开修订清单<br/>补充总体要求 · 一键复制 Markdown"]
  C --> D["4. 粘贴给 AI Agent<br/>Agent 直接修改本机 .tex / .bib / 插图"]
  D --> E["5. TeXloom 自动热重载<br/>与重编译 PDF · 核验后开始下一轮"]
  E --> A
```

- **直接读写本机磁盘，零云端同步摩擦**：Agent 修改 `.tex`、`.bib` 或生成新插图后，TeXloom 通过文件监听自动刷新源码并触发增量重编译，PDF 预览即时更新。
- **内置「修订模式（Track Changes for Agents）」**：
  - 自动以开启时刻为基线，跨文件逐行记录你的直接改动，在编辑器内以红/绿高亮与可折叠原文块展示。
  - 可针对**每一处源码改动**补充要求，也可在**源码或 PDF 正文上划词**添加定位批注（PDF 选区自动通过 SyncTeX 反查 `.tex` 文件、行号与章节）。
  - 一键生成结构化 Markdown 修订清单（包含项目目录、文件路径、行号、所在章节、Unified Diff 上下文、逐处要求与总体要求），直接粘贴给任意 AI Agent，无需人工口述「在第几章第几段改了哪里」。
- **安全不污染论文目录**：编译中间文件、PDF 缓存、历史备份与修订基线全部保存在 TeXloom 自身的 `.cache/` 目录中，绝不向你的论文 Git 仓库写入杂乱文件。

---

## 界面预览

### 修订模式：分栏实时编辑 + 内联对比 + 划词批注

![TeXloom 修订模式分栏视图](docs/revision-editor.png)

### 修订清单与 Agent 交办：结构化 Markdown 一键复制

![TeXloom 修订清单与 Agent 交办弹窗](docs/agent-handoff.png)

<details>
<summary>查看一键复制给 Agent 的 Markdown 示例</summary>

````markdown
# LaTeX 修订说明与修改要求

- 项目目录：`/path/to/your-thesis`
- 主文件：`main.tex`
- 修订汇总：涉及 1 个文件，1 处源码改动，1 条定位批注，1 条改动要求

## 总体要求

请根据以下改动和批注完善引言章节，保持学术表达精炼，不要修改已有公式编号与 \label。

## 按文件明细

### 1. `chapters/intro.tex`

#### 改动 1（修改 · 第 3 行 · 章节：研究背景与意义）

- **具体要求**：这里补充了全身动力学约束，请同步检查第 3 章的对应表述并统一术语。

```diff
@@ -3,1 +3,1 @@
 \section{研究背景与意义}
 
-本文提出了一种基于强化学习的控制方法，用于提升人形机器人在非结构化环境中的行走鲁棒性。
+本文提出了一种基于强化学习的控制方法，用于提升人形机器人在非结构化环境中的行走鲁棒性。并结合全身动力学约束提升了抗扰能力。
 
 现有方法大多依赖精确动力学模型，在复杂地形下稳定性有限。
```

#### 批注要求 1（第 5 行 · 章节：研究背景与意义）

- **定位原文**：
  > 现有方法大多依赖精确动力学模型，在复杂地形下稳定性有限。
- **具体要求**：补充 2 篇 2024–2025 年人形机器人强化学习相关文献引用。
````

</details>

---

## 核心特性

- **修订模式与 Agent 交办**：跨文件基线追踪、内联原文对比、单处改动还原（支持撤销）、单处/划词/PDF 选区批注、总体要求、Markdown 一键复制与 `.md` 导出、跨刷新持久化。
- **与外部工具/Agent 和谐共处**：外部修改自动热重载；若本地草稿与磁盘冲突，会保护草稿并引导「另存副本」或「载入磁盘版本」，绝不静默覆盖。
- **流畅的多文件 LaTeX 编辑**：基于 CodeMirror 6，提供中文输入法（IME）防抖自动保存、LaTeX 语法高亮、章节与环境折叠、`\cite` 文献键与 `\ref` 标签自动补全、文件树与文档大纲、最近 30 次保存历史还原。
- **连续 PDF 预览与双向同步**：基于 PDF.js 按需渲染与高分屏 DPR 适配；支持单页极速先行预览、源码/PDF 双向同步滚动、光标跟随、双击 PDF 跳回源码、`⌘/Ctrl` 单击源码定位 PDF；编译失败时保留上一次成功预览，缺图时明确提示文件名并支持一键重试。
- **跨平台开箱即用**：完整支持 **macOS、Ubuntu/Linux、Windows**，自动探测 TeX Live / MacTeX / MiKTeX 路径，内置 `npm run doctor` 环境一键体检。

---

## 多平台安装与配置教程

TeXloom 依赖两项本地环境：
1. **Node.js `>= 22.13.0`**
2. **本机 LaTeX 工具链**：`xelatex`、`latexmk`、`xdvipdfmx`、`synctex`（使用 `biblatex` 的项目还需 `biber`）

下文按操作系统分别给出**从零开始**的完整安装步骤。

---

### 一、安装 LaTeX（含中文 XeLaTeX 支持）与 Node.js

#### 1. Ubuntu / Debian Linux

**安装 LaTeX（推荐轻量完整中文套件，约 1.5 GB，比 `texlive-full` 快很多）：**

```bash
sudo apt update
sudo apt install -y \
  texlive-xetex \
  texlive-lang-chinese \
  texlive-science \
  texlive-bibtex-extra \
  texlive-latex-extra \
  latexmk \
  biber \
  fonts-noto-cjk
```

> 若论文使用了生僻宏包且磁盘充裕（约 6 GB），也可以直接安装完整版：
> ```bash
> sudo apt install -y texlive-full fonts-noto-cjk
> ```

**安装 Node.js 22 LTS：**

```bash
# 方式 A：通过 NodeSource 官方源安装（推荐）
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs

# 方式 B：使用 nvm
# curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
# nvm install 22
```

**验证安装：**

```bash
node -v        # 应 >= v22.13.0
xelatex --version
latexmk --version
synctex help | head -n 1
```

---

#### 2. Windows 10 / 11

**安装 LaTeX（强烈推荐方案 A：TeX Live，自带 Perl / `latexmk` / `xelatex` / `biber` / `synctex`，零额外折腾）：**

- **方案 A：安装 TeX Live for Windows（推荐）**
  1. 在 PowerShell 中使用 `winget` 安装（或从 [清华大学镜像站](https://mirrors.tuna.tsinghua.edu.cn/CTAN/systems/texlive/Images/) 下载 `texlive.iso` 双击 `install-tl-windows.bat` 安装）：
     ```powershell
     winget install --id TeXLive.TeXLive
     ```
  2. 安装完成后**重新打开终端**，TeX Live 会自动将 `C:\texlive\2025\bin\windows`（版本号以实际为准）加入系统 `PATH`。
  3. TeXloom 也会在启动时自动扫描 `C:\texlive\*\bin\windows`。

- **方案 B：使用 MiKTeX（轻量按需下载宏包）**
  1. 安装 MiKTeX 与 Strawberry Perl（`latexmk` 依赖 Perl）：
     ```powershell
     winget install --id MiKTeX.MiKTeX
     winget install --id StrawberryPerl.StrawberryPerl
     ```
  2. 打开 **MiKTeX Console** -> `Settings` -> 将 **Always install missing packages on-the-fly** 设为 `Always`（否则编译缺少中文宏包时会卡住）。
  3. 在 MiKTeX Console -> `Packages` 中搜索安装 `ctex`、`latexmk`、`biber`（如论文使用 biblatex）。

**安装 Node.js 22 LTS：**

```powershell
winget install --id OpenJS.NodeJS.LTS
```

> 安装完成后请**关闭并重新打开 PowerShell / Windows Terminal**，运行 `node -v` 确认版本 `>= v22.13.0`。

---

#### 3. macOS

**安装 LaTeX（MacTeX）：**

```bash
# 方式 A：通过 Homebrew 安装（推荐）
brew install --cask mactex

# 方式 B：从 https://tug.org/mactex/ 下载官方安装包 MacTeX.pkg
```

> 安装完成后重启终端，或执行 `export PATH="/Library/TeX/texbin:$PATH"`。TeXloom 启动时会自动附带 `/Library/TeX/texbin`。

**安装 Node.js 22 LTS：**

```bash
brew install node@22
# 或从 https://nodejs.org/ 下载 macOS 安装包
```

---

### 二、克隆、体检并启动 TeXloom

在 **macOS / Ubuntu / Windows (PowerShell)** 中执行以下命令：

```bash
git clone https://github.com/ultralyj/texloom.git
cd texloom
npm ci
npm run doctor
npm run build
npm run open
```

- `npm run doctor` 会自动检测 Node.js、`xelatex`、`latexmk`、`xdvipdfmx`、`synctex`、`biber` 以及当前项目配置，并在缺失时给出对应系统的安装命令。
- `npm run open` 会启动本地服务并自动打开浏览器访问 [http://127.0.0.1:4318](http://127.0.0.1:4318)（默认加载内置中文示例 `example/main.tex`）。

**一键启动脚本（配置好之后日常使用）：**
- **Windows**：双击 `start-texloom.bat`
- **Ubuntu / Linux**：运行 `./start-texloom.sh`
- **macOS**：双击 `启动TeXloom.command`（若同项目已在运行会直接唤起浏览器）

---

### 三、连接到你的论文 / LaTeX 项目

复制 `.env.example` 为 `.env`，填写你的本地论文目录与主 `.tex` 文件，保存后重启服务即可：

```bash
# macOS / Ubuntu
cp .env.example .env
```

```powershell
# Windows PowerShell
Copy-Item .env.example .env
```

编辑 `.env`（`.env` 已在 `.gitignore` 中，不会被提交到 Git）：

```ini
# macOS 示例
TEXLOOM_ROOT=/Users/yourname/papers/my-thesis
TEXLOOM_MAIN=thesis.tex
TEXLOOM_PORT=4318

# Ubuntu / Linux 示例
# TEXLOOM_ROOT=/home/yourname/papers/my-thesis
# TEXLOOM_MAIN=main.tex

# Windows 示例（可直接写反斜杠，无需额外转义）
# TEXLOOM_ROOT=C:\Users\yourname\papers\my-thesis
# TEXLOOM_MAIN=thesis.tex

# 可选：若 TeX 工具不在默认位置，可手动指定 bin 目录
# TEXLOOM_TEXBIN=C:\texlive\2025\bin\windows

# 可选：若使用自定义 Biber 二进制（如 Apple Silicon 原生编译版本）
# TEXLOOM_BIBER=/absolute/path/to/biber
```

> **说明**：主文件应位于 `TEXLOOM_ROOT` 根目录，支持 UTF-8 文本文件（单文件上限 5 MB）。

---

## 快捷键

界面会根据当前操作系统自动显示 `⌘`（macOS）或 `Ctrl`（Windows / Ubuntu）：

| 操作 | macOS | Windows / Ubuntu |
| --- | --- | --- |
| 保存所有已改动文件 | `⌘ S` | `Ctrl+S` |
| 保存并编译主文件 | `⌘ Enter` | `Ctrl+Enter` |
| **添加修订要求（修订模式）** | `⌘ ⇧ M` | `Ctrl+Shift+M` |
| **打开修订清单与 Agent 交办** | `⌘ ⇧ K` | `Ctrl+Shift+K` |
| 在 PDF 中定位光标 | `⌘ ⇧ J` 或 `⌘` 单击源码 | `Ctrl+Shift+J` 或 `Ctrl` 单击源码 |
| 从 PDF 定位到源码 | 双击 PDF 正文 | 双击 PDF 正文 |
| 按文件名查找项目文件 | `⌘ P` | `Ctrl+P` |
| 当前文件查找与替换 | `⌘ F` | `Ctrl+F` |
| 跳转到指定行 | `⌘ ⇧ G` | `Ctrl+Shift+G` |
| 加粗 / 斜体 / 行注释 | `⌘ B` / `⌘ I` / `⌘ /` | `Ctrl+B` / `Ctrl+I` / `Ctrl+/` |
| 收起或展开侧栏 | `⌘ ⇧ B` | `Ctrl+Shift+B` |
| 重置分栏宽度 | 双击分隔线 | 双击分隔线 |

---

## 架构、安全与数据说明

1. **实时编译管线**：服务端通过 Chokidar 监听项目文件变更（包括 AI Agent 在终端里做的修改），合并连续写入后调用 `latexmk` + `xelatex` + `biber`（按需）生成 `.xdv` 与 `.synctex.gz`，再用 `xdvipdfmx` 输出 PDF（长文档优先并行生成当前页，再切换为完整 PDF）。
2. **数据隔离**：初次打开可读取原项目已有的 `.output/<主文件名>.pdf`；所有新生成的编译产物、预览 PDF、日志、30 次文件历史和修订状态均保存在本仓库的 `.cache/<项目标识>/` 下，不向论文目录写入任何隐藏或临时文件。
3. **本地安全边界**：仅绑定回环地址 `127.0.0.1`，校验 `Host` / `Origin` / `Sec-Fetch-Site` 与自定义请求头，防止跨站写入；严格限制文件读写在项目根目录内且拒绝跟随符号链接；编译显式开启 `-no-shell-escape` 和 `-norc`。

---

## 常见问题排查

- **运行 `npm run doctor` 提示找不到 `latexmk` / `xelatex`**
  - 确认安装完 TeX Live / MiKTeX / MacTeX 后已**重启终端**。
  - 若自定义了安装目录，在 `.env` 中显式设置 `TEXLOOM_TEXBIN` 指向包含 `xelatex` 的目录。
- **Windows 上使用 MiKTeX 编译报错 `latexmk: Perl not found`**
  - `latexmk` 是 Perl 脚本，MiKTeX 不自带 Perl，安装 Strawberry Perl（`winget install --id StrawberryPerl.StrawberryPerl`）后重启终端即可；或者直接换用自带 Perl 的 **TeX Live for Windows**。
- **Ubuntu 上编译中文文档报错找不到中文字体（SimSun / Fandol 等）**
  - 确认已安装 `texlive-lang-chinese` 与 `fonts-noto-cjk`；在无 Windows 字体的 Linux 环境下，建议 `\documentclass[UTF8]{ctexart}` 或显式使用 `fontset=fandol` / `fontset=ubuntu`。
- **端口 `4318` 已被占用**
  - 修改 `.env` 中的 `TEXLOOM_PORT=4319` 后重启即可。
- **已有 PDF 但无法双击跳转回源码**
  - 双向定位依赖 `.synctex.gz`，点击右上角 **「编译」**（`⌘/Ctrl + Enter`）重新编译一次即可生成完整 SyncTeX 索引。

---

## 开发与测试

```bash
npm run dev          # 开发模式（Vite 中间件 + 本地 API）
npm test             # 运行单元测试（跨平台路径、Diff/修订、项目读写、SyncTeX 解析）
npm run build        # TypeScript 类型检查 + 生产构建
npm run test:browser # 运行 Playwright 端到端浏览器测试
```

> 浏览器测试在独立临时目录中运行，不会触碰你配置的论文项目。如需复用本机已有 Chromium / Edge，可通过环境变量指定路径，例如：
> `CHROMIUM_PATH="/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" npm run test:browser`

---

## 开源致谢

- 分栏交互参考 [Overleaf Community Edition](https://github.com/overleaf/overleaf)。
- 双向定位与编译后预览刷新参考 [LaTeX Workshop](https://github.com/James-Yu/LaTeX-Workshop)。
- 源码编辑基于 [CodeMirror 6](https://codemirror.net/)，PDF 渲染基于 [Mozilla PDF.js](https://mozilla.github.io/pdf.js/)。

## License

[MIT](./LICENSE)
