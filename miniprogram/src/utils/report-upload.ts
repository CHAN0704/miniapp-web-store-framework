export const MAX_REPORT_IMAGE_BYTES = 5 * 1024 * 1024;

export function reportUploadError(error: any): string {
  let body = error?.data;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = undefined; } }
  const serverMessage = body?.message || body?.error;
  const message = (Array.isArray(serverMessage) ? serverMessage.join('；') : serverMessage) || error?.message || '';
  const detail = [message, error?.errMsg].filter(Boolean).map(String).filter((value, index, values) => values.indexOf(value) === index).join('；');
  const status = Number(error?.statusCode || body?.statusCode || 0);
  const suffix = `${status ? `（HTTP ${status}）` : ''}${detail ? `：${detail}` : ''}`;
  if (status === 401) return `登录已过期，请重新登录后再上传${suffix}`;
  if (status === 413 || /file too large|payload too large|entity too large|exceed.*size|超过\s*5\s*MB|大小.*超|文件过大/i.test(detail)) return `图片大小超过 5MB，请压缩后重试${suffix}`;
  if (status === 503) return `图片上传服务暂不可用，请稍后重试${suffix}`;
  if (status === 415 || /格式|HEIC|mime|unsupported.*(type|format)|图片无法读取|图片处理失败/i.test(detail)) return `图片格式不支持或文件损坏，请换用 JPG / PNG / WebP 图片${suffix}`;
  if (/domain|域名|not in domain list/i.test(detail)) return `上传域名校验失败，请联系客服检查上传域名配置${suffix}`;
  if (/network|timeout|timed out|fail.*(connect|ssl)|connection|socket|dns|网络|超时|断开/i.test(detail)) return `图片上传网络连接失败，请检查网络后重试${suffix}`;
  if (status >= 500) return `图片上传服务器出错，请稍后重试${suffix}`;
  return `图片上传失败，请重试${suffix}`;
}
