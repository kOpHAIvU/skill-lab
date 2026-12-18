import type { Locale } from './dictionaries';

const en = {
  stepsTitle: 'How it works',
  steps: [
    {
      title: 'Check it on your machine',
      body: 'Run the same static checks the registry runs, from a clone of Skill Lab. Fix what it reports, or apply the mechanical fixes with `git apply`.',
      note: 'It will run as `npx skill-lab` once the CLI is published.',
    },
    {
      title: 'Open a submission issue',
      body: 'Paste one GitHub URL: a repo, or one skill folder in it. You can have up to 3 submissions open at once.',
    },
    {
      title: 'Get the report',
      body: 'Within minutes a bot runs the safety screen and lint, comments with the verdict and a link to the report, and closes the issue. Every listed skill is checked again daily; a changed skill gets a new report.',
    },
    {
      title: 'Optional: Claude checks in your own Actions',
      body: 'Levels 1–4 run in your repo’s GitHub Actions with your own API key, at the level and budget you choose. Only these can make a skill Qualified.',
      note: 'The workflow for this is not published yet (phase P1).',
    },
  ],
  openIssue: 'Open the submission form',
  copy: 'Copy',
  copied: 'Copied',
  levelsTitle: 'Check levels',
  levelsLead:
    'Each level includes the ones below it. Levels 0–2 give feedback; levels 3–4 are the gates that decide Qualified.',
  levelCols: {
    level: 'Level',
    does: 'What it does',
    calls: 'Claude calls',
    gets: 'What you get',
    gate: 'Gate',
    when: 'Available',
  },
  levels: [
    {
      level: 'L0 Static',
      does: 'Safety screen and lint',
      calls: '0',
      gets: 'Findings with location and a suggested fix; a patch where the fix is safe',
      gate: 'G0, G1',
      when: 'Now',
    },
    {
      level: 'L1 Review',
      does: 'One Claude call reviews the description, structure and length',
      calls: '1–2',
      gets: 'A proposed description, sections to cut or move',
      gate: '–',
      when: 'P1',
    },
    {
      level: 'L2 Quick trigger',
      does: '10 trigger prompts, one run each, stopping at the first skill choice',
      calls: '~10 short runs',
      gets: 'Prompts that missed, and which skill fired instead',
      gate: '–',
      when: 'P1',
    },
    {
      level: 'L3 Trigger',
      does: 'About 30 prompts × 3 runs next to competing skills',
      calls: '~90 short runs',
      gets: 'Recall, precision, the confusion matrix and fixes',
      gate: 'G2',
      when: 'P1',
    },
    {
      level: 'L4 Benchmark',
      does: 'With and without the skill on the cases you pick, with shared baselines and early stopping',
      calls: '2 × cases × runs, often fewer',
      gets: 'Pass-rate change per case, cost and time change, why runs failed',
      gate: 'G3',
      when: 'P1',
    },
  ],
  budgetTitle: 'Budget and dry run',
  budgetLead:
    'For levels 1–4 you declare what to check in `.skill-lab.yml`. Every run starts with a plan and a cost estimate; a dry run prints the plan and spends nothing, and the caps stop new runs before they are exceeded.',
  budgetNote: 'Read by the official workflow once it ships (P1).',
  localTitle: 'Private feedback',
  localBody:
    'Local results are not signed or published: they give you the same report and fixes while you iterate, but never a public verdict or badge.',
  optOutTitle: 'Opting out',
  optOutBody:
    'Add `skill-lab: false` to a skill’s frontmatter, or a `.skill-lab-ignore` file at the repo root. The skill leaves the registry on the next daily run.',
};

export type SubmitText = typeof en;

const vi: SubmitText = {
  stepsTitle: 'Cách hoạt động',
  steps: [
    {
      title: 'Kiểm tra trên máy bạn',
      body: 'Chạy đúng các kiểm tra tĩnh mà registry dùng, từ một bản clone của Skill Lab. Sửa những gì nó báo, hoặc áp các bản sửa tự động bằng `git apply`.',
      note: 'Sẽ chạy được bằng `npx skill-lab` khi CLI được phát hành.',
    },
    {
      title: 'Mở một issue gửi skill',
      body: 'Dán một URL GitHub: một repo, hoặc một thư mục skill trong đó. Mỗi người có tối đa 3 lượt gửi đang mở cùng lúc.',
    },
    {
      title: 'Nhận báo cáo',
      body: 'Trong vài phút, bot chạy kiểm tra an toàn và lint, bình luận kết luận kèm link báo cáo, rồi đóng issue. Mọi skill trong danh mục được kiểm tra lại hằng ngày; skill thay đổi sẽ có báo cáo mới.',
    },
    {
      title: 'Tùy chọn: kiểm tra bằng Claude trong Actions của bạn',
      body: 'Mức 1–4 chạy trong GitHub Actions của repo bạn bằng API key của bạn, theo mức và ngân sách bạn chọn. Chỉ các mức này mới cho skill đạt Đạt chuẩn.',
      note: 'Workflow cho phần này chưa được phát hành (giai đoạn P1).',
    },
  ],
  openIssue: 'Mở form gửi skill',
  copy: 'Sao chép',
  copied: 'Đã sao chép',
  levelsTitle: 'Các mức kiểm tra',
  levelsLead: 'Mỗi mức gồm cả các mức thấp hơn. Mức 0–2 để góp ý; mức 3–4 là các cổng quyết định Đạt chuẩn.',
  levelCols: {
    level: 'Mức',
    does: 'Làm gì',
    calls: 'Số lần gọi Claude',
    gets: 'Bạn nhận được',
    gate: 'Cổng',
    when: 'Có từ',
  },
  levels: [
    {
      level: 'L0 Tĩnh',
      does: 'Kiểm tra an toàn và lint',
      calls: '0',
      gets: 'Phát hiện kèm vị trí và gợi ý sửa; patch khi sửa an toàn',
      gate: 'G0, G1',
      when: 'Hiện có',
    },
    {
      level: 'L1 Nhận xét',
      does: 'Một lần gọi Claude nhận xét mô tả, cấu trúc và độ dài',
      calls: '1–2',
      gets: 'Mô tả đề xuất, các phần nên cắt hoặc chuyển',
      gate: '–',
      when: 'P1',
    },
    {
      level: 'L2 Kích hoạt nhanh',
      does: '10 câu hỏi kích hoạt, mỗi câu chạy một lần, dừng ở lần chọn skill đầu tiên',
      calls: '~10 lần chạy ngắn',
      gets: 'Câu hỏi bị trượt, và skill nào được chọn thay',
      gate: '–',
      when: 'P1',
    },
    {
      level: 'L3 Kích hoạt',
      does: 'Khoảng 30 câu hỏi × 3 lần chạy cạnh các skill cạnh tranh',
      calls: '~90 lần chạy ngắn',
      gets: 'Recall, precision, ma trận nhầm lẫn và cách sửa',
      gate: 'G2',
      when: 'P1',
    },
    {
      level: 'L4 Benchmark',
      does: 'Có và không có skill trên các tình huống bạn chọn, dùng baseline chung và dừng sớm',
      calls: '2 × tình huống × lần chạy, thường ít hơn',
      gets: 'Thay đổi tỉ lệ đạt theo tình huống, chi phí và thời gian, lý do chạy hỏng',
      gate: 'G3',
      when: 'P1',
    },
  ],
  budgetTitle: 'Ngân sách và chạy thử',
  budgetLead:
    'Với mức 1–4, bạn khai báo cần kiểm tra gì trong `.skill-lab.yml`. Mỗi lần chạy bắt đầu bằng một kế hoạch và ước tính chi phí; chạy thử chỉ in kế hoạch và không tốn gì, còn giới hạn sẽ dừng các lần chạy mới trước khi vượt.',
  budgetNote: 'Workflow chính thức sẽ đọc file này khi được phát hành (P1).',
  localTitle: 'Góp ý riêng',
  localBody:
    'Kết quả chạy trên máy không được ký hay công bố: bạn nhận cùng báo cáo và cách sửa khi đang chỉnh, nhưng không bao giờ có kết luận công khai hay huy hiệu.',
  optOutTitle: 'Rút khỏi danh mục',
  optOutBody:
    'Thêm `skill-lab: false` vào frontmatter của skill, hoặc file `.skill-lab-ignore` ở gốc repo. Skill sẽ rời registry ở lần chạy hằng ngày kế tiếp.',
};

const texts: Record<Locale, SubmitText> = { en, vi };

export function submitText(locale: Locale): SubmitText {
  return texts[locale];
}
