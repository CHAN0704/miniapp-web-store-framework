export interface DeliveryFile {
  id: string; fileName?: string; title?: string; mime?: string; size?: number; url?: string; downloadUrl?: string;
}
declare const wx: any;
const TYPES: Record<string, string> = {
  'application/pdf': 'pdf', 'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-powerpoint': 'ppt', 'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'text/plain': 'txt', 'application/zip': 'zip', 'application/vnd.rar': 'rar', 'application/x-7z-compressed': '7z',
};
const DOCS = new Set(['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx']);
export function fileExtension(file: DeliveryFile) {
  const mime = String(file.mime || '').split(';')[0].trim().toLowerCase();
  return TYPES[mime] || /\.([a-z0-9]{1,8})$/i.exec(file.fileName || '')?.[1].toLowerCase() || 'bin';
}
export function canPreviewFile(file: DeliveryFile) { return DOCS.has(fileExtension(file)); }
export function deliveryFileError(error: any) {
  const message = String(error?.errMsg || error?.message || '');
  if (/cancel/i.test(message)) return '';
  if (/domain|域名/i.test(message)) return '文件下载域名尚未配置，请联系商家检查微信后台的 downloadFile 合法域名。';
  if (/space|quota|storage|空间/i.test(message)) return '设备可用空间不足，请清理空间后重试。';
  if (/expired|401|403|404/.test(message)) return '文件链接已失效或暂不可用，请刷新交付内容后重试。';
  return '文件下载或打开失败，请检查网络后重试；也可点击“保存或发送文件”使用其他应用打开。';
}
function call(method: string, args: Record<string, unknown>): Promise<any> {
  return new Promise((resolve, reject) => {
    if (typeof wx[method] !== 'function') { reject(new Error('当前微信版本暂不支持此操作，请更新微信')); return; }
    wx[method]({ ...args, success: resolve, fail: reject });
  });
}

/** Named local files retain their extension for the native document viewer. No clipboard fallback. */
export async function downloadDeliveryFile(file: DeliveryFile, accountId: string): Promise<string> {
  const url = file.downloadUrl || file.url || '';
  if (!/^https:\/\//i.test(url)) throw new Error('文件地址无效');
  const fs = wx.getFileSystemManager();
  const account = accountId.replace(/[^a-z0-9_-]/gi, '').slice(0,80);
  if (!account) throw new Error('请先登录');
  const directory = `${wx.env.USER_DATA_PATH}/demo_store-delivery/${account}`;
  try { fs.accessSync(directory); } catch { fs.mkdirSync(directory, true); }
  const name = String(file.fileName || file.title || '交付文件').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0,90);
  const ext = fileExtension(file);
  const fileName = name.toLowerCase().endsWith(`.${ext}`) ? name : `${name}.${ext}`;
  const path = `${directory}/${file.id.replace(/[^a-z0-9_-]/gi, '').slice(0,60)}_${fileName}`;
  let result: any;
  try {
    result = await call('downloadFile', { url, filePath: path, timeout: 120000 });
  } catch (downloadError) {
    // Small documents can use the already-configured request domain when downloadFile fails.
    // Bound memory use and keep the same signed, server-authorized URL.
    if (!file.size || file.size > 8 * 1024 * 1024) throw downloadError;
    const response = await call('request', { url, method: 'GET', responseType: 'arraybuffer', timeout: 60000 });
    if (response.statusCode !== 200 || !(response.data instanceof ArrayBuffer) || response.data.byteLength !== file.size) throw new Error(`下载失败 ${response.statusCode}`);
    fs.writeFileSync(path, response.data);
    result = { statusCode: 200, filePath: path };
  }
  if (result.statusCode !== 200) { try { fs.unlinkSync(path); } catch {} throw new Error(`下载失败 ${result.statusCode}`); }
  const downloaded = result.filePath || result.tempFilePath;
  if (!downloaded) throw new Error('下载未完成');
  if (downloaded !== path) fs.copyFileSync(downloaded, path);
  if (file.size && fs.statSync(path).size !== file.size) { try { fs.unlinkSync(path); } catch {} throw new Error('下载文件不完整'); }
  return path;
}
export async function openDeliveryDocument(path: string, file: DeliveryFile) {
  await call('openDocument', { filePath: path, fileType: fileExtension(file), showMenu: true });
}
export async function saveDeliveryDocument(path: string, file: DeliveryFile) {
  const platform = wx.getDeviceInfo?.().platform || wx.getSystemInfoSync?.().platform;
  if (['windows', 'mac'].includes(platform) && typeof wx.saveFileToDisk === 'function') {
    await call('saveFileToDisk', { filePath: path });
  } else {
    await call('shareFileMessage', { filePath: path, fileName: file.fileName || path.split('/').pop() });
  }
}
