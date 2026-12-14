import type { StatementError } from '@/lib/transactions/ibkr/csv';
import type { PreviewRow } from '@/lib/transactions/ibkr/preview';

// Route-only text: do not ship statement-specific guidance with every dashboard request.
export function labels(locale: string) {
  const zh = locale === 'zh-CN';
  const errors: Record<StatementError['code'], string> = {
    csv: zh ? 'CSV 引号或编码有误。请重新导出 UTF-8 文件。' : 'Invalid quoting or encoding. Export the file again as UTF-8 CSV.',
    unreadable: zh ? '读不到这个文件，请重新选择 UTF-8 CSV。' : 'Could not read this file. Choose a UTF-8 CSV.',
    limit: zh ? '文件过大或过于复杂，请缩短报表日期范围。' : 'This file exceeds the size or complexity limit. Try a shorter period.',
    header: zh ? '未找到完整、唯一的英文交易表头，请检查下方的导出设置。' : 'Missing or ambiguous English trade headers. Check the export settings below.',
    account: zh ? '每次仅处理一个账户。请检查 ClientAccountID，按账户分别导出。' : 'Use a single account per CSV, including ClientAccountID on every execution.',
    secure: zh ? '生成交易标识需要 HTTPS 或 localhost。' : 'Use HTTPS or localhost to generate trade keys.',
  };
  const issues: Record<NonNullable<PreviewRow['issue']>, string> = {
    width: zh ? '列数与表头不符' : 'Wrong column count',
    asset: zh ? '非股票或 ETF' : 'Not a stock or ETF',
    level: zh ? '不支持该明细级别' : 'Unsupported detail level',
    date: zh ? '成交日期无效' : 'Invalid trade date',
    numbers: zh ? '股数或价格无效' : 'Invalid units or price',
    side: zh ? '方向与股数不符' : 'Check side and units',
    currency: zh ? '暂不支持该币种' : 'Unsupported currency',
    fee: zh ? '佣金无效或包含返佣' : 'Missing or invalid commission',
    feeCurrency: zh ? '佣金币种不符' : 'Commission currency mismatch',
    tax: zh ? '税费非零或缺失' : 'Nonzero or missing taxes',
    event: zh ? '非普通交易或涉及更正' : 'Special or corrected trade',
    ticker: zh ? '需核对上市地与代码' : 'Check listing and ticker',
    identity: zh ? '缺少有效 Trade ID' : 'Invalid or missing Trade ID',
    bounds: zh ? '超出导入限额' : 'Outside API limits',
    activity: zh ? '无成交 ID，仅供查阅' : 'No fill ID · view only',
    conflict: zh ? '成交 ID 冲突或被更正' : 'Conflicting or reversed ID',
    duplicate: zh ? '重复，见原行' : 'Duplicate of line',
  };
  return {
    errors, issues,
    title: zh ? '预览 IBKR 交易' : 'Preview IBKR trades',
    back: zh ? '返回交易记录' : 'Back to transactions',
    local: zh ? '仅在本机处理' : 'Local only',
    price: zh ? '单价' : 'Price',
    intro: zh ? '核对成交、费用和重复记录。文件不会上传，也不会写入投资组合。'
      : 'Check fills, fees and duplicates. No file uploads or changes to your portfolio.',
    open: zh ? '选择 CSV' : 'Choose CSV',
    demo: zh ? '查看示例' : 'Try a sample',
    clear: zh ? '清空' : 'Clear',
    loading: zh ? '正在本机读取…' : 'Reading locally…',
    sample: zh ? '示例数据' : 'Sample data',
    file: zh ? '选择一份 IBKR 报表' : 'Select an IBKR statement',
    fileHint: zh ? '英文表头 · UTF-8 CSV · 最大 2 MB' : 'English headers · UTF-8 CSV · up to 2 MB',
    settings: zh ? '如何从 IBKR 导出？' : 'IBKR export settings',
    setup: zh ? '在 Activity Flex Query 中只选一个账户的 Trades，明细选 Executions，使用 yyyyMMdd 日期和英文列名，关闭已取消交易及账户别名。'
      : 'Choose one account in Activity Flex Query → Trades → Executions. Use yyyyMMdd and English headers. Turn off cancelled trades and account aliases.',
    fields: zh ? '必选字段' : 'Required columns',
    limits: zh ? '仅为可识别的美元美股、港元港股和 ETF 生成预检文件。税费必须为零，佣金须同币种。可查看普通 Activity 报表的股票订单，但无法导出。'
      : 'Only recognized US (USD) and Hong Kong (HKD) stocks and ETFs with zero taxes and same-currency commissions qualify. Activity statement orders are view-only.',
    activeNote: zh ? '普通报表显示的是订单，缺少逐笔成交 ID。请改用 Activity Flex Query → Executions 生成预检文件。'
      : 'These order summaries lack fill IDs. Use Activity Flex Query → Executions for JSON export.',
    scope: zh ? '仅检查 Trades，未比对已有记录。' : 'Trades only. Not checked against existing entries.',
    skipped: zh ? '已略过其他行：' : 'Other lines skipped: ',
    all: zh ? '全部' : 'All',
    ready: zh ? '可导出' : 'Eligible',
    review: zh ? '待复核' : 'Review',
    duplicate: zh ? '重复' : 'Duplicates',
    passed: zh ? '通过' : 'Eligible',
    line: zh ? '原行号' : 'Line',
    result: zh ? '检查结果' : 'Result',
    none: zh ? '此分类下没有记录' : 'No entries in this view',
    download: zh ? '下载预检 JSON' : 'Download dry-run JSON',
    batch: zh ? '批次' : 'Batch',
    downloadHint: zh ? '只导出通过的成交，顺序与原文件一致。请替换 portfolioId，保留 dryRun: true。'
      : 'Only eligible fills, in file order. Replace portfolioId and keep dryRun: true.',
  };
}
