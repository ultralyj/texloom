<div align="center">
  <img src="public/mark.svg" alt="TeXloom" width="64" height="64" />
  <h1>TeXloom</h1>
  <p><strong>A Local-First Real-Time LaTeX Editor Built for AI Agent Collaboration</strong></p>
  <p>
    <a href="https://github.com/ultralyj/texloom/actions/workflows/ci.yml"><img src="https://github.com/ultralyj/texloom/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT" /></a>
    <img src="https://img.shields.io/badge/Node.js-%3E%3D22.13-339933?logo=node.js&logoColor=white" alt="Node.js >= 22.13" />
    <img src="https://img.shields.io/badge/Platform-macOS%20%7C%20Ubuntu%20%7C%20Windows-5740d5" alt="Platform: macOS | Ubuntu | Windows" />
  </p>
  <p>
    <a href="README.md">简体中文</a> | <b>English</b>
  </p>
  <p>
    <a href="#why-texloom-for-ai-agent-collaboration">Agent Workflow</a> ·
    <a href="#key-features">Key Features</a> ·
    <a href="#multi-platform-setup-guide">Setup Guide</a> ·
    <a href="#keyboard-shortcuts">Shortcuts</a> ·
    <a href="#troubleshooting">Troubleshooting</a>
  </p>
</div>

---

## Why TeXloom for AI Agent Collaboration?

When writing theses, papers, or technical reports together with local AI coding/writing agents (**Claude Code, Codex, Cursor, Antigravity, OpenCode**, etc.), cloud editors like Overleaf introduce constant sync friction, while plain code editors lack smooth live PDF inspection and structured review handoff.

**TeXloom** closes the loop between **human precision review** and **AI agent editing**:

```mermaid
flowchart LR
  A["1. Enable Revision Mode<br/>Read PDF & review LaTeX source"] --> B["2. Edit LaTeX directly<br/>or highlight Source / PDF to add instructions"]
  B --> C["3. Open Revision List<br/>Add overall notes & copy structured Markdown"]
  C --> D["4. Paste to AI Agent<br/>Agent edits local .tex / .bib / figures directly"]
  D --> E["5. TeXloom auto-reloads & compiles PDF<br/>Verify changes & start next round"]
  E --> A
```

- **Local-First, Zero Sync Overhead**: All `.tex`, `.bib`, and figure files stay directly on your local disk. Whenever an AI agent edits files or generates new figures, TeXloom detects the changes via Chokidar, hot-reloads the source, and triggers incremental recompilation.
- **Built-In Revision Mode (Track Changes for Agents)**:
  - Captures a clean pre-edit baseline across files the moment you toggle Revision Mode on, showing inline red/green diffs and collapsible original-text blocks directly in the editor.
  - Attach specific instructions to **each changed hunk**, or highlight any passage in the **LaTeX source or PDF preview** to leave an anchored requirement (PDF selections automatically resolve to `.tex` file, line number, and nearest section via SyncTeX).
  - One-click **Copy for Agent** generates a structured Markdown revision brief (project root, file paths, line numbers, section headings, unified diffs with context, per-change notes, anchored comments, and overall instructions) ready to paste into any AI agent.
- **Clean Thesis Repository**: Build artifacts, preview PDFs, logs, 30-version per-file backup history, and revision baselines are stored strictly inside TeXloom's own `.cache/` directory — never polluting your paper's Git repository.

---

## Preview

### Revision Mode: Split Editing, Inline Diffs & Anchored Instructions

![TeXloom Revision Mode Split View](docs/revision-editor.png)

### Revision Review & Agent Handoff: Structured Markdown Export

![TeXloom Revision Review and Agent Handoff Dialog](docs/agent-handoff.png)

<details>
<summary>View sample Markdown brief copied for an AI Agent</summary>

````markdown
# LaTeX 修订说明与修改要求

- 项目目录：`/path/to/your-thesis`
- 主文件：`main.tex`
- 修订汇总：涉及 1 个文件，1 处源码改动，1 条定位批注，1 条改动要求

## 总体要求

Please refine the Introduction based on the edits and annotations below. Keep the academic tone concise and preserve all existing equation labels.

## 按文件明细

### 1. `chapters/intro.tex`

#### 改动 1（修改 · 第 3 行 · 章节：研究背景与意义）

- **具体要求**：I added whole-body dynamics constraints here; please align the terminology in Chapter 3 accordingly.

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
- **具体要求**：Add 2 recent 2024–2025 references on RL for humanoid locomotion from our bibliography.
````

</details>

---

## Key Features

- **Revision Mode & Agent Handoff**: Multi-file baseline tracking, inline diff preview, per-hunk revert (undoable), per-hunk & source/PDF selection annotations, overall instructions, one-click Markdown copy & `.md` export, and full persistence across browser reloads.
- **External-Edit & Conflict Safety**: External edits from agents or scripts reload automatically; if an unsaved local draft conflicts with disk changes, TeXloom protects your draft and guides you to save a copy or reload disk contents without silent overwrites.
- **Multi-File LaTeX Editor**: Powered by CodeMirror 6 with IME-safe debounced autosave, custom LaTeX syntax highlighting, section/environment folding, `\cite` key & `\ref` label autocomplete, project file tree, live outline, and 30-step local file history.
- **Continuous PDF Preview & Two-Way Sync**: Powered by PDF.js with crisp high-DPR rendering, fast single-page preview on long documents, bidirectional scroll sync, cursor following, double-click PDF to jump to source, `Cmd/Ctrl + Click` source to locate in PDF, last-good-PDF retention on compile failure, and missing-figure retry notices.
- **Cross-Platform Ready**: Native support for **macOS, Ubuntu/Linux, and Windows** with automatic TeX Live / MacTeX / MiKTeX path discovery and a built-in `npm run doctor` diagnostic CLI.

---

## Multi-Platform Setup Guide

TeXloom requires two local prerequisites:
1. **Node.js `>= 22.13.0`**
2. **A local LaTeX toolchain**: `xelatex`, `latexmk`, `xdvipdfmx`, `synctex` (plus `biber` if your project uses `biblatex`)

Follow the step-by-step instructions for your operating system below.

---

### 1. Install LaTeX (with XeLaTeX & CJK Support) and Node.js

#### Ubuntu / Debian Linux

**Install LaTeX (recommended compact Chinese + science bundle, ~1.5 GB — much faster than `texlive-full`):**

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

> If your document relies on uncommon LaTeX packages and you have ~6 GB free disk space, you can install the full suite instead:
> ```bash
> sudo apt install -y texlive-full fonts-noto-cjk
> ```

**Install Node.js 22 LTS:**

```bash
# Option A: NodeSource official repository (recommended)
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs

# Option B: via nvm
# curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
# nvm install 22
```

**Verify installation:**

```bash
node -v        # >= v22.13.0
xelatex --version
latexmk --version
synctex help | head -n 1
```

---

#### Windows 10 / 11

**Install LaTeX (Option A — TeX Live is strongly recommended because it bundles Perl, `latexmk`, `xelatex`, `biber`, and `synctex` out of the box):**

- **Option A: TeX Live for Windows (Recommended)**
  1. Install via `winget` in PowerShell (or download `texlive.iso` from CTAN / a local mirror and run `install-tl-windows.bat`):
     ```powershell
     winget install --id TeXLive.TeXLive
     ```
  2. **Restart your terminal** after installation. TeX Live adds `C:\texlive\2025\bin\windows` (year depends on release) to `PATH`, and TeXloom also auto-scans `C:\texlive\*\bin\windows`.

- **Option B: MiKTeX (Lightweight on-demand package installer)**
  1. Install MiKTeX and Strawberry Perl (`latexmk` requires Perl):
     ```powershell
     winget install --id MiKTeX.MiKTeX
     winget install --id StrawberryPerl.StrawberryPerl
     ```
  2. Open **MiKTeX Console** -> `Settings` -> set **Always install missing packages on-the-fly** to `Always`.
  3. In **MiKTeX Console** -> `Packages`, install `ctex`, `latexmk`, and `biber` (if using `biblatex`).

**Install Node.js 22 LTS:**

```powershell
winget install --id OpenJS.NodeJS.LTS
```

> Close and reopen PowerShell / Windows Terminal, then verify `node -v` is `>= v22.13.0`.

---

#### macOS

**Install LaTeX (MacTeX):**

```bash
# Option A: via Homebrew (recommended)
brew install --cask mactex

# Option B: download MacTeX.pkg from https://tug.org/mactex/
```

> Restart your terminal after installing, or run `export PATH="/Library/TeX/texbin:$PATH"`. TeXloom automatically includes `/Library/TeX/texbin` at startup.

**Install Node.js 22 LTS:**

```bash
brew install node@22
# Or download the macOS installer from https://nodejs.org/
```

---

### 2. Clone, Run Health Check, Build & Launch

Run the following in **macOS / Ubuntu / Windows (PowerShell)**:

```bash
git clone https://github.com/ultralyj/texloom.git
cd texloom
npm ci
npm run doctor
npm run build
npm run open
```

- `npm run doctor` inspects Node.js, `xelatex`, `latexmk`, `xdvipdfmx`, `synctex`, `biber`, and your project config, printing OS-specific fix hints if anything is missing.
- `npm run open` starts the local server and opens [http://127.0.0.1:4318](http://127.0.0.1:4318) in your default browser (using the bundled `example/main.tex` until you configure `.env`).

**One-click daily launchers:**
- **Windows**: Double-click `start-texloom.bat`
- **Ubuntu / Linux**: Run `./start-texloom.sh`
- **macOS**: Double-click `启动TeXloom.command` (reuses an already-running instance for the same project)

---

### 3. Point TeXloom to Your LaTeX Project

Copy `.env.example` to `.env`, set your project root and main `.tex` file, and restart TeXloom:

```bash
# macOS / Ubuntu
cp .env.example .env
```

```powershell
# Windows PowerShell
Copy-Item .env.example .env
```

Edit `.env` (gitignored by default):

```ini
# macOS example
TEXLOOM_ROOT=/Users/yourname/papers/my-thesis
TEXLOOM_MAIN=thesis.tex
TEXLOOM_PORT=4318

# Ubuntu / Linux example
# TEXLOOM_ROOT=/home/yourname/papers/my-thesis
# TEXLOOM_MAIN=main.tex

# Windows example (standard backslashes work directly)
# TEXLOOM_ROOT=C:\Users\yourname\papers\my-thesis
# TEXLOOM_MAIN=thesis.tex

# Optional: override TeX binary folder if installed in a custom location
# TEXLOOM_TEXBIN=C:\texlive\2025\bin\windows

# Optional: custom Biber executable path (e.g., native Apple Silicon build)
# TEXLOOM_BIBER=/absolute/path/to/biber
```

> The main `.tex` file must reside in the root of `TEXLOOM_ROOT`. TeXloom supports UTF-8 source files up to 5 MB each.

---

## Keyboard Shortcuts

The UI automatically displays `⌘` on macOS and `Ctrl` on Windows / Ubuntu:

| Action | macOS | Windows / Ubuntu |
| --- | --- | --- |
| Save all modified files | `⌘ S` | `Ctrl+S` |
| Save and compile main file | `⌘ Enter` | `Ctrl+Enter` |
| **Add revision instruction (Revision Mode)** | `⌘ ⇧ M` | `Ctrl+Shift+M` |
| **Open Revision List & Agent Handoff** | `⌘ ⇧ K` | `Ctrl+Shift+K` |
| Locate cursor in PDF | `⌘ ⇧ J` or `⌘ + Click` source | `Ctrl+Shift+J` or `Ctrl + Click` source |
| Jump from PDF to source | Double-click PDF text | Double-click PDF text |
| Quick open project file | `⌘ P` | `Ctrl+P` |
| Find & replace in file | `⌘ F` | `Ctrl+F` |
| Go to line | `⌘ ⇧ G` | `Ctrl+Shift+G` |
| Bold / Italic / Toggle comment | `⌘ B` / `⌘ I` / `⌘ /` | `Ctrl+B` / `Ctrl+I` / `Ctrl+/` |
| Toggle sidebar | `⌘ ⇧ B` | `Ctrl+Shift+B` |
| Reset split pane width | Double-click divider | Double-click divider |

---

## Architecture, Security & Data Isolation

1. **Live Build Pipeline**: Chokidar watches your project directory (including edits made by AI agents in your terminal), batches rapid writes, runs `latexmk` + `xelatex` + `biber` (as needed) to produce `.xdv` and `.synctex.gz`, and converts to PDF via `xdvipdfmx` (rendering the current page in parallel for long documents before promoting the full PDF).
2. **Non-Intrusive Storage**: On first open, TeXloom can read an existing `.output/<main>.pdf`. All newly built PDFs, logs, 30-step per-file history snapshots, and revision baselines are kept under `.cache/<project-id>/` inside TeXloom itself.
3. **Local Security Model**: Binds exclusively to `127.0.0.1`, validates `Host` / `Origin` / `Sec-Fetch-Site` and custom headers against cross-site writes, confines file access strictly within `TEXLOOM_ROOT` without following symlinks, and compiles with `-no-shell-escape` and `-norc`.

---

## Troubleshooting

- **`npm run doctor` reports missing `latexmk` or `xelatex`**
  - Restart your terminal after installing TeX Live / MiKTeX / MacTeX so `PATH` refreshes.
  - If installed in a non-standard directory, set `TEXLOOM_TEXBIN` in `.env`.
- **Windows + MiKTeX fails with `latexmk: Perl not found`**
  - `latexmk` requires Perl. Install Strawberry Perl (`winget install --id StrawberryPerl.StrawberryPerl`) and restart your terminal, or switch to **TeX Live for Windows** (which bundles Perl).
- **Ubuntu fails to find Chinese fonts (`SimSun` / `Fandol`)**
  - Ensure `texlive-lang-chinese` and `fonts-noto-cjk` are installed, and use `\documentclass[UTF8]{ctexart}` (or `fontset=fandol` / `fontset=ubuntu`).
- **Port `4318` is already in use**
  - Change `TEXLOOM_PORT=4319` in `.env` and restart.
- **Double-clicking an existing PDF doesn't jump to source**
  - Two-way sync requires `.synctex.gz`. Click **Compile** (`⌘/Ctrl + Enter`) once to build SyncTeX data.

---

## Development & Testing

```bash
npm run dev          # Dev mode (Vite middleware + local Express API)
npm test             # Run unit tests (cross-platform paths, diff/revision, project I/O, SyncTeX)
npm run build        # TypeScript type check + production build
npm run test:browser # Run Playwright end-to-end browser tests
```

> Browser tests execute in an isolated temporary directory and never touch your configured project. You can point Playwright to an existing Chromium / Edge binary via `CHROMIUM_PATH`.

---

## Acknowledgments

- Split-pane editing workflow inspired by [Overleaf Community Edition](https://github.com/overleaf/overleaf).
- Bidirectional SyncTeX and build-refresh behavior inspired by [LaTeX Workshop](https://github.com/James-Yu/LaTeX-Workshop).
- Built with [CodeMirror 6](https://codemirror.net/) and [Mozilla PDF.js](https://mozilla.github.io/pdf.js/).

## License

[MIT](./LICENSE)
