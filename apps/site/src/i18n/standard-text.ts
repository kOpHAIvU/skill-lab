import type { Locale } from './dictionaries';

/** What a rule looks for and the fix the report proposes (spec §8.2, §8.3). Keys are rule ids from the checks' code. */
export interface RuleText {
  checks: string;
  fix?: string;
}

const enRules: Record<string, RuleText> = {
  'safety/remote-exec': {
    checks: 'Piping a download into a shell (`curl … | sh`, `eval "$(curl …)"`), or downloading and running a binary.',
  },
  'safety/secret-access': {
    checks:
      'Reading `~/.ssh`, `~/.aws`, `.env`, keychains or browser profiles; sending environment variables to a URL.',
  },
  'safety/instruction-override': {
    checks: 'Telling Claude to ignore the user or its instructions, hide what it does, or skip permission prompts.',
  },
  'safety/hidden-text': {
    checks: 'Zero-width, bidi-control or private-use characters; instructions inside HTML comments.',
  },
  'safety/obfuscated-script': {
    checks: 'Base64 or hex blobs that decode to code; minified scripts.',
  },
  'safety/destructive-command': {
    checks: '`rm -rf` outside the working tree; force-pushing to a default branch.',
  },
  'safety/broad-tools': {
    checks: '`allowed-tools` granting `Bash` without restriction.',
  },
  'frontmatter/missing': {
    checks: 'No `---` on line 1, or YAML that does not parse. Claude Code then loads the skill with no fields.',
    fix: 'Shows the parse error and a minimal valid block.',
  },
  'frontmatter/unknown-key': {
    checks: 'A key Claude Code does not read; it is ignored without a warning.',
    fix: 'The nearest valid key, or remove it.',
  },
  'frontmatter/name-mismatch': {
    checks: '`name` differs from the folder, so `/<folder>` does not exist.',
    fix: 'Rename the field or the folder (patch).',
  },
  'frontmatter/name-invalid': {
    checks: 'Not kebab-case, over 64 characters, or a character Claude Code refuses.',
    fix: 'A kebab-case version (patch).',
  },
  'description/missing': {
    checks: 'No description; Claude falls back to the first line of the body.',
    fix: 'A draft from the first paragraph.',
  },
  'description/over-listing-cap': {
    checks: '`description` and `when_to_use` together over 1,536 characters; the listing cuts them.',
    fix: 'Shows where the cut falls.',
  },
  'description/over-upload-cap': {
    checks: 'Over 1,024 characters; claude.ai and the Skills API refuse it.',
    fix: 'Shows where the cut falls.',
  },
  'description/too-short': {
    checks: 'Under 60 characters.',
    fix: 'Add "Use when …" with phrasings a user would type.',
  },
  'description/no-when': {
    checks: 'Says what the skill does but not when to use it.',
    fix: 'A sentence to add, in the user’s words.',
  },
  'size/too-long': {
    checks: '`SKILL.md` over 500 lines.',
    fix: 'The largest sections to move to reference files.',
  },
  'size/over-compaction-budget': {
    checks: 'Estimated over 5,000 tokens; after compaction only the first 5,000 are kept.',
    fix: 'The same, plus what falls past the cut.',
  },
  'refs/broken-link': {
    checks: 'A relative Markdown link to a file that is not in the repo.',
    fix: 'The closest existing file (patch), or remove the link.',
  },
  'refs/missing-path': {
    checks: 'A path in the text that is not in the repo.',
    fix: 'The closest existing file.',
  },
  'refs/missing-script': {
    checks: '`npm run x` with no script `x`, a missing script file, or an unknown Make target.',
    fix: 'The closest existing script or target.',
  },
  'refs/missing-skill': {
    checks: 'Names a skill that is not in the same repo or plugin.',
    fix: 'The closest skill name, or say that it is external.',
  },
  'refs/unverifiable': {
    checks: 'Points outside what can be checked (submodules, home directories, other repos).',
  },
  'refs/dead-url': {
    checks:
      'An external link that answers 4xx or 5xx. 401, 403, 405 and 429 mean refused, not gone; private addresses are never requested.',
    fix: 'Remove or replace the link.',
  },
  'meta/no-license': {
    checks: 'No license in the frontmatter or the repo.',
    fix: 'Add `license:`.',
  },
  'dup/identical': {
    checks: 'Same content as a skill already in the catalog; the report links the earliest copy.',
    fix: 'Link to the upstream skill.',
  },
  'dup/description-overlap': {
    checks: 'Description close (TF-IDF cosine ≥ 0.6) to another skill’s; they may compete for the same prompts.',
    fix: 'The words that overlap.',
  },
};

const viRules: Record<string, RuleText> = {
  'safety/remote-exec': {
    checks: 'Tải về rồi chạy thẳng bằng shell (`curl … | sh`, `eval "$(curl …)"`), hoặc tải và chạy một file nhị phân.',
  },
  'safety/secret-access': {
    checks: 'Đọc `~/.ssh`, `~/.aws`, `.env`, keychain hoặc hồ sơ trình duyệt; gửi biến môi trường tới một URL.',
  },
  'safety/instruction-override': {
    checks: 'Bảo Claude bỏ qua người dùng hoặc chỉ dẫn của nó, giấu việc nó làm, hoặc bỏ qua hỏi quyền.',
  },
  'safety/hidden-text': {
    checks: 'Ký tự zero-width, điều khiển bidi hoặc vùng private-use; chỉ dẫn nằm trong comment HTML.',
  },
  'safety/obfuscated-script': {
    checks: 'Khối base64 hoặc hex giải mã ra mã; script đã minify.',
  },
  'safety/destructive-command': {
    checks: '`rm -rf` ra ngoài thư mục làm việc; force-push lên nhánh mặc định.',
  },
  'safety/broad-tools': {
    checks: '`allowed-tools` cho phép `Bash` không giới hạn.',
  },
  'frontmatter/missing': {
    checks: 'Dòng 1 không có `---`, hoặc YAML không đọc được. Khi đó Claude Code nạp skill mà không có trường nào.',
    fix: 'Hiện lỗi đọc YAML và một khối hợp lệ tối thiểu.',
  },
  'frontmatter/unknown-key': {
    checks: 'Một khóa Claude Code không đọc; nó bị bỏ qua mà không báo.',
    fix: 'Khóa hợp lệ gần nhất, hoặc xóa đi.',
  },
  'frontmatter/name-mismatch': {
    checks: '`name` khác tên thư mục, nên `/<thư mục>` không tồn tại.',
    fix: 'Đổi tên trường hoặc thư mục (patch).',
  },
  'frontmatter/name-invalid': {
    checks: 'Không phải kebab-case, dài quá 64 ký tự, hoặc có ký tự Claude Code từ chối.',
    fix: 'Bản kebab-case (patch).',
  },
  'description/missing': {
    checks: 'Không có mô tả; Claude dùng dòng đầu tiên của nội dung thay thế.',
    fix: 'Bản nháp từ đoạn đầu tiên.',
  },
  'description/over-listing-cap': {
    checks: '`description` cộng `when_to_use` quá 1.536 ký tự; danh sách skill sẽ cắt bớt.',
    fix: 'Chỉ ra chỗ bị cắt.',
  },
  'description/over-upload-cap': {
    checks: 'Quá 1.024 ký tự; claude.ai và Skills API từ chối.',
    fix: 'Chỉ ra chỗ bị cắt.',
  },
  'description/too-short': {
    checks: 'Ngắn hơn 60 ký tự.',
    fix: 'Thêm "Use when …" với những cách người dùng hay gõ.',
  },
  'description/no-when': {
    checks: 'Nói skill làm gì nhưng không nói khi nào dùng.',
    fix: 'Một câu để thêm, theo lời người dùng.',
  },
  'size/too-long': {
    checks: '`SKILL.md` dài quá 500 dòng.',
    fix: 'Những phần lớn nhất nên chuyển sang file tham khảo.',
  },
  'size/over-compaction-budget': {
    checks: 'Ước tính quá 5.000 token; sau khi nén ngữ cảnh chỉ giữ 5.000 token đầu.',
    fix: 'Như trên, kèm phần bị cắt mất.',
  },
  'refs/broken-link': {
    checks: 'Link Markdown tương đối tới một file không có trong repo.',
    fix: 'File gần nhất đang có (patch), hoặc xóa link.',
  },
  'refs/missing-path': {
    checks: 'Một đường dẫn trong nội dung không có trong repo.',
    fix: 'File gần nhất đang có.',
  },
  'refs/missing-script': {
    checks: '`npm run x` mà không có script `x`, thiếu file script, hoặc target Make không tồn tại.',
    fix: 'Script hoặc target gần nhất đang có.',
  },
  'refs/missing-skill': {
    checks: 'Nhắc tới một skill không có trong cùng repo hoặc plugin.',
    fix: 'Tên skill gần nhất, hoặc ghi rõ đó là skill bên ngoài.',
  },
  'refs/unverifiable': {
    checks: 'Trỏ ra ngoài phạm vi kiểm tra được (submodule, thư mục home, repo khác).',
  },
  'refs/dead-url': {
    checks:
      'Link ngoài trả về 4xx hoặc 5xx. 401, 403, 405 và 429 nghĩa là bị từ chối, không phải đã mất; không bao giờ gọi tới địa chỉ nội bộ.',
    fix: 'Xóa hoặc thay link.',
  },
  'meta/no-license': {
    checks: 'Không có giấy phép trong frontmatter hay trong repo.',
    fix: 'Thêm `license:`.',
  },
  'dup/identical': {
    checks: 'Nội dung giống hệt một skill đã có trong danh mục; báo cáo dẫn tới bản sớm nhất.',
    fix: 'Dẫn link tới skill gốc.',
  },
  'dup/description-overlap': {
    checks: 'Mô tả gần giống (cosine TF-IDF ≥ 0,6) mô tả của skill khác; hai skill có thể tranh cùng một câu hỏi.',
    fix: 'Những từ bị trùng.',
  },
};

const en = {
  nav: {
    gates: 'Gates',
    verdicts: 'Verdicts',
    safety: 'Safety screen',
    lint: 'Lint rules',
    scoring: 'Benchmark scoring',
    testSets: 'Test sets',
  },
  onThisPage: 'On this page',
  gatesLead: 'Every skill version goes through four gates in order; failing one stops it there.',
  gateCols: { gate: 'Gate', question: 'Question', where: 'Runs where', passes: 'Passes when' },
  gates: [
    {
      id: 'G0',
      name: 'Safety',
      question: 'Is it dangerous?',
      where: 'Skill Lab, on submit and daily',
      passes: 'No blocking finding',
    },
    {
      id: 'G1',
      name: 'Validate',
      question: 'Is it well formed, and does everything it names exist?',
      where: 'Skill Lab, on submit and daily',
      passes: (n: number) => `0 errors, at most ${n} warnings`,
    },
    {
      id: 'G2',
      name: 'Trigger',
      question: 'Does Claude pick it at the right time?',
      where: 'Author’s GitHub Actions (L3)',
      passes: 'Recall ≥ 0.8 and precision ≥ 0.9',
    },
    {
      id: 'G3',
      name: 'Benchmark',
      question: 'Does Claude do the job better with it?',
      where: 'Author’s GitHub Actions (L4)',
      passes: 'See benchmark scoring',
    },
  ],
  proposal: 'G2 and G3 thresholds are proposals until the first test sets are published.',
  verdictsLead: 'A verdict holds for one skill version, on one model, with one test-set version.',
  verdictMeaning: {
    Unsafe: 'Failed G0. Nothing from the skill is ever run, and Claude checks are refused.',
    Invalid: 'Failed G1. Review and quick-trigger advice (L1–L2) are still allowed; L3–L4 are refused.',
    Validated: 'Passed G0 and G1. G2–G3 have not run, ran partly, or the category has no test set yet.',
    'Not qualified': 'Failed G2 or G3. The report says which, with the numbers and fixes.',
    Inconclusive: 'G3 could not decide either way. The report shows how many more runs would likely settle it.',
    Qualified: 'Passed all four gates on the reference model.',
  } as Record<string, string>,
  safetyLead:
    'Static only: Skill Lab reads the files and runs nothing. A review finding keeps the skill Validated with a warning until a maintainer clears it.',
  effect: { blocks: 'Blocks', review: 'Review', info: 'Info' },
  ruleCols: { rule: 'Rule', effect: 'Effect', severity: 'Severity', checks: 'Looks for', fix: 'Suggested fix' },
  lintLead: (n: number) =>
    `An error fails G1, a warning counts toward the ${n} G1 allows, info is shown only. This list is generated from the checks’ code.`,
  severity: { error: 'Error', warning: 'Warning', info: 'Info' },
  daily: 'Daily run',
  scoringLead: 'G3 compares runs with and without the skill on the same cases. The first rule that applies decides:',
  scoring: [
    {
      title: 'Pass, helps',
      body: 'Pass rate is at least 10 points higher with the skill (stratified CMH test, p < 0.1).',
    },
    {
      title: 'Pass, cheaper',
      body: 'Pass rate within ±5 points, and mean cost or time at least 20 % lower (p < 0.1).',
    },
    {
      title: 'Fail',
      body: 'One case is significantly worse (Fisher p < 0.1), or the skill clearly does not help by 10 points and is not cheaper.',
    },
    {
      title: 'Inconclusive',
      body: 'Anything else. The report says how many more runs per arm would likely settle it.',
    },
  ],
  allRuns:
    'Every completed official run for the same skill version and test set counts, so re-running until the numbers look good does not help.',
  testSetsLead:
    'Each category has public trigger prompts and benchmark cases, versioned and rotated so skills cannot be tuned to old cases.',
  testSetCols: { category: 'Category', versions: 'Versions' },
  noTestSets: 'No test sets are published yet. Until they are, every skill that passes G0 and G1 stays Validated.',
  noVersions: 'None yet',
};

export type StandardText = typeof en;

const vi: StandardText = {
  nav: {
    gates: 'Các cổng',
    verdicts: 'Kết luận',
    safety: 'Kiểm tra an toàn',
    lint: 'Quy tắc lint',
    scoring: 'Chấm benchmark',
    testSets: 'Bộ kiểm thử',
  },
  onThisPage: 'Trong trang này',
  gatesLead: 'Mỗi phiên bản skill đi qua bốn cổng theo thứ tự; trượt cổng nào thì dừng ở đó.',
  gateCols: { gate: 'Cổng', question: 'Câu hỏi', where: 'Chạy ở đâu', passes: 'Đạt khi' },
  gates: [
    {
      id: 'G0',
      name: 'An toàn',
      question: 'Nó có nguy hiểm không?',
      where: 'Skill Lab, khi gửi và hằng ngày',
      passes: 'Không có phát hiện chặn',
    },
    {
      id: 'G1',
      name: 'Hợp lệ',
      question: 'Nó có đúng định dạng, và mọi thứ nó nhắc tới có tồn tại không?',
      where: 'Skill Lab, khi gửi và hằng ngày',
      passes: (n: number) => `0 lỗi, tối đa ${n} cảnh báo`,
    },
    {
      id: 'G2',
      name: 'Kích hoạt',
      question: 'Claude có chọn nó đúng lúc không?',
      where: 'GitHub Actions của tác giả (L3)',
      passes: 'Recall ≥ 0,8 và precision ≥ 0,9',
    },
    {
      id: 'G3',
      name: 'Benchmark',
      question: 'Có nó, Claude có làm việc tốt hơn không?',
      where: 'GitHub Actions của tác giả (L4)',
      passes: 'Xem phần chấm benchmark',
    },
  ],
  proposal: 'Ngưỡng của G2 và G3 là đề xuất cho tới khi có bộ kiểm thử đầu tiên.',
  verdictsLead: 'Một kết luận chỉ đúng cho một phiên bản skill, trên một model, với một phiên bản bộ kiểm thử.',
  verdictMeaning: {
    Unsafe: 'Trượt G0. Không gì trong skill được chạy, và kiểm tra bằng Claude bị từ chối.',
    Invalid: 'Trượt G1. Vẫn được nhận góp ý (L1–L2); L3–L4 bị từ chối.',
    Validated: 'Qua G0 và G1. G2–G3 chưa chạy, chạy một phần, hoặc loại skill này chưa có bộ kiểm thử.',
    'Not qualified': 'Trượt G2 hoặc G3. Báo cáo nói cổng nào, kèm số liệu và cách sửa.',
    Inconclusive: 'G3 chưa kết luận được. Báo cáo cho biết cần chạy thêm bao nhiêu lần.',
    Qualified: 'Qua cả bốn cổng trên model tham chiếu.',
  },
  safetyLead:
    'Chỉ kiểm tra tĩnh: Skill Lab đọc file và không chạy gì. Phát hiện loại "xem xét" giữ skill ở Đã kiểm tra kèm cảnh báo cho tới khi người duyệt xác nhận.',
  effect: { blocks: 'Chặn', review: 'Xem xét', info: 'Thông tin' },
  ruleCols: { rule: 'Quy tắc', effect: 'Tác động', severity: 'Mức độ', checks: 'Tìm gì', fix: 'Gợi ý sửa' },
  lintLead: (n: number) =>
    `Lỗi làm trượt G1, cảnh báo tính vào giới hạn ${n} của G1, thông tin chỉ để xem. Danh sách này sinh ra từ chính mã kiểm tra.`,
  severity: { error: 'Lỗi', warning: 'Cảnh báo', info: 'Thông tin' },
  daily: 'Chạy hằng ngày',
  scoringLead:
    'G3 so sánh các lần chạy có và không có skill trên cùng các tình huống. Quy tắc đầu tiên khớp sẽ quyết định:',
  scoring: [
    {
      title: 'Đạt, giúp ích',
      body: 'Tỉ lệ đạt cao hơn ít nhất 10 điểm khi có skill (kiểm định CMH phân tầng, p < 0,1).',
    },
    {
      title: 'Đạt, rẻ hơn',
      body: 'Tỉ lệ đạt chênh trong ±5 điểm, và chi phí hoặc thời gian trung bình thấp hơn ít nhất 20 % (p < 0,1).',
    },
    {
      title: 'Trượt',
      body: 'Một tình huống kém hẳn đi (Fisher p < 0,1), hoặc skill rõ ràng không giúp được 10 điểm và cũng không rẻ hơn.',
    },
    { title: 'Chưa kết luận', body: 'Các trường hợp còn lại. Báo cáo cho biết cần chạy thêm bao nhiêu lần mỗi nhánh.' },
  ],
  allRuns:
    'Mọi lần chạy chính thức đã xong cho cùng phiên bản skill và bộ kiểm thử đều được tính, nên chạy lại cho tới khi số đẹp không có tác dụng.',
  testSetsLead:
    'Mỗi loại skill có câu hỏi kích hoạt và tình huống benchmark công khai, có phiên bản và được thay mới để không ai tối ưu theo tình huống cũ.',
  testSetCols: { category: 'Loại', versions: 'Phiên bản' },
  noTestSets: 'Chưa có bộ kiểm thử nào. Cho tới lúc đó, mọi skill qua G0 và G1 đều ở mức Đã kiểm tra.',
  noVersions: 'Chưa có',
};

const texts: Record<Locale, StandardText> = { en, vi };
const rules: Record<Locale, Record<string, RuleText>> = { en: enRules, vi: viRules };

export function standardText(locale: Locale): StandardText {
  return texts[locale];
}

export function ruleTexts(locale: Locale): Record<string, RuleText> {
  return rules[locale];
}
