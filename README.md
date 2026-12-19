# ShowCode

**Live AI Coding Spectator, Reviewer, Code Guard & Content Recording Desktop Studio**  
**استوديو سطح المكتب لمشاهدة ومراجعة وفحص وتصوير أكواد وكلاء الذكاء الاصطناعي لحظياً**

<p align="center">
  <img src="build/icon.png" alt="ShowCode Icon" width="110" />
</p>

> Built with **Electron 44**, **React 19**, **Monaco Editor (100% Offline)**, **xterm.js**, **Framer Motion**, **Zustand**, and **Tailwind CSS v4**.  
> **195 / 195** automated tests passing across **59 suites** • **100% EN / AR (RTL)** parity • **0** hardcoded machine paths.

🌐 **Language / اللغة:** [English Documentation](#english) • [التوثيق العربي الكامل](#العربية) • [Screenshots / لقطات الشاشة](#screenshots)

---

<a id="screenshots"></a>

## Screenshots / لقطات الشاشة

> Captured live at `1440×900` from the built Windows executable using the portable full-feature Demo Workspace (`nova-stream-engine`).

| Review Mode & Live Typing | Code Guard (Static + Deep Check) | Live Agent Reasoning Flow |
| :---: | :---: | :---: |
| ![Review Mode](Screenshots/01-review-mode.png) | ![Code Guard](Screenshots/02-code-guard.png) | ![Reasoning Flow](Screenshots/03-reasoning-flow.png) |

| Side-by-Side Diff View | Terminal Grid Mode | Cinematic Recording Mode |
| :---: | :---: | :---: |
| ![Diff View](Screenshots/05-diff-view.png) | ![Terminal Grid](Screenshots/06-terminal-grid.png) | ![Cinematic Mode](Screenshots/07-cinematic-mode.png) |

| Orbital Hacker Swarm | Cinema Stream: World Grid (Red) | Cinema Stream: Path Flood (Soft Green) |
| :---: | :---: | :---: |
| ![Orbital Swarm](Screenshots/08-orbital-hacker-mode.png) | ![World Grid](Screenshots/09-cinema-world-grid.png) | ![Path Flood](Screenshots/10-cinema-path-flood.png) |

| Cinema Stream: Multi-Wall (3D) | Multi-Wall Center Core (Enlarged) | Cinema Stream: Vuln Matrix |
| :---: | :---: | :---: |
| ![Multi-Wall](Screenshots/11-cinema-multi-wall.png) | ![Multi-Wall Center](Screenshots/12-cinema-multi-wall-center.png) | ![Vuln Matrix](Screenshots/13-cinema-vuln-matrix.png) |

| Settings (Search + 8 Organized Tabs) | Full Arabic RTL Support |
| :---: | :---: |
| ![Settings](Screenshots/14-settings-general.png) | ![Arabic RTL World Grid](Screenshots/16-arabic-rtl-world-grid.png) |

---

<a id="english"></a>

## 🇬🇧 English

### Overview

**ShowCode** is a Windows desktop application built so you can **watch AI coding agents work live** as they read files, navigate across projects, run terminal commands, and write or refactor code — **strictly reviewed in real time** with deterministic zero-AI static audits (`Code Guard` + `12-tool Deep Language Check` + `Code X-Ray`) and **visualized cleanly** for demos, livestreams, and content creation (`Orbital Swarm`, `Cinema Stream Suite`, `Cinematic Recording Mode`, `Multi-Pane Terminal Grid`).

---

### Core Capabilities

#### 1. Multi-Agent Live Observation, Instant Detection & Strict Isolation
- **Supported Agents & Watchers**:
  - **Google Antigravity** (`agy`), **Claude Code** (`claude` + one-click HTTP Hooks), **OpenAI Codex** (`codex`), **OpenCode**, **Hermes Agent**, **ZadLoop**, **ZCode**, **VS Code Live Spotlight** (real-time editing + read/save focus), and **Universal FS Watcher** (`agent-only-when-connected` / `ignore-build-artifacts` / `show-all`).
- **Strict Session & Project Isolation**: Sessions from different editors or projects never collide; reading a file from another project surfaces a clean **External Project Read** banner/card instead of hijacking your active workspace.
- **Instant `fs.watch` Detection & Background System Tray Monitor**:
  - Optionally keep ShowCode running in the **Windows System Tray** (or start silently with Windows) to detect active AI coding projects and fire native **Windows notifications** with one-click jump directly into the live project.
- **Off-Thread Worker Architecture**: `sessionWorker.ts` and `analysisWorker.ts` keep session parsing, async `.gitignore` matching, project graphing, and Code Guard scanning off the UI thread for smooth, stutter-free project switching.

---

#### 2. Three Display Modes + Dedicated Hacker Suite

1. **Review Mode (`review`)**
   - Full offline **Monaco Editor** with multi-tab read/edit badges, configurable `readTabCloseSeconds` and `maxEditTabs`, resizable **Explorer / Changes / Links** sidebar, **Live Activity Timeline**, **Terminal Output Drawer**, **Status Card**, and **Stats Bar**.
2. **Cinematic Recording Mode (`cinematic` — `Ctrl+Shift+C`)**
   - Distraction-free canvas with **Privacy Masking**, **Gradient Frame**, **Focus Dimming**, and `Full` / `16:9` / `9:16` presets.
3. **Terminal Grid Mode (`terminal-grid` — `Ctrl+Shift+G`)**
   - Multi-pane live coding wall with adaptive columns (`auto`, `2`, `3`, `4`), `replace-oldest` or unlimited `scrollable` virtualization, `terminal-frame` / `raw-terminal` / `monaco-split` styles, `parallel` or `sequential` typing, `auto-scroll` / `bring-to-top`, optional embedded live terminal tile, and per-tile Diff / Expand / Close controls.
4. **Movie Hacker Mode Suite (`Ctrl+Shift+H` — Top Quick Dropdown & Dedicated Settings Tab)**
   - **Layout 1 — Orbital Swarm Mode (`orbital`)**:
     - Mother Robot core surrounded by inner-ring (`[3,2,3]` default bound to grid column setting) and outer-ring zoomable file tiles with lossless full-brightness syntax highlighting and `+added / -removed` counts (including `+0 -0` for read-only tiles).
     - Live flying mini-bot swarm per active file, cyber watermarks (pixel skull, lock, eye, terminal glyph), **current-step Reasoning Pill** sharing icons/colors with Reasoning Flow, and zoom/fit controls (`replace-oldest` or `zoom-canvas`).
   - **Layout 2 — Cinema Stream Mode (`cinema-stream`)** with **4 selectable views**:
     - **World Grid (`world-grid`)**: Full-app crimson-red `01` world continent bitmap with all project files streaming seamlessly (`Packed Columns` or `Horizontal 01 Wall`).
     - **Path Flood (`path-flood`)**: Wall-to-wall dense relative project paths woven directly with real code lines, optional subtle tilt (`pathFloodTilt`, tilted default vs. straight), zero gaps, zero borders, and hover-pause action bar.
     - **Multi-Wall (`multi-wall`)**: 3 virtual monitors (**Code Matrix**, **Telemetry Core** with pixel skull + real live waveform + clickable events + clickable Code Guard issues, and **Terminal Stream**) with optional **3D Perspective** vs. flat framing; click anywhere on any monitor to enlarge fullscreen (`Esc` restores).
     - **Vuln Matrix (`vuln-matrix`)**: Gapless `01` binary rain with edge-to-edge code matrix and a **razor-thin glowing center spotlight strip** highlighting critical/security Code Guard errors in red (or the active edited line / highest warning) with hover action bar.
   - **Cinema Controls**:
     - **Theme Sync (`cinemaSyncTheme`)**: Automatically tints the app crimson red (`World Grid`) or calm soft phosphor green (`Path Flood` / `Multi-Wall` / `Vuln Matrix`) while active and restores your theme on exit — turn off to follow your currently selected app theme.
     - **Split Independent Speed Sliders**:
       - **Scroll Speed (`cinemaScrollSpeed`)**: `0.2x–8.0x` (river scroll & `01` rain only).
       - **Agent Action Speed (`cinemaAgentSpeed`)**: `0.2x–4.0x` (character-by-character typing, deleting, and lens scanning).
     - **Active File Flow Modes (`cinemaActiveMode`)**:
       - **Pin Active on Top (`pin-top`)**: Active files stay stationary at top in the view's exact native style until finished + cooldown.
       - **Scroll & Re-enter Top (`cycle-priority`)**: Active files scroll down live with the stream and keep re-entering first from the top every cycle until edits finish.
     - **Live Agent Presence Cursor**: Respects `agentPresence.style` (`robot-swarm` default with lens/wrench mini robot or `agent-companion` glowing logo circle), **green char-by-char typing**, **red strikethrough progressive deleting**, and **theme-matched reading lens** (no harsh mismatched blue).
     - **In-Place Hacker File & Diff Overlay**: Clicking **Open** or **Diff** inside Cinema Mode opens a themed overlay right inside Hacker Mode (`Code` / `Diff` tabs, copy path, `Esc` close) with an optional `Open in Editor` button.

---

#### 3. Code Guard — Static Audit, AI Rules & 12-Toolchain Deep Check
- **Fast Static Rules (`codeGuardAnalyzer.ts` + `codeGuardAiRules.ts` + `codeGuardBatch2Rules.ts`)**: Detects hardcoded secrets, empty catch blocks, circular dependencies, oversized files/functions, unused files, AI placeholders/TODOs, missing `.gitignore`/lockfile, silently skipped tests, and more — automatically excluding generated/translation/test files as configured.
- **Session vs. Whole Project Scope & Inline Ignore**: Switch between **All Project** and **Session Changes Only**, ignore/restore individual findings inside project `.showcode-rules.json`, and copy a cautious verification-first **AI Fix Prompt** (`EN` / `AR`).
- **Deep Language Check (`codeGuardDeepCheck.ts` — 12 Real Toolchains)**: Runs verified local checks (`tsc`, `ESLint`, `dart analyze`, `ruff`, `python AST`, `mypy`, `go vet`, `cargo check`, `dotnet`, `php`, `ruby`, `shellcheck`), handles `"files": []` TS project references, offers a verified streaming **one-click installer** for missing tools, and merges `DEEP` findings directly into the unified issue list & combined fix prompt.

---

#### 4. Reasoning Flow GUI, Code X-Ray, Diff & Project Graph
- **Live Agent Reasoning Flow (`ReasoningFlowView.tsx`)**: Visualize each turn's structured stages (**Prompt**, **Thinking**, **Search**, **Inspect**, **Edit**, **Command**, **Result**) in **Fullscreen**, **Side**, **Bottom**, or **Floating draggable/resizable window**.
- **Activity Timeline (`ActivitySidebar.tsx`)**: Switch seamlessly between **Sequential** and **By-Request** grouped views with burst collapsing, status badges, and **Replay Live**.
- **Static Code X-Ray (`codeXrayAnalyzer.ts`)**: Zero-AI deterministic anatomy card explaining what any symbol/line does, what it does NOT do, execution flow, data flow, branches, side effects, and cross-file callers/callees.
- **Side-by-Side & Unified Diff + Real Git Numstat**: Lossless diffing with real repository `+added / -removed` stats.
- **Interactive Project Dependency Graph (`ProjectGraphView`)**: Zoomable/pannable dependency graph across 10+ languages respecting `tsconfig.json` aliases.

---

#### 5. Direct CLI Chat, Windows Split Dock & Portable Demo Mode
- **Direct CLI Chat (`CliChatPanel.tsx`)**: Stream live chat with `claude`, `codex`, and `agy` docked Left/Right/Bottom, with model switching, execution modes, resume history, auth check, and live-streaming CLI installer/repair.
- **Native Windows Side-by-Side Split & Embedded ConPTY Terminal**: Dock ShowCode alongside Antigravity, Claude Desktop, Codex, or any desktop window with live mouse drag-resizing and embedded `xterm.js` shells.
- **Portable Full-Feature Demo Workspace (`demoWorkspace.ts`)**: Generates a real 22-file multi-language workspace (`nova-stream-engine`) plus companion workspace (`nova-shared-types`) inside `os.tmpdir()/showcode-demo` driving a staggered 2-turn demo across every feature (reads, edits, security alert, terminal fail exit 1 -> fix -> pass exit 0, external reads, multi-agent prompt, and idle transition).

---

#### 6. Settings, Themes, Typography & Shortcuts
- **8 Organized Settings Tabs** with live **Settings Search**: `General`, `Agents & Docking`, `Sessions & Review`, `Appearance & Themes`, `Hacker Mode`, `Typing & Grid`, `Code Guard`, `Studio & Audio`.
- **10 Built-in Themes** (`Obsidian Dark`, `Hacker Green`, `Hacker Amber`, `Tokyo Night`, `Catppuccin Mocha`, `Dracula`, `GitHub Dark`, `Monokai Pro`, `Synthwave '84`, `Clean Light`) + **4 Fonts** (`JetBrains Mono`, `Fira Code`, `Cascadia Code`, `Consolas`).
- **Full Bilingual UI**: Instant switch between **English (LTR)** and **Arabic (RTL)**.

| Shortcut | Action |
| :--- | :--- |
| `Ctrl + Shift + C` | Toggle **Review** / **Cinematic Mode** |
| `Ctrl + Shift + G` | Toggle **Review** / **Terminal Grid Mode** |
| `Ctrl + Shift + H` | Toggle **Hacker Mode** |
| `Ctrl + ,` | Open / Close **Settings Modal** |
| `Enter` / `Shift + Enter` | Send / Newline in **CLI Chat** |
| `Esc` | Close active overlay, modal, Project Graph, or enlarged monitor/tile |

---

### Installation & Running (Windows x64)

#### End Users (Pre-built Windows Binaries)
Download from [GitHub Releases (`v0.1.5`)](https://github.com/hazoza90-hub/Show_Code/releases/tag/v0.1.5):
- **`ShowCode-0.1.0-Setup.exe`** — NSIS Windows Installer (`117.81 MB`).
- **`ShowCode-0.1.0-Portable.exe`** — Standalone portable executable (`106.79 MB`).

#### Developers (Build from Source)
```powershell
git clone https://github.com/hazoza90-hub/Show_Code.git
cd Show_Code
npm install
npm run dev        # Development mode (Electron + Vite HMR)
npm run typecheck  # TypeScript checks (node + web)
npm test           # 195 tests across 59 suites
npm run build      # Production bundle
npm run dist:win   # Package Setup + Portable .exe into release/
```

---

<a id="العربية"></a>

## 🇪🇬 العربية

### نظرة عامة

**ShowCode** هو تطبيق سطح مكتب لويندوز يتيح لك **مشاهدة وكلاء البرمجة بالذكاء الاصطناعي لحظة بلحظة** أثناء قراءة الملفات والتنقل بين المشاريع وتشغيل أوامر الترمينال وكتابة الكود وتعديله — مع **مراجعة صارمة بدون تخمين** (`Code Guard` + `فحص عميق بـ 12 أداة لغة حقيقية` + `تشريح الكود Code X-Ray`) وعروض بصرية سينمائية احترافية (`المداري بالروبوتات`، `الجدار السينمائي` بـ 4 أنماط، `الوضع السينمائي`، و`شبكة الترمينال`).

---

### أبرز المميزات (شامل كل التحديثات حتى المرحلة 38)

#### 1. دعم عدة وكلاء، رصد فوري، وعزل صارم بين المشاريع
- **الوكلاء المدعومون**: **Google Antigravity**، **Claude Code** (+ HTTP Hooks بنقرة واحدة)، **OpenAI Codex**، **OpenCode**، **Hermes Agent**، **ZadLoop**، **ZCode**، **VS Code Live Spotlight**، ومراقب الملفات الشامل (**Universal FS Watcher**).
- **عزل تام بين الجلسات والمشاريع** مع بطاقة **المشروع الخارجي** عند قراءة ملف من مشروع آخر بدون خلط الجلستين.
- **مراقبة بالخلفية عبر شريط الساعة (`System Tray`)** وإشعارات ويندوز الفورية (`fs.watch`) مع انتقال فوري للمشروع النشط.
- **عمال منفصلون (`sessionWorker` / `analysisWorker`)** مع دعم `.gitignore` غير المتزامن لمنع التجمّد أو تسقيط الفريمات أثناء فتح المشاريع الكبيرة أو التبديل بينها.

#### 2. أوضاع العرض + باقة وضع الهكر الكاملة (`Ctrl+Shift+H`)
- **وضع المراجعة (`review`)**: محرر Monaco كامل أوفلاين، شجرة ملفات، مقارنات `Diff`، وسجل أحداث حي.
- **الوضع السينمائي (`cinematic` — `Ctrl+Shift+C`)**: إخفاء المسارات الحساسة، إطار استوديو، تعتيم التركيز، ومقاسات `Full` / `16:9` / `9:16`.
- **شبكة الترمينال (`terminal-grid` — `Ctrl+Shift+G`)**: خلايا متوازية بأعمدة متكيفة، وضع غير محدود (`scrollable`)، وتكبير/مقارنة داخل كل خلية.
- **الوضع المداري بالروبوتات (`orbital`)**: روبوت أم في المنتصف، روبوتات صغيرة تطير للملفات، شريط خطوة التفكير الحالية بأيقونات وألوان `Reasoning Flow`، إضاءة كاملة للحلقة الخارجية مع تلوين الكود وأرقام `+إضافة / -حذف` (`+0 -0` للمقروء)، ربط افتراضي `[3,2,3]` بتخطيط الشبكة، والتكبير/التصغير (`Zoom Canvas`).
- **الجدار السينمائي (`cinema-stream`) — 4 أنماط كاملة**:
  1. **خريطة العالم (`world-grid`)**: خريطة قارات `01` حمراء متوهّجة مع تدفق كل ملفات المشروع بدون سقف.
  2. **طوفان المسارات (`path-flood`)**: مسارات ملفات المشروع مدمجة مباشرة مع سطور الكود الحقيقية بدون فراغات ولا حدود مع خيار الميلان (`مائل خفيف` افتراضي / `مستقيم`).
  3. **جدار الشاشات (`multi-wall`)**: 3 شاشات افتراضية (مصفوفة الكود، قلب المؤشرات بجمجمة بكسلية ورسم بياني وأحداث ومشاكل Code Guard قابلة للضغط، وسجل التيرمينال الحقيقي) بمنظور ثلاثي الأبعاد افتراضي أو مسطّح، وتكبير أي شاشة بالضغط في أي مكان داخلها (`Esc` للرجوع).
  4. **مصفوفة الثغرة (`vuln-matrix`)**: مطر `01` وكود متلاصق بعرض الشاشة مع **شريط أفقي رفيع مضيء** يبرز أخطاء الأمان بالأحمر أو السطر النشط.
- **تحكم متقدم داخل الجدار السينمائي**:
  - **ربط ثيم التطبيق بالنمط (`cinemaSyncTheme`)**: أحمر لخريطة العالم، أخضر فسفوري هادئ للأنماط الثلاثة الأخرى، أو ألوان ثيمك الحالي عند إغلاق الربط.
  - **شريطا سرعة منفصلان**: **سرعة نزول الأكواد** (`0.2x–8.0x`) و**سرعة تعديل وقراءة الإيجنت** (`0.2x–4.0x`).
  - **خيارا حركة الملفات النشطة**: **تثبيت النشط فوق** (افتراضي) أو **نزول مع أولوية من فوق** (ترجع الملفات النشطة من الأعلى بعد كل `4` ملفات خاملة لحد ما تخلص).
  - **مؤشر الإيجنت والكتابة الحية**: الروبوت الافتراضي أو الدائرة المتوهّجة، كتابة حرفية خضراء، حذف أحمر مشطوب تدريجي، وعدسة قراءة متناسقة مع لون النمط الحالي.
  - **فتح الملف والمقارنة (`Diff`) جوه وضع الهكر نفسه** بدون الخروج منه (مع زر اختياري للفتح في المحرر).

#### 3. حارس الكود (`Code Guard`) + الفحص العميق (`12` أداة حقيقية)
- قواعد فحص ساكنة + قواعد أخطاء الذكاء الاصطناعي + **تجاهل واسترجاع في `show_rules.json`** + تبديل بين **كل المشروع** و**تعديلات الجلسة**.
- **الفحص العميق (`Deep Check`)**: يدعم `tsc`, `ESLint`, `dart analyze`, `ruff`, `python AST`, `mypy`, `go vet`, `cargo check`, `dotnet`, `php`, `ruby`, `shellcheck` مع مثبت تفاعلي موثّق للأدوات الناقصة، ودمج ملاحظات `DEEP` في برومبت الإصلاح الموحّد.

#### 4. مسار التفكير (`Reasoning Flow`)، تشريح الكود (`Code X-Ray`)، والديمو الكامل
- نافذة **مسار التفكير الحي** (شاشة كاملة، جانبية، سفلية، أو **نافذة عائمة قابلة للسحب وتغيير الحجم**).
- **تشريح الكود (`Code X-Ray`)** بدون ذكاء اصطناعي، **خريطة المشروع التفاعلية**، **مقارنة `Diff` وإحصائيات Git الحقيقية**، **شات الـ CLI المباشر**، **تقسيم نوافذ ويندوز الجانبي + طرفية ConPTY**.
- **ديمو محمول متكامل (`nova-stream-engine`)**: `22` ملف بلغات متعددة ومشروع مرافق داخل `os.tmpdir()/showcode-demo` بجلستين (Turns) لإظهار كل ميزة في التطبيق فورًا.
- **إعدادات منظمة في 8 تبويبات مع مربع بحث** (منها تبويب مستقل لـ **وضع الهكر**)، **10 ثيمات**، **4 خطوط**، ودعم كامل للعربية (`RTL`) والإنجليزية (`LTR`).

### التحميل والتشغيل (Windows x64)
- حمّل النسختين من [GitHub Releases (`v0.1.5`)](https://github.com/hazoza90-hub/Show_Code/releases/tag/v0.1.5):
  - **`ShowCode-0.1.0-Setup.exe`** (`117.81 MB`)
  - **`ShowCode-0.1.0-Portable.exe`** (`106.79 MB`)
- أو ابنِ من المصدر عبر `npm install` ثم `npm run typecheck` و`npm test` (`195` اختبار في `59` مجموعة) و`npm run dist:win`.
