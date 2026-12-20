// Only known codes are exposed or logged; upstream messages may contain private data.
export function reportErrorCode(error: any): string {
  const message = String(error?.message || '');
  if (message === 'NETWORK_ERROR') return 'NETWORK_ERROR';
  const code = /^(?:GUARD_HTTP_\d{3}|AI_HTTP_\d{3}|IMAGE_HTTP_\d{3}|REPORT_WORD_COUNT_\d+_\d+|REPORT_[A-Z_]+|AI_[A-Z_]+|GUARD_[A-Z_]+|IMAGE_[A-Z_]+|COVER_[A-Z_]+|ILLUSTRATION_[A-Z_]+|PAYMENT_REQUIRED)$/.exec(message);
  if (code) return code[0];
  const network = `${error?.name || ''} ${message} ${error?.code || ''} ${error?.cause?.code || ''} ${error?.cause?.message || ''}`;
  if (/AbortError|timeout|timed out|TimeoutError|ETIMEDOUT/i.test(network)) return 'TIMEOUT';
  if (/fetch failed|ECONNRESET/i.test(network)) return 'NETWORK_ERROR';
  return 'GENERATION_ERROR';
}

export function isRetryableReportError(error: any): boolean {
  return /^(?:GUARD_HTTP_(?:403|429|5\d\d)|AI_HTTP_(?:408|429|5\d\d)|AI_INCOMPLETE|TIMEOUT|NETWORK_ERROR)$/.test(reportErrorCode(error));
}

export function reportErrorMessage(error: any): string {
  const code = reportErrorCode(error);
  const words = /^REPORT_WORD_COUNT_(\d+)_(\d+)$/.exec(code);
  if (words) return `正文字数未落在要求区间（当前${words[1]}/上限${words[2]}），请重试`;
  if (/^REPORT_(?:FORMAT|DESIGN_FORMAT|DECISION_FORMAT)$/.test(code)) return '报告结构未通过校验，请重试';
  if (code === 'AI_BALANCE') return '制作服务额度暂时不足，请联系客服处理，恢复后可重试';
  if (code === 'REPORT_SLIDE_COUNT') return '请选择 5 至 24 页（含封面）';
  if (code === 'REPORT_VISUAL_FORMAT') return '逐页视觉排版未通过检查，请重试';
  if (code === 'IMAGE_VISUAL_REVIEW') return '部分页面的成品检查未通过，未交付该版本，可重试或联系客服';
  if (code === 'IMAGE_JOB_TIMEOUT') return '逐页生图耗时过长，已保留完成页面，重试后会继续制作';
  if (code === 'REPORT_EXPORT_CONFIG') return 'PPT制作环境暂未就绪，请联系客服';
  if (code === 'TIMEOUT') return '制作超时，请重试';
  if (/^ILLUSTRATION_/.test(code)) return '正文插图暂未生成成功，请重试或联系客服';
  if (/^GUARD_/.test(code)) return '安全检查暂时失败，请稍后重试';
  if (/^(?:IMAGE_|COVER_)/.test(code)) return '定制封面暂未生成成功，请重试或联系客服';
  if (/^AI_HTTP_|^NETWORK_ERROR$/.test(code)) return '上游服务暂时繁忙或连接失败，请稍后重试';
  if (code === 'AI_INCOMPLETE') return '报告内容未生成完整，请重试';
  if (code === 'REPORT_CONTENT_CHECK') return '报告内容未通过校验，请重试';
  if (code === 'REPORT_TOO_LONG') return '报告内容超出长度限制，请重试';
  if (code === 'PAYMENT_REQUIRED') return '付款状态未确认，请刷新订单或联系客服';
  return '本次制作未成功，可重试或联系客服';
}
