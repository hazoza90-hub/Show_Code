export type SettingsSearchTab =
  | 'general'
  | 'agents'
  | 'sessions'
  | 'appearance'
  | 'hacker'
  | 'typing'
  | 'studio'
  | 'codeGuard';

export interface SettingsSearchEntry {
  id: string;
  tab: SettingsSearchTab;
  sectionId: string;
  titleEn: string;
  titleAr: string;
  keywords: string;
}

export const SETTINGS_SEARCH_INDEX: SettingsSearchEntry[] = [
  {
    id: 'language',
    tab: 'general',
    sectionId: 'general-language',
    titleEn: 'Language (EN / AR)',
    titleAr: 'لغة الواجهة (عربي / إنجليزي)',
    keywords: 'language rtl ltr arabic english لغة عربي انجليزي',
  },
  {
    id: 'display-mode',
    tab: 'general',
    sectionId: 'general-mode',
    titleEn: 'Display Mode (Review / Cinematic / Grid)',
    titleAr: 'وضع العرض (مراجعة / سينمائي / شبكة)',
    keywords: 'display mode review cinematic grid وضع العرض مراجعة سينما شبكة',
  },
  {
    id: 'panels',
    tab: 'general',
    sectionId: 'general-panels',
    titleEn: 'Visible Panels (Timeline, Tree, Terminal, Status, Stats)',
    titleAr: 'اللوحات الظاهرة (السجل، الملفات، التيرمينال، الحالة، الإحصائيات)',
    keywords: 'panels timeline sidebar file tree terminal status stats bar لوحات سجل الاحداث اخفاء اظهار',
  },
  {
    id: 'background-monitoring',
    tab: 'general',
    sectionId: 'general-background',
    titleEn: 'Background Monitoring, System Tray & Windows Notifications',
    titleAr: 'المراقبة في الخلفية وأيقونة الساعة وإشعارات Windows',
    keywords: 'background tray notification startup windows minimized closed خلفية اشعار ساعة بدء تشغيل مغلق مصغر',
  },
  {
    id: 'connection',
    tab: 'agents',
    sectionId: 'agents-connection',
    titleEn: 'Agent Connection Mode & Hooks',
    titleAr: 'وضع الاتصال والربط مع الوكلاء',
    keywords: 'connection auto manual hook antigravity claude codex opencode hermes zadloop اتصال ربط وكيل',
  },
  {
    id: 'vscode-bridge',
    tab: 'agents',
    sectionId: 'agents-vscode',
    titleEn: 'VS Code Live Bridge & Spotlight',
    titleAr: 'ربط VS Code المباشر وتظليل السطر',
    keywords: 'vscode bridge spotlight dimming scope live save في اس كود لحظي تظليل',
  },
  {
    id: 'fs-filter',
    tab: 'agents',
    sectionId: 'agents-fs',
    titleEn: 'Filesystem Filter Mode',
    titleAr: 'فلتر مراقبة الملفات',
    keywords: 'fs filter cache build ignore ملفات كاش فلتر',
  },
  {
    id: 'agent-dock',
    tab: 'agents',
    sectionId: 'agents-dock',
    titleEn: 'Side-by-Side Agent Dock & Split Ratio',
    titleAr: 'تقسيم الشاشة مع نافذة الإيجنت',
    keywords: 'dock split ratio left right side تقسيم نافذة يمين شمال نسبة',
  },
  {
    id: 'cli-chat-pos',
    tab: 'agents',
    sectionId: 'agents-cli',
    titleEn: 'CLI Chat Panel Position',
    titleAr: 'مكان لوحة شات الـ CLI',
    keywords: 'cli chat position right left bottom شات طرفية مكان',
  },
  {
    id: 'session-archive',
    tab: 'sessions',
    sectionId: 'sessions-archive',
    titleEn: 'Session Archive, Folder Open & Reveal Mode',
    titleAr: 'سجل الجلسات وفتح المجلدات وطريقة التحميل',
    keywords: 'session archive history folder reveal progressive instant isolation جلسات مجلد تحميل تدريجي فوري عزل',
  },
  {
    id: 'local-sessions',
    tab: 'sessions',
    sectionId: 'sessions-local',
    titleEn: 'Local Session Recorder & Idle Split',
    titleAr: 'تسجيل الجلسات المحلية وفصل الخمول',
    keywords: 'local session record idle minutes تسجيل خمول فصل',
  },
  {
    id: 'review-xray',
    tab: 'sessions',
    sectionId: 'sessions-review',
    titleEn: 'Code X-Ray, Timeline Detail & Reasoning Flow',
    titleAr: 'تشريح الكود وتفاصيل السجل ومسار التفكير',
    keywords: 'xray hover reasoning flow brain toolbar modal inline تشريح كود تفكير تمرير',
  },
  {
    id: 'agent-presence',
    tab: 'sessions',
    sectionId: 'sessions-presence',
    titleEn: 'Mother Robot & Mini Bots / Agent Presence',
    titleAr: 'الروبوت الأم والروبوتات الصغيرة / حضور الإيجنت',
    keywords: 'robot swarm mother bot companion presence cursor روبوت ام روبوتات رفيق مؤشر حضور',
  },
  {
    id: 'themes',
    tab: 'appearance',
    sectionId: 'appearance-theme',
    titleEn: 'Color Themes Library',
    titleAr: 'مكتبة الثيمات والألوان',
    keywords: 'theme dark light green amber tokyo dracula monokai ثيم لون اخضر داكن فاتح',
  },
  {
    id: 'typography',
    tab: 'appearance',
    sectionId: 'appearance-typography',
    titleEn: 'Editor Font Family, Size & Ligatures',
    titleAr: 'خط المحرر وحجمه والـ Ligatures',
    keywords: 'font size family ligatures jetbrains fira cascadia خط حجم',
  },
  {
    id: 'hacker-mode',
    tab: 'hacker',
    sectionId: 'appearance-hacker',
    titleEn: 'Hacker Mode, Cinema Stream & Orbital Controls',
    titleAr: 'وضع الهكر والجدار السينمائي وإعدادات المدار',
    keywords: 'hacker cyber deck intensity light medium cinema rain stream scanlines cascade orbital world grid binary columns horizontal هاكر شدة سينما مطر تدفق أعمدة خريطة عالم',
  },
  {
    id: 'speed-strategy',
    tab: 'typing',
    sectionId: 'typing-speed',
    titleEn: 'Typing Speed & Pacing Strategy',
    titleAr: 'سرعة الكتابة واستراتيجية التوقيت',
    keywords: 'typing speed adaptive fixed instant animation سرعة كتابة تلقائي ثابت فوري',
  },
  {
    id: 'file-edit-style',
    tab: 'typing',
    sectionId: 'typing-style',
    titleEn: 'File Open Animation & Edit Replace Style',
    titleAr: 'طريقة فتح الملف وأسلوب استبدال التعديلات',
    keywords: 'file open stream strike inline diff replace فتح ملف تعديل استبدال',
  },
  {
    id: 'parallel-tabs',
    tab: 'typing',
    sectionId: 'typing-parallel',
    titleEn: 'Parallel Activity & Tab Timing',
    titleAr: 'التعديل المتوازي وإغلاق التبويبات',
    keywords: 'parallel multi pane queue latest tabs close max edit متوازي تبويب اغلاق',
  },
  {
    id: 'terminal-grid',
    tab: 'typing',
    sectionId: 'typing-grid',
    titleEn: 'Terminal Grid Layout & Bring Active To Top',
    titleAr: 'تخطيط الشبكة ورفع الملفات الشغّالة للأعلى',
    keywords: 'grid columns max panes scrollable bring to top auto scroll animation budget شبكة اعمدة رفع اعلى تمرير',
  },
  {
    id: 'code-guard',
    tab: 'codeGuard',
    sectionId: 'guard-main',
    titleEn: 'Code Guard Scanner & Live Alerts',
    titleAr: 'فاحص جودة الكود والتنبيهات الحية',
    keywords: 'code guard audit scan alert security gitignore فاحص جودة أخطاء تنبيه',
  },
  {
    id: 'code-guard-thresholds',
    tab: 'codeGuard',
    sectionId: 'guard-thresholds',
    titleEn: 'Code Guard Numeric Thresholds',
    titleAr: 'حدود فاحص الكود (الأسطر، التعقيد، التكرار)',
    keywords: 'threshold max file lines function nesting duplicate حدود أسطر تكرار',
  },
  {
    id: 'code-guard-rules',
    tab: 'codeGuard',
    sectionId: 'guard-rules',
    titleEn: 'Code Guard Rules & .showcode-rules.json',
    titleAr: 'قواعد فاحص الكود وملف showcode-rules.json',
    keywords: 'rules json ignore restore قواعد تجاهل',
  },
  {
    id: 'studio-audio',
    tab: 'studio',
    sectionId: 'studio-main',
    titleEn: 'Studio Capture, Privacy Masking & Audio SFX',
    titleAr: 'التصوير والخصوصية وإخفاء الأسرار والصوت',
    keywords: 'studio privacy mask secret frame aspect ratio audio sound volume صوت خصوصية تصوير اسرار',
  },
];

export function searchSettingsIndex(
  query: string
): SettingsSearchEntry[] {
  const clean = query.trim().toLowerCase();
  if (!clean) return [];
  const parts = clean.split(/\s+/).filter(Boolean);
  return SETTINGS_SEARCH_INDEX.filter((entry) => {
    const haystack = `${entry.titleEn} ${entry.titleAr} ${entry.keywords}`.toLowerCase();
    return parts.every((p) => haystack.includes(p));
  }).slice(0, 8);
}
