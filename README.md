# ShowCode

**Live AI Coding Spectator, Reviewer & Content Recording Desktop Studio**  
**استوديو سطح المكتب لمشاهدة ومراجعة وتصوير أكواد وكلاء الذكاء الاصطناعي لحظياً**

<p align="center">
  <img src="build/icon.png" alt="ShowCode Icon" width="110" />
</p>

> Built with **Electron 44**, **React 19**, **Monaco Editor (100% Offline)**, **xterm.js**, **Framer Motion**, **Zustand**, and **Tailwind CSS v4**.

🌐 **Language / اللغة:** [English Documentation](#english) • [التوثيق العربي الكامل](#العربية)

---

<a id="english"></a>

## 🇬🇧 English

### Overview

**ShowCode** is a Windows desktop application that lets you **watch AI coding agents work live** as they read files, navigate across projects, run terminal commands, and write or refactor code — **reviewed accurately in real time** and **animated cleanly for content creation, demos, and livestreams**.

Whether you want to strictly review every line an AI writes (`Code X-Ray`, `Diff View`, `Project Dependency Graph`, `Git Line Stats`, `Activity Timeline`) or record high-impact coding videos (`Cinematic Recording Mode`, `Hacker Terminal Mode`, `Multi-Pane Terminal Grid`, character-by-character live typing), ShowCode adapts to both workflows seamlessly.

---

### Core Capabilities

#### 1. Multi-Agent Live Observation & Universal Watcher
ShowCode connects natively to AI coding agents without requiring manual copy-pasting:
- **Google Antigravity** — Live JSONL session tailing, automatic workspace & session discovery, turn inspection, and `agy` CLI integration.
- **Claude Code** — Live JSONL session tailing, one-click **HTTP Hooks** installer/uninstaller (via local built-in event server), and `claude` CLI integration.
- **OpenAI Codex** — Live JSONL session tailing, thread tracking, and `codex` CLI integration.
- **Universal File-System Watcher** — Watches workspace changes from *any* AI agent or editor on disk, with 3 filter modes:
  - `agent-only-when-connected` — Prioritizes clean agent events and filters redundant FS noise when an adapter is active.
  - `ignore-build-artifacts` — Automatically ignores `node_modules`, `dist`, `out`, `build`, caches, and compiler outputs.
  - `show-all` — Shows every filesystem change inside the workspace.
- **Connection Modes**:
  - `auto` — Automatically locks onto the active running agent.
  - `picker-auto` — Follows your active selection while keeping live discovery active.
  - `manual` — Pins a specific agent (`antigravity`, `claude-code`, `codex`) manually.
- **External Project Read Indicator**: If an agent temporarily reads a file from *another* project outside your current workspace, ShowCode avoids hijacking your active workspace and instead surfaces a floating external-read banner/card with a one-click option to inspect or switch to that project.

---

#### 2. Three Dedicated Display Modes

1. **Review Mode (`review`)**
   - Full IDE-grade Monaco Editor (100% offline worker bundle) with multi-tab support, active read/edit badges, read tab auto-close timers (`readTabCloseSeconds`), configurable max edit tabs (`maxEditTabs`), and zero-race model synchronization.
   - Collapsible and drag-resizable **Left/Right Sidebar** (Project Files Tree, Modified Files with `+added / -removed`, and Import Links), **Live Activity Timeline**, **Terminal Output Drawer**, **Status Card**, and **Stats Bar**.
2. **Cinematic Recording Mode (`cinematic` — `Ctrl+Shift+C`)**
   - Distraction-free recording canvas designed for screen capture, YouTube tutorials, and shorts/reels.
   - Built-in **Studio Controls**:
     - **Privacy Masking** — Masks sensitive paths/usernames automatically on screen.
     - **Aesthetic Gradient Frame** — Surrounds the editor with a clean studio backdrop.
     - **Focus Dimming** — Dims inactive UI regions so viewer eyes stay on the active code.
     - **Aspect Ratio Presets** — `Full`, `16:9` (Desktop Video), or `9:16` (Vertical Shorts / Reels / TikTok).
3. **Terminal Grid Mode (`terminal-grid` — `Ctrl+Shift+G`)**
   - Splits the workspace into a multi-pane live coding wall where multiple files type simultaneously or sequentially side by side:
     - **Adaptive Columns** — `auto` (responsive to container width so headers never cramp), `2`, `3`, or `4` columns.
     - **Overflow Modes**:
       - `replace-oldest` — Caps active tiles at `2`, `3`, `4`, `6`, or `8` panes and smoothly cycles older inactive files.
       - `scrollable` — **Unlimited panes** (50–100+ files preserved in session!) with viewport-aware lightweight text virtualization so off-screen panes consume minimal RAM while on-screen tiles stay fully interactive.
     - **3 Tile Styles**:
       - `terminal-frame` — Styled live terminal/code tiles with headers, diff counters, and status glow.
       - `raw-terminal` — High-density pure terminal text wall.
       - `monaco-split` — Full interactive Monaco editors inside each grid tile.
     - **Typing Concurrency** — `parallel` (multiple panes type at once) or `sequential` (one tile completes before the next starts).
     - **Active Pane Focus** — `auto-scroll` to active tile or `bring-to-top` priority pinning.
     - **Live Terminal Tile (`includeTerminalPane`)** — Optional dedicated terminal output tile embedded inside the grid.
     - **Per-Pane Controls** — Instant **Diff toggle**, **Expand to full modal** (`Esc` to exit), and individual close button.

---

#### 3. True Live Typing Engine & Hacker Mode (`Ctrl+Shift+H`)
- **True Character-by-Character Animation (`MonacoTypingController`)**: Code never just jumps onto screen in jarring blocks — edits animate smoothly line by line and character by character.
- **Large File Scaling (1,000–4,000+ lines)**:
  - `adaptive` speed strategy automatically scales animation throughput for large files so huge edits stay fast and smooth without freezing the UI.
  - `fixed` speed strategy keeps exact constant cadence.
  - **Speed Presets**: `0.5x`, `1x`, `2x`, `4x`, or `Instant` (`0`).
- **File Open Animation Modes**:
  - `edit-only` — Types when editing/creating files and opens reads cleanly.
  - `stream-all` — Streams both file reads and edits.
  - `hacker-only-stream` — Streams all files specifically when Hacker Mode is enabled.
- **Edit Replace Styles**:
  - `strike-then-type` — Briefly strikes through deleted lines before typing replacements.
  - `inline-diff-then-fade` — Highlights removed/added inline diff before fading cleanly.
  - `instant-clear-then-type` — Clears target block and types new lines immediately.
- **Parallel File Handling (`parallelMode`)**: `multi-pane`, `single-queue`, or `latest-only`.
- **Hacker Mode Effects**:
  - Optional automatic switch to a Hacker theme (`autoSwitchTheme`) with automatic restore of your previous theme (`previousTheme`) when toggled off.
  - **CRT Scanlines** overlay (`hackerScanlines`).
  - **Matrix Glyph Scramble** (`matrixScramble`) effect during typing.
  - **Operations Layout HUD & Live Ticker** (`operationsLayout` / `HackerOverlay`) with scrolling bottom status stream.
  - **Cascade Entrance Animations** (`hackerCascade`).
- **Synthesized Audio Engine**: Optional subtle keyboard/event sound feedback (`audio.enabled`) with adjustable volume (`0–100%`).

---

#### 4. Accurate Diff View & Git Line Stats
- **Side-by-Side & Unified Diff**: Click **Diff** in Review Mode tabs or any Terminal Grid tile to inspect exact old vs. new code cleanly using lossless line diffing (`diffEngine.ts` + `unifiedDiff.ts`) and Monaco `DiffEditor`.
- **Real Git Numstat Tracking (`gitDiffStats.ts`)**: Computes true workspace `+added / -removed` counts directly via Git so modified file counters match your real repository diff.

---

#### 5. Static Code X-Ray (Zero-AI Deterministic Code Anatomy)
- Toggle **Code X-Ray** (`codeXrayAnalyzer.ts` + `CodeXrayCard.tsx`) to understand any file's logic with **zero AI guessing or hallucination**:
  - Supports static symbol and line-role analysis (up to 5,000 lines per file) across `function`, `method`, `class`, `component`, `hook`, `struct`, `trait`, `enum`, `impl`, `interface`, `type`, and `const` declarations.
  - Click any line or symbol (plus an optional `xrayHoverEnabled` hover-trigger setting) to open the **Anatomy Card** showing:
    1. **What this symbol / line does** (bilingual EN/AR structured summary).
    2. **What it explicitly does NOT do** (guards against false assumptions).
    3. **Step-by-step Execution Flow**.
    4. **Variable Data Flow** (where declared, initial expression, used lines, whether returned).
    5. **Decision Paths** (`if`/`switch` branches and outcomes).
    6. **Side Effects** tagged by type (`state`, `network`, `storage-ipc`, `error`, `log`).
    7. **Project-Wide Callers & Callees** (differentiating `same-file`, `project-file`, `external`, and `builtin`, with clickable jump-to-file/line).
    8. **File Imports, Imported-By & External Packages**.
  - **Timeline Integration**: Click any event in the Activity Timeline (for example `Read L30-L100`) to inspect the event payload, highlight the exact read line range inside the code viewer, and trigger Code X-Ray right from the event modal.

---

#### 6. Interactive Project Dependency Graph (`ProjectGraphView`)
- Scans your real workspace (`projectAnalyzer.ts`) across TypeScript, JavaScript, React, Dart, Python, Rust, Go, Java, Kotlin, PHP, Ruby, CSS/SCSS/LESS, C/C++ headers, and JSON — respecting `tsconfig.json` path aliases and ignoring build artifacts.
- Displays exact verified totals (files count, total lines, language breakdown) and renders an interactive zoomable/pannable dependency graph (`Esc` to close) where clicking any node jumps straight to its inspection view.

---

#### 7. Session Discovery, Turn History & Live Replay
- **Per-Project Session Discovery (`sessionDiscovery.ts`)**: Automatically detects past and live sessions across **Antigravity**, **Claude Code**, and **OpenAI Codex** matching the selected project folder.
- **Sessions Picker**:
  - Group `by-agent` or `by-project`.
  - Filter `recent-5` or `active-only`.
  - Optional per-turn sub-list (`sessionPickerShowTurns`) showing numbered prompt summaries.
  - Configurable folder-open behavior: `auto-load-latest` (opens latest session automatically when choosing a folder) or `manual-pick`.
  - Configurable session switch behavior: `preserve-per-session` or `reset-on-switch`.
- **Fast Loading & Replay**:
  - Loads the **last 3 turns** quickly on open, with a single-click **Load Full Session** button for full history (`totalTurns` turns) and a **Replay Live Animation** button to re-watch edits animate from start to finish.
- **Activity Timeline (`ActivitySidebar.tsx`)**:
  - Toggle between **Sequential** chronological stream and **By-Request** (events grouped under each user turn prompt).
  - View event details in a rich Modal (`EventDetailModal`) or inline panel (`timelineDetailView`: `modal` / `inline`).

---

#### 8. Direct CLI Chat Panel & Embedded Agent Dock
Control and converse with your AI agents **without leaving ShowCode**:

##### A. Direct CLI Chat (`CliChatPanel.tsx`)
- Supports **Claude Code (`claude`)**, **OpenAI Codex (`codex`)**, and **Google Antigravity (`agy`)**.
- **Flexible Docking**: Dock and drag-resize on the **Right**, **Left**, or **Bottom** (`cliChatPosition`) with instant quick-switch icons in the panel header. When docked on the Left, ShowCode automatically swaps the Activity Timeline to the opposite side to prevent overlap.
- **Live Streaming & Transparency**: Streams assistant text, `thinking` reasoning blocks, and tool calls live as they arrive.
- **Model Switcher**: Dynamically queries `agy models` for Antigravity, provides curated aliases for Claude & Codex, and accepts custom model names.
- **Execution Modes**: Switch between `default`, `plan`, and `auto` (e.g., auto-approval / `--approve-for-me` support where applicable).
- **Explicit Target Folder Bar**: Always displays the exact directory (`cwd`) the CLI command will run against, with one-click folder switching.
- **Saved Chat History & Session Resume**: Browse past ShowCode conversations and import/resume existing Antigravity, Claude Code, and Codex sessions in the same project.
- **Built-in Auth & Login**: Detects login state (`checkCliAuthStatus`) and lets you trigger authentication right from inside the chat panel.
- **Health Check, One-Click Installer & Repair (`cliInstaller.ts`)**:
  - Automatically runs `--version` checks across `claude`, `codex`, and `agy` (using Windows-safe executable resolution preferring `.exe`/`.cmd`/`.bat`/`.ps1` over extensionless npm shims, and `stdin` prompt piping so multi-word and Arabic prompts never break on `cmd.exe`).
  - If a CLI is missing or broken, displays a live-streaming **Installer / Repair Card** with real-time terminal output, elapsed timer, **Cancel**, **Open in External PowerShell**, and a **Relaunch ShowCode** button after installation.

##### B. Windows GUI Side-by-Side Split & Embedded ConPTY Terminal (`AgentDockPanel.tsx`)
- **Native Windows Side-by-Side Docking (`windowDocker.ts`)**:
  - Automatically detects open **Antigravity**, **Claude Code**, **Codex**, or any desktop window on Windows via a quick window picker.
  - Docks ShowCode and the chosen external agent window cleanly **side-by-side** on the **Left** or **Right** (`30%`, `35%`, `40%`, `50%`), supports live mouse divider drag-resizing (`dockLiveResize`), automatically syncs minimize/restore state, and provides a Show/Hide toggle.
- **Embedded Interactive ConPTY Terminal (`EmbeddedCliTerminal.tsx` + `conptyManager.ts`)**: Full `xterm.js` interactive terminal tabs inside ShowCode for `claude`, `codex`, `agy`, or system shell.

---

#### 9. Themes, Typography & Full Bilingual Support (`EN` / `AR`)
- **Full Bilingual UI (`translations.ts`)**: Instant switch between **English (LTR)** and **Arabic (RTL)** with 100% verified key parity across every screen, modal, tooltip, and X-Ray card.
- **10 Built-in Themes (`themes.ts`)** (each with synchronized UI CSS variables & Monaco Editor syntax theme):
  1. `Obsidian Dark` (Default)
  2. `Hacker Terminal (Green)`
  3. `Hacker Terminal (Amber)`
  4. `Tokyo Night`
  5. `Catppuccin Mocha`
  6. `Dracula`
  7. `GitHub Dark`
  8. `Monokai Pro`
  9. `Synthwave '84`
  10. `Clean Light`
- **4 Bundled Font Presets**: `JetBrains Mono`, `Fira Code`, `Cascadia Code`, `Consolas` with adjustable font size and ligatures toggle.

---

#### 10. Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl + Shift + C` | Toggle **Review Mode** / **Cinematic Mode** |
| `Ctrl + Shift + G` | Toggle **Review Mode** / **Terminal Grid Mode** |
| `Ctrl + Shift + H` | Toggle **Hacker Mode** |
| `Ctrl + ,` | Open / Close **Settings Modal** |
| `Enter` | Send message in **CLI Chat** |
| `Shift + Enter` | Insert new line in **CLI Chat** |
| `Esc` | Close active modal, Project Graph, or expanded Grid tile |

---

### Installation & Running (Windows x64)

#### Option 1: End Users (Pre-built Windows Binaries)
Download either version from [GitHub Releases (`v0.1.0`)](https://github.com/hazoza90-hub/Show_Code/releases/tag/v0.1.0):
- **`ShowCode-0.1.0-Setup.exe`** — Standard NSIS Windows Installer (custom install folder, Start Menu & Desktop shortcuts, uninstaller).
- **`ShowCode-0.1.0-Portable.exe`** — Standalone portable executable, runs directly with no installation required.

#### Option 2: Build & Run from Source
**Prerequisites:** Windows 10/11 (x64), Node.js `>= 22` (uses `--experimental-strip-types` for test suite), npm, and Git.

```powershell
# 1. Clone the repository
git clone https://github.com/hazoza90-hub/Show_Code.git
cd Show_Code

# 2. Install dependencies
npm install

# 3. Start development mode (Electron + Vite HMR)
npm run dev

# 4. Run typechecking & unit test suite (66 tests across 32 suites)
npm run typecheck
npm test

# 5. Build production bundle
npm run build

# 6. Package Windows Setup + Portable .exe into release/
npm run dist:win
```

Additional packaging scripts:
- `npm run dist:portable` — Builds Portable `.exe` only.
- `npm run dist:setup` — Builds NSIS Setup `.exe` only.

---

### Project Structure

```text
show_code/
├── build/                      # App icons (icon.ico, icon.png)
├── scripts/
│   └── generate-icon.mjs       # Zero-dependency PNG + multi-size ICO icon generator
├── src/
│   ├── main/
│   │   ├── index.ts            # Electron BrowserWindow lifecycle, IPC & cleanup
│   │   ├── bus/                # UnifiedEventBus (event stream & replay history)
│   │   ├── store/              # Persistent JSON settingsStore
│   │   ├── ipc/                # All Electron IPC handlers
│   │   └── agents/
│   │       ├── adapters/       # Antigravity, Claude Code, Codex, Universal FS adapters
│   │       ├── parsers/        # Per-agent JSONL transcript parsers
│   │       ├── cliChatRunner.ts
│   │       ├── cliInstaller.ts
│   │       ├── conptyManager.ts
│   │       ├── windowDocker.ts
│   │       ├── codeXrayAnalyzer.ts
│   │       ├── projectAnalyzer.ts
│   │       ├── sessionDiscovery.ts
│   │       ├── gitDiffStats.ts
│   │       ├── fileSnapshotCache.ts
│   │       ├── localEventServer.ts
│   │       └── orchestrator.ts
│   ├── preload/                # Context-isolated window.showCode API bridge
│   ├── renderer/src/
│   │   ├── components/         # Layout, Editor, Grid, Panels, Graph, X-Ray, Settings
│   │   ├── i18n/               # Full EN & AR translations + hook
│   │   ├── lib/                # Typing controller, diff engines, highlighter, sound, Monaco setup
│   │   ├── store/              # Zustand global app & session store
│   │   └── styles/             # 10 theme palettes + global scanlines/layout CSS
│   └── shared/                 # Shared TypeScript types, IPC channels, defaults, diff & grouping
└── tests/                      # 32 test suites (66 unit & integration tests)
```

---

<a id="العربية"></a>

## 🇪🇬 العربية

### نظرة عامة

**ShowCode** هو تطبيق سطح مكتب لويندوز صُمّم خصيصاً لتقدر **تشاهد وكلاء البرمجة بالذكاء الاصطناعي وهم شغالين لايف** أثناء قراءة الملفات، والتنقل بين المشاريع، وتشغيل أوامر الترمينال، وكتابة الأكواد وتعديلها — مع **مراجعة دقيقة لحظة بلحظة** و**عرض بصري احترافي للتصوير والشرح والبث المباشر**.

سواء هدفك الأساسي مراجعة كل سطر يكتبه الذكاء الاصطناعي بدقة (`تشريح الكود Code X-Ray`، `مقارنة التعديلات Diff`، `خريطة علاقات المشروع`، `إحصائيات Git الحقيقية`، `سجل الأحداث الحي`) أو تسجيل فيديوهات ومحتوى برمجي بمظهر احترافي (`الوضع السينمائي`، `وضع الهاكر`، `شبكة الترمينال المتوازية`، والكتابة حرفاً بحرف)، التطبيق يغطي الجانبين بدون أي تنازلات.

---

### المميزات التفصيلية الكاملة

#### 1. دعم عدة وكلاء ذكاء اصطناعي ومراقبة شاملة للملفات
يتصل ShowCode مباشرة بالوكلاء بدون الحاجة لأي نسخ أو لصق يدوي:
- **Google Antigravity** — متابعة حية لسجلات الجلسات (JSONL)، اكتشاف تلقائي لمجلدات المشاريع والجلسات، استعراض الطلبات (Turns)، وتكامل مع أداة `agy` CLI.
- **Claude Code** — متابعة حية لسجلات الجلسات، تثبيت وإلغاء تثبيت **Claude HTTP Hooks** بضغطة زر عبر خادم أحداث محلي مدمج، وتكامل مع أداة `claude` CLI.
- **OpenAI Codex** — متابعة حية للجلسات، تتبع الخيوط (Threads)، وتكامل مع أداة `codex` CLI.
- **مراقب نظام الملفات الشامل (Universal FS Watcher)** — يلتقط تعديلات أي إيجنت أو محرر على القرص مع 3 أنماط فلترة:
  - `agent-only-when-connected`: يعتمد على أحداث الإيجنت النظيفة ويمنع الضوضاء عند اتصال الإيجنت.
  - `ignore-build-artifacts`: يتجاهل تلقائياً مجلدات البناء والكاش مثل `node_modules` و `dist` و `out` و `build`.
  - `show-all`: يعرض كل تغييرات الملفات داخل مجلد المشروع.
- **أوضاع الاتصال (`connectionMode`)**:
  - `auto`: متابعة تلقائية لأحدث إيجنت شغال حالياً.
  - `picker-auto`: متابعة حسب اختيارك مع استمرار الاكتشاف الحي.
  - `manual`: تثبيت المتابعة على إيجنت محدد (`Antigravity` أو `Claude Code` أو `Codex`).
- **مؤشر القراءة من مشروع خارجي**: إذا قرأ الإيجنت ملفاً من *مشروع آخر* خارج مجلدك الحالي، التطبيق لا يخلط المشروعين ولا يبدّل واجهتك خطأً؛ بل يظهر لك شريطاً/بطاقة جانبية بالملفات المقروءة مع زر اختياري للانتقال لذلك المشروع بضغطة واحدة.

---

#### 2. ثلاثة أوضاع عرض متكاملة

1. **وضع المراجعة (`review`)**
   - محرر **Monaco Editor** كامل (يعمل 100% أوفلاين بالعمال المدمجين) مع شريط تبويبات متعدد، شارات القراءة/التعديل، إغلاق تلقائي مؤقت لتبويبات القراءة (`readTabCloseSeconds`)، وحد أقصى لتبويبات التعديل (`maxEditTabs`).
   - أشرطة جانبية قابلة للطي والسحب بالماوس لتغيير الحجم: شجرة ملفات المشروع، قائمة الملفات المعدلة بأرقام `+إضافة / -حذف`، روابط الاستيراد، سجل الأحداث الحي، مخرجات الترمينال، بطاقة الحالة، وشريط الإحصائيات.
2. **الوضع السينمائي للتصوير (`cinematic` — `Ctrl+Shift+C`)**
   - واجهة صافية خالية من التشتيت مخصصة لتسجيل الفيديوهات والريلز والشروحات.
   - أدوات استوديو مدمجة (`Studio Settings`):
     - **إخفاء المسارات الحساسة (Privacy Masking)** — إخفاء أسماء المستخدمين والمسارات الخاصة تلقائياً أثناء التصوير.
     - **إطار جمالي متدرج (Aesthetic Frame)**.
     - **تعتيم التركيز (Focus Dimming)** — خفض سطوع العناصر الجانبية لإبراز الكود الجاري كتابته.
     - **أبعاد التصوير (Aspect Ratio)** — `ملء الشاشة (Full)` أو `16:9` (يوتيوب وسطح المكتب) أو `9:16` (شورتس وريلز وتيك توك).
3. **شبكة الترمينال المتوازية (`terminal-grid` — `Ctrl+Shift+G`)**
   - تقسم الشاشة إلى عدة نوافذ متجاورة تعرض كتابة وتعديل عدة ملفات بالتوازي وكأنها غرف عمليات/ترمينال حي:
     - **تحكم ذكي في الأعمدة (`columns`)**: `تلقائي (auto)` يتكيف مع عرض المساحة المتاحة حتى لا تتداخل الأزرار، أو تثبيت `2` أو `3` أو `4` أعمدة.
     - **نمط التمدد والعدد (`overflowMode`)**:
       - `replace-oldest`: حد أقصى للعرض (`2`، `3`، `4`، `6`، أو `8` نوافذ) مع استبدال أقدم نافذة غير نشطة.
       - `scrollable`: **بدون حد أقصى لعدد الملفات** (يحتفظ بـ 50–100+ ملف معدّل!) مع تخفيف ذكي لاستهلاك الرام بحيث تكون النوافذ المرئية على الشاشة نشطة بالكامل والنوافذ خارج مجال الرؤية نصاً خفيفاً إلى أن تمر إليها بالتمرير.
     - **3 أشكال لنوافذ الشبكة (`paneStyle`)**: `terminal-frame` (إطار ترمينال أنيق)، `raw-terminal` (نص ترمينال خام عالي الكثافة)، و `monaco-split` (محرر موناكو كامل داخل كل خلية).
     - **تزامن الكتابة (`typingConcurrency`)**: `parallel` (كتابة متوازية في عدة نوافذ معاً) أو `sequential` (إنهاء نافذة ثم الانتقال للتالية).
     - **تركيز النافذة النشطة (`activePaneFocus`)**: `auto-scroll` (تمرير تلقائي للخلية النشطة) أو `bring-to-top` (رفع النشطة للأعلى).
     - **نافذة الترمينال داخل الشبكة (`includeTerminalPane`)**: خيار إظهار أو إخفاء خلية مخرجات الترمينال وسط الشبكة.
     - **أزرار داخل كل خلية**: تبديل فوري لعرض **Diff / مقارنة**، **تكبير النافذة لملء الشاشة** (`Esc` للإغلاق)، أو إغلاق الخلية.

---

#### 3. محرك الكتابة الحية حرفاً بحرف ووضع الهاكر (`Ctrl+Shift+H`)
- **كتابة حقيقية حرفاً بحرف (`MonacoTypingController`)**: الأكواد لا تقفز ككتلة واحدة مزعجة؛ بل تُكتب وتُعدَّل تدريجياً سطراً بسطر وحرفاً بحرف.
- **التعامل السلس مع الملفات الضخمة (1,000 إلى 4,000+ سطر)**:
  - استراتيجية سرعة `adaptive` (تكيفية) تضبط وتيرة الكتابة للملفات الكبيرة حتى يظل العرض سريعاً وسلساً بدون أي تهنيج، أو `fixed` للثبات.
  - **5 سرعات جاهزة**: `0.5x`، `1x`، `2x`، `4x`، و `فوري (Instant)`.
- **أنماط حركة فتح الملفات (`fileOpenAnimation`)**: `edit-only` (الأنيميشن عند التعديل والإنشاء فقط)، `stream-all` (بث حتى عند القراءة)، و `hacker-only-stream` (بث القراءة في وضع الهاكر فقط).
- **أساليب استبدال الكود (`editReplaceStyle`)**:
  - `strike-then-type`: شطب السطور القديمة ثم كتابة الجديدة مكانها.
  - `inline-diff-then-fade`: إظهار مقارنة سطرية واضحة قبل التثبيت.
  - `instant-clear-then-type`: مسح المقطع فوراً ثم كتابة الكود الجديد.
- **معالجة الملفات المتزامنة (`parallelMode`)**: `multi-pane` أو `single-queue` أو `latest-only`.
- **تأثيرات وضع الهاكر (`Hacker Mode`)**:
  - خيار التبديل التلقائي لثيم الهاكر واستعادة ثيمك السابق فور الإيقاف.
  - خطوط مسح الشاشات القديمة **CRT Scanlines**.
  - تأثير تشفير الحروف السريع **Matrix Scramble** قبل استقرار الأحرف.
  - **لوحة عمليات الهاكر والشريط السفلي الحي (`HackerOverlay`)** مع حركات دخول متتابعة (`hackerCascade`).
- **محرك صوتي اختياري**: مؤثرات كتابة ونشاط مدمجة يمكن تفعيلها والتحكم في مستوى صوتها (`0–100%`).

---

#### 4. مقارنة التعديلات (Diff) وإحصائيات Git الحقيقية
- **عرض المقارنة الموحد وجنباً إلى جنب (`Diff / مقارنة`)**: متاح في وضع المراجعة وكل خلية في شبكة الترمينال لمقارنة الكود القديم بالجديد سطراً بسطر بدون فقد أي حرف.
- **إحصائيات خطوط Git الفعلية (`gitDiffStats.ts`)**: حساب دقيق لأرقام `+المضاف / -المحذوف` من مستودع Git مباشرة لتتطابق الأرقام مع حالة المشروع الحقيقية.

---

#### 5. وضع تشريح الكود (Code X-Ray — تحليل ثابت بصفر تخمين وبدون AI)
- فعّل زر **تشريح الكود (`Code X-Ray`)** لفهم منطق كل دالة وكل سطر في الكود **تحليلاً ثابتاً 100% بدون أي ذكاء اصطناعي أو تخمين أو اختراع** (`codeXrayAnalyzer.ts` + `CodeXrayCard.tsx`):
  - يدعم تحليل الرموز (`function`, `method`, `class`, `component`, `hook`, `struct`, `trait`, `enum`, `impl`, `interface`, `type`, `const`) وأدوار السطور حتى **5,000 سطر** في الملف.
  - اضغط على أي سطر أو دالة (مع خيار تفعيل التمرير بالماوس من الإعدادات `xrayHoverEnabled`) لتظهر بطاقة التشريح الجانبية متضمنة:
    1. **ماذا يفعل هذا السطر / هذه الدالة** (ملخص واضح بالعربية أو الإنجليزية).
    2. **ما لا يفعله صراحةً** لمنع أي لبس.
    3. **خطوات التنفيذ بالترتيب** (مطوية وقابلة للفتح).
    4. **مسار المتغيرات** (سطر التعريف، القيمة الابتدائية، سطور الاستخدام، وهل يُرجع في النتيجة).
    5. **مسارات القرار والشروط** (`if` / `switch`).
    6. **التأثيرات الجانبية (Side Effects)**: حالة (`state`)، شبكة (`network`)، تخزين/IPC، أخطاء، أو طباعة سجلات.
    7. **من يستدعي الدالة وماذا تستدعي** داخل نفس الملف أو من ملفات المشروع أو حزم خارجية مع إمكانية الانتقال المباشر بالضغط.
    8. **واردات الملف ومن يستورده**.
  - **التكامل مع سجل الأحداث الحي**: عند الضغط على أي حدث قراءة في السجل (مثل `Read L30-L100`)، يظلّل المحرر نطاق السطور المقروء تحديداً ويتيح تشغيل تشريح الكود مباشرة من نافذة تفاصيل الحدث.

---

#### 6. خريطة المشروع التفاعلية (`ProjectGraphView`)
- فحص شامل وحقيقي لمجلد المشروع (`projectAnalyzer.ts`) يدعم ملفات TypeScript و JavaScript و React و Dart و Python و Rust و Go و Java و Kotlin و PHP و Ruby و CSS/SCSS/LESS و C/C++ و JSON، مع قراءة اختصارات المسارات من `tsconfig.json`.
- يعرض الأرقام الفعلية للملفات والأسطر وتوزيع اللغات وشجرة علاقات الاستيراد والارتباط كاملة مع دعم التكبير والتصغير والتحريك بالماوس (`Zoom & Pan`) والانتقال لأي ملف عند الضغط عليه.

---

#### 7. اكتشاف الجلسات وسجل الطلبات وإعادة العرض الحي
- **اكتشاف متعدد الوكلاء لكل مشروع (`sessionDiscovery.ts`)**: يستخرج تلقائياً جلسات **Antigravity** و **Claude Code** و **Codex** المرتبطة بمجلد المشروع المختار.
- **قائمة الجلسات المخصصة (Sessions Picker)**:
  - التجميع **حسب الإيجنت** أو **حسب المشروع**.
  - الفلترة بين **آخر الجلسات** أو **النشط حالياً فقط**.
  - عرض الطلبات الفردية داخل الجلسة (`sessionPickerShowTurns`).
  - خيار السلوك عند اختيار مجلد مشروع: **تحميل آخر جلسة تلقائياً (`auto-load-latest`)** أو الاختيار اليدوي، وخيار حفظ أو تصفير الحالة عند التبديل بين الجلسات.
- **تحميل ذكي وسريع**: يحمّل افتراضياً **آخر 3 طلبات** لسرعة الفتح، مع زر **عرض الجلسة بالكامل** وزر **إعادة العرض الحي** لمشاهدة التعديلات تتحرك من البداية.
- **سجل الأحداث الحي (`ActivitySidebar`)**: زر تبديل فوري بين العرض **المتتابع** والعرض **حسب كل طلب (By-Request)** لتجميع أحداث كل سؤال/أمر تحت عنوانه.

---

#### 8. شات الـ CLI المباشر ولوحة ربط الإيجنت المدمجة

##### أ. شات الـ CLI المباشر (`CliChatPanel.tsx`)
تحدث مباشرة مع **Claude Code (`claude`)** و **OpenAI Codex (`codex`)** و **Antigravity (`agy`)** من داخل ShowCode:
- **موضع مرن وقابل للسحب بالماوس**: ضعه على **اليمين** أو **اليسار** أو في **الأسفل** (`cliChatPosition`) عبر أزرار سريعة في الأعلى، وعند نقله لليسار ينتقل سجل الأحداث للجهة المقابلة تلقائياً منعاً للزحام.
- **بث حي كامل**: يعرض ردود النموذج، خطوات التفكير (`Thinking`)، واستدعاءات الأدوات لحظة بلحظة.
- **تبديل النماذج (`Model Switcher`) وأوضاع التنفيذ**: جلب قائمة النماذج الحية في `agy models`، واختصارات نماذج Claude و Codex، مع خانة نموذج مخصص، وأزرار وضع التنفيذ (`عادي default` / `تخطيط plan` / `تعديل تلقائي auto`).
- **شريط مجلد التنفيذ الصريح**: يعرض دائماً المجلد الفعلي الذي سيعمل فيه الإيجنت مع إمكانية تغييره بضغطة زر.
- **أرشيف المحادثات واستكمال الجلسات**: تصفح محادثات ShowCode السابقة واستكمل أي جلسة مشروع قديمة من Antigravity أو Claude Code أو Codex.
- **تسجيل الدخول من داخل التطبيق**: فحص تلقائي لحالة تسجيل الدخول وزر تسجيل دخول مباشر.
- **الفحص الصحي والتثبيت والإصلاح بنقرة واحدة (`cliInstaller.ts`)**:
  - يفحص كل الأدوات (`claude`, `codex`, `agy`) عبر `--version` مع حل سليم لمسارات ويندوز التنفيذية (`.exe/.cmd/.bat/.ps1`) وتمرير الأوامر عبر `stdin` لضمان عدم تقطع الرسائل العربية أو متعددة الكلمات في `cmd.exe`.
  - إذا كانت أي أداة ناقصة أو معطلة، تظهر بطاقة **تثبيت / إصلاح** ببث حي لمخرجات التثبيت لحظياً مع عداد وقت، زر **إلغاء**، زر **فتح في نافذة PowerShell خارجية**، وزر **إعادة تشغيل ShowCode** بعد الاكتمال.

##### ب. تقسيم الشاشة مع نوافذ الويندوز + طرفية ConPTY المدمجة (`AgentDockPanel.tsx`)
- **ربط وتقسيم النوافذ الجانبي (`windowDocker.ts`)**: يكتشف نوافذ **Antigravity** و **Claude Code** و **Codex** أو أي نافذة مفتوحة عبر قائمة اختيار سريعة، ويقسمها جنباً إلى جنب مع ShowCode يميناً أو يساراً بنسبة `30%` أو `35%` أو `40%` أو `50%` مع سحب الفاصل بالماوس، مزامنة التصغير والاستعادة، وزر إظهار/إخفاء.
- **ترمينال تفاعلي مدمج (`EmbeddedCliTerminal`)**: تشغيل طرفية Windows ConPTY حقيقية (`xterm.js`) لـ `claude` أو `codex` أو `agy` داخل التطبيق.

---

#### 9. 10 ثيمات احترافية واللغة العربية الكاملة (`RTL`)
- **واجهة ثنائية اللغة 100% (العربية RTL / الإنجليزية LTR)** مع تطابق كامل في كل مفاتيح الترجمة (`tests/phase1.test.ts`).
- **10 ثيمات مصممة يدوياً** (لكل منها ألوان الواجهة + ألوان Monaco المتطابقة):
  `Obsidian Dark` • `Hacker Terminal (Green)` • `Hacker Terminal (Amber)` • `Tokyo Night` • `Catppuccin Mocha` • `Dracula` • `GitHub Dark` • `Monokai Pro` • `Synthwave '84` • `Clean Light`.
- **4 خطوط برمجية**: `JetBrains Mono` • `Fira Code` • `Cascadia Code` • `Consolas` مع التحكم في الحجم والـ Ligatures.

---

#### 10. اختصارات لوحة المفاتيح

| الاختصار | الوظيفة |
| :--- | :--- |
| `Ctrl + Shift + C` | التبديل بين **وضع المراجعة** و **الوضع السينمائي** |
| `Ctrl + Shift + G` | التبديل بين **وضع المراجعة** و **شبكة الترمينال** |
| `Ctrl + Shift + H` | تفعيل / إيقاف **وضع الهاكر** |
| `Ctrl + ,` | فتح / إغلاق **الإعدادات** |
| `Enter` | إرسال الرسالة في **شات الـ CLI** |
| `Shift + Enter` | سطر جديد في **شات الـ CLI** |
| `Esc` | إغلاق النوافذ المنبثقة أو خريطة المشروع أو تكبير خلية الشبكة |

---

### التثبيت والتشغيل (Windows x64)

#### للمستخدمين (نسخة ويندوز الجاهزة)
حمّل النسخة المناسبة لك من صفحة [GitHub Releases (`v0.1.0`)](https://github.com/hazoza90-hub/Show_Code/releases/tag/v0.1.0):
- **`ShowCode-0.1.0-Setup.exe`** — مثبت ويندوز قياسي (يسمح باختيار مسار التثبيت وإنشاء اختصار على سطح المكتب وقائمة ابدأ).
- **`ShowCode-0.1.0-Portable.exe`** — نسخة محمولة جاهزة للتشغيل الفوري بدون تثبيت.

#### للمطورين (التشغيل والبناء من الكود المصدري)
**المتطلبات:** ويندوز 10/11 (64-bit)، و Node.js `>= 22`، و npm، و Git.

```powershell
# 1. استنساخ المستودع
git clone https://github.com/hazoza90-hub/Show_Code.git
cd Show_Code

# 2. تثبيت الحزم
npm install

# 3. تشغيل وضع التطوير
npm run dev

# 4. فحص الأنواع وتشغيل الاختبارات (66 اختبار في 32 مجموعة)
npm run typecheck
npm test

# 5. بناء ملفات الإنتاج
npm run build

# 6. تغليف نسختي Setup و Portable داخل مجلد release/
npm run dist:win
```
