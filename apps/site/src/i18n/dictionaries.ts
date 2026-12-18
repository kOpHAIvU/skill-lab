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
  comingSoon: 'Trang này đang được xây dựng.',
  footer: 'Kết luận áp dụng cho một phiên bản skill, một model và một phiên bản bộ kiểm thử.',
};

const dictionaries: Record<Locale, Dictionary> = { en, vi };

export function getDictionary(locale: Locale): Dictionary {
  return dictionaries[locale];
}
