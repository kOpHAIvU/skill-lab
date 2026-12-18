export const locales = ['en', 'vi'] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = 'en';

export function isLocale(value: string): value is Locale {
  return (locales as readonly string[]).includes(value);
}

const en = {
  brand: 'Skill Lab',
  nav: { catalog: 'Catalog', submit: 'Submit', standard: 'Standard', compare: 'Compare' },
  language: 'Language',
  submitCta: 'Submit a skill',
  phaseBadge: 'P1',
  catalog: {
    title: 'Is this Claude skill any good?',
    lead: 'Independent checks for skills published on GitHub: safe, well formed, fires at the right time, helps. Every report comes with a list of fixes for the author.',
    emptyTitle: 'No skills checked yet',
    emptyBody: 'The catalog fills in once the first sources are submitted and validated.',
  },
  submit: {
    title: 'Submit a skill',
    lead: 'Static checks are free and run for every skill within minutes. Claude checks are optional and run in your own repo, at the level and budget you choose.',
  },
  standard: {
    title: 'The standard',
    lead: 'The same gates, thresholds and test sets for every skill, so verdicts compare.',
  },
  compare: {
    title: 'Compare skills',
    lead: 'Skills of one category, side by side on the same test set, reference model and shared baseline.',
  },
  verdicts: {
    Unsafe: 'Unsafe',
    Invalid: 'Invalid',
    Validated: 'Validated',
    Qualified: 'Qualified',
    'Not qualified': 'Not qualified',
    Inconclusive: 'Inconclusive',
  },
  browse: {
    search: 'Search skills',
    searchPlaceholder: 'Name, description or repo',
    allVerdicts: 'All verdicts',
    allCategories: 'All categories',
    allRepos: 'All repos',
    allLicenses: 'All licenses',
    noLicense: 'No license',
    count: (shown: number, total: number) => `${shown} of ${total} skills`,
    noMatch: 'No skill matches these filters.',
    clear: 'Clear filters',
    columns: {
      skill: 'Skill',
      repo: 'Repo',
      verdict: 'Verdict',
      issues: 'Errors · warnings',
      fixes: 'Fixes',
      checked: 'Checked',
    },
  },
  report: {
    back: 'Catalog',
    seenIn: 'Seen in',
    checked: 'Checked',
    size: (lines: number, tokens: number, files: number) =>
      `${lines} lines · about ${tokens.toLocaleString('en')} tokens (estimate) · ${files} ${files === 1 ? 'file' : 'files'}`,
    license: 'License',
    noLicense: 'none',
    badge: 'Badge',
    badgeHelp: 'Add this to your README. It always shows the current verdict.',
    copy: 'Copy',
    copied: 'Copied',
    gates: 'Gates',
    gate: {
      g0: 'G0 Safety',
      g1: 'G1 Validate',
      g2: 'G2 Trigger',
      g3: 'G3 Benchmark',
    },
    g0Status: { pass: 'Passed', review: 'Needs review', unsafe: 'Blocked' },
    g0Cleared: (by: string) => `Cleared by ${by}`,
    g1Status: (passed: boolean, errors: number, warnings: number) =>
      `${passed ? 'Passed' : 'Failed'}: ${errors} ${errors === 1 ? 'error' : 'errors'}, ${warnings} of 5 warnings`,
    notRunShort: 'Not run',
    notRun: 'Needs Claude checks (L3–L4) from the author’s Actions.',
    fixes: 'What to fix',
    fixesLead: 'Most important first: anything that blocks a gate, then warnings, then the rest.',
    noFixes: 'Nothing to fix in the static checks.',
    downloadPatch: (n: number) => `Download patch (${n} ${n === 1 ? 'fix' : 'fixes'})`,
    patchHelp: 'Holds only the mechanical fixes. Apply it with git apply; nothing is committed for you.',
    where: 'Where',
    evidence: 'Evidence',
    impact: 'Impact',
    suggestion: 'Suggestion',
    confidence: { mechanical: 'Mechanical', likely: 'Likely', idea: 'Idea' },
    findings: 'Findings',
    severity: { error: 'Error', warning: 'Warning', info: 'Info' },
    columns: { severity: 'Severity', rule: 'Rule', where: 'Where', message: 'Message' },
    versions: 'Versions',
    versionsLead: 'Every version of this skill seen at the same place. A verdict holds for one version.',
    thisVersion: 'This version',
    firstSeen: 'First seen',
    lastSeen: 'Last seen',
  },
  comingSoon: 'This page is being built.',
  footer: 'Verdicts hold for one skill version, one model and one test-set version.',
};

export type Dictionary = typeof en;

const vi: Dictionary = {
  brand: 'Skill Lab',
  nav: { catalog: 'Danh mục', submit: 'Gửi skill', standard: 'Tiêu chuẩn', compare: 'So sánh' },
  language: 'Ngôn ngữ',
  submitCta: 'Gửi một skill',
  phaseBadge: 'P1',
  catalog: {
    title: 'Claude skill này có tốt không?',
    lead: 'Kiểm tra độc lập cho các skill công khai trên GitHub: an toàn, đúng định dạng, kích hoạt đúng lúc, thực sự giúp ích. Mỗi báo cáo kèm danh sách việc cần sửa cho tác giả.',
    emptyTitle: 'Chưa có skill nào được kiểm tra',
    emptyBody: 'Danh mục sẽ có dữ liệu khi những nguồn đầu tiên được gửi và kiểm tra.',
  },
  submit: {
    title: 'Gửi một skill',
    lead: 'Kiểm tra tĩnh miễn phí và chạy cho mọi skill trong vài phút. Kiểm tra bằng Claude là tùy chọn và chạy trong repo của bạn, theo mức và ngân sách bạn chọn.',
  },
  standard: {
    title: 'Tiêu chuẩn',
    lead: 'Cùng một bộ cổng, ngưỡng và bộ kiểm thử cho mọi skill, để các kết luận so sánh được với nhau.',
  },
  compare: {
    title: 'So sánh skill',
    lead: 'Các skill cùng loại, đặt cạnh nhau trên cùng bộ kiểm thử, model tham chiếu và baseline dùng chung.',
  },
  verdicts: {
    Unsafe: 'Không an toàn',
    Invalid: 'Không hợp lệ',
    Validated: 'Đã kiểm tra',
    Qualified: 'Đạt chuẩn',
    'Not qualified': 'Không đạt',
    Inconclusive: 'Chưa kết luận',
  },
  browse: {
    search: 'Tìm skill',
    searchPlaceholder: 'Tên, mô tả hoặc repo',
    allVerdicts: 'Mọi kết luận',
    allCategories: 'Mọi loại',
    allRepos: 'Mọi repo',
    allLicenses: 'Mọi giấy phép',
    noLicense: 'Không có giấy phép',
    count: (shown: number, total: number) => `${shown} / ${total} skill`,
    noMatch: 'Không có skill nào khớp bộ lọc.',
    clear: 'Xóa bộ lọc',
    columns: {
      skill: 'Skill',
      repo: 'Repo',
      verdict: 'Kết luận',
      issues: 'Lỗi · cảnh báo',
      fixes: 'Cần sửa',
      checked: 'Kiểm tra lúc',
    },
  },
  report: {
    back: 'Danh mục',
    seenIn: 'Có trong',
    checked: 'Kiểm tra lúc',
    size: (lines: number, tokens: number, files: number) =>
      `${lines} dòng · khoảng ${tokens.toLocaleString('vi')} token (ước tính) · ${files} tệp`,
    license: 'Giấy phép',
    noLicense: 'không có',
    badge: 'Huy hiệu',
    badgeHelp: 'Thêm vào README của bạn. Huy hiệu luôn hiện kết luận mới nhất.',
    copy: 'Sao chép',
    copied: 'Đã sao chép',
    gates: 'Các cổng',
    gate: {
      g0: 'G0 An toàn',
      g1: 'G1 Hợp lệ',
      g2: 'G2 Kích hoạt',
      g3: 'G3 Hiệu quả',
    },
    g0Status: { pass: 'Đạt', review: 'Cần xem xét', unsafe: 'Bị chặn' },
    g0Cleared: (by: string) => `Đã được ${by} xem xét`,
    g1Status: (passed: boolean, errors: number, warnings: number) =>
      `${passed ? 'Đạt' : 'Không đạt'}: ${errors} lỗi, ${warnings}/5 cảnh báo`,
    notRunShort: 'Chưa chạy',
    notRun: 'Cần kiểm tra bằng Claude (L3–L4) từ Actions của tác giả.',
    fixes: 'Cần sửa gì',
    fixesLead: 'Quan trọng nhất trước: những gì chặn một cổng, rồi cảnh báo, rồi phần còn lại.',
    noFixes: 'Kiểm tra tĩnh không thấy gì cần sửa.',
    downloadPatch: (n: number) => `Tải bản vá (${n} mục)`,
    patchHelp: 'Chỉ gồm các sửa đổi máy móc. Áp dụng bằng git apply; không có gì được commit thay bạn.',
    where: 'Vị trí',
    evidence: 'Bằng chứng',
    impact: 'Ảnh hưởng',
    suggestion: 'Đề xuất',
    confidence: { mechanical: 'Máy móc', likely: 'Có thể', idea: 'Gợi ý' },
    findings: 'Phát hiện',
    severity: { error: 'Lỗi', warning: 'Cảnh báo', info: 'Thông tin' },
    columns: { severity: 'Mức độ', rule: 'Quy tắc', where: 'Vị trí', message: 'Nội dung' },
    versions: 'Các phiên bản',
    versionsLead: 'Mọi phiên bản của skill này thấy ở cùng một chỗ. Kết luận áp dụng cho từng phiên bản.',
    thisVersion: 'Phiên bản này',
    firstSeen: 'Thấy lần đầu',
    lastSeen: 'Thấy lần cuối',
  },
  comingSoon: 'Trang này đang được xây dựng.',
  footer: 'Kết luận áp dụng cho một phiên bản skill, một model và một phiên bản bộ kiểm thử.',
};

const dictionaries: Record<Locale, Dictionary> = { en, vi };

export function getDictionary(locale: Locale): Dictionary {
  return dictionaries[locale];
}
