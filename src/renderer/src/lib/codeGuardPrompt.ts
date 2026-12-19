import type { CodeGuardIssue } from '../../../shared/types/ipc';
import type { CodeGuardPromptLanguage } from '../../../shared/types/settings';

export function buildCodeGuardFixPrompt(
  issues: CodeGuardIssue[],
  workspaceName: string,
  lang: CodeGuardPromptLanguage = 'en'
): string {
  const capped = issues.slice(0, 50);

  const formatTag = (iss: CodeGuardIssue): string => {
    const sev = iss.severity.toUpperCase();
    if (iss.source === 'deep') {
      const toolLabel = iss.toolName || iss.toolId || 'Deep';
      const codeLabel = iss.diagnosticCode ? ` | ${iss.diagnosticCode}` : '';
      return `${sev} | DEEP · ${toolLabel}${codeLabel}`;
    }
    return `${sev} | ${iss.ruleId}`;
  };

  if (lang === 'ar') {
    const lines: string[] = [
      `مراجعة جودة وأمان مشروع "${workspaceName}" — (ملاحظات من ShowCode Code Guard):`,
      '',
      'تعليمات مهمة قبل أي تعديل:',
      '1. لا تطبق أي تعديل بشكل أعمى؛ فأنت تفهم سياق المشروع الفعلي أكثر من الفاحص.',
      '2. افحص كل ملاحظة في ملفها وسياقها وتأكد أولاً أنها مشكلة حقيقية فعلاً (ملاحظات DEEP تأتي مباشرة من أدوات اللغة/المترجم الرسمية).',
      '3. إذا كانت الملاحظة خطأً حقيقياً (خطأ مترجم، أمان، ابتلاع خطأ، هيكلة، كود ناقص)، أصلحها بأسلوب نظيف وآمن بدون كسر المنطق.',
      '4. إذا كانت الملاحظة غير دقيقة أو قراراً مقصوداً في تصميم المشروع (False Positive)، لا تغيرها وناقشني فيها مع توضيح السبب.',
      '',
      `الملاحظات المرصودة (${capped.length}${issues.length > capped.length ? ` من أصل ${issues.length}` : ''}):`,
    ];

    capped.forEach((iss, idx) => {
      lines.push(
        `${idx + 1}. [${formatTag(iss)}] ${iss.relativePath}:${iss.line} — ${iss.titleAr}`
      );
      lines.push(`   التفاصيل: ${iss.detailAr}`);
      if (iss.snippet) {
        lines.push(`   المقطع: ${iss.snippet}`);
      }
    });

    return lines.join('\n');
  }

  const lines: string[] = [
    `Code Guard audit review for project "${workspaceName}":`,
    '',
    'IMPORTANT INSTRUCTIONS BEFORE MAKING CHANGES:',
    '1. Do NOT apply these blindly; you understand the full project context better than a static scanner.',
    '2. Inspect each item in its file context first and verify whether it is a real bug, security risk, or structural issue (items tagged DEEP come directly from official language compilers/linters).',
    '3. For confirmed genuine issues, fix them cleanly without altering intended business behavior.',
    '4. For any false positives or intentional architectural tradeoffs, keep the code as-is and discuss them with me before making changes.',
    '',
    `Flagged items (${capped.length}${issues.length > capped.length ? ` of ${issues.length}` : ''}):`,
  ];

  capped.forEach((iss, idx) => {
    lines.push(
      `${idx + 1}. [${formatTag(iss)}] ${iss.relativePath}:${iss.line} — ${iss.titleEn}`
    );
    lines.push(`   Details: ${iss.detailEn}`);
    if (iss.snippet) {
      lines.push(`   Snippet: ${iss.snippet}`);
    }
  });

  return lines.join('\n');
}
