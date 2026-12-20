import { useEffect, useRef, useState } from 'react';
import { View, Text, Image, Textarea, Button, Input } from '@tarojs/components';
import Taro, { useDidShow, useRouter } from '@tarojs/taro';
import NavBar from '../../components/NavBar';
import { API_BASE } from '../../config';
import { get, post } from '../../services/request';
import { userStore } from '../../store/user';
import { useTheme } from '../../store/theme';
import { navigation } from '../../utils/navigation';
import { formatAmount } from '../../utils/format';
import { MAX_REPORT_IMAGE_BYTES, reportUploadError } from '../../utils/report-upload';
import { REPORT_DOWNLOAD_NOTICE } from '../../utils/report-copy';
import { assertPrivacyConsent, ensureWechatPrivacy, privacyErrorMessage } from '../../utils/privacy';
import { openLogin } from '../../utils/auth';
import './index.scss';

interface Version {
  id: string; number: number; kind: string; requirements: string; status: string; error: string; attachmentCount: number;
  pageCount: number; previews: string[]; canDownload: boolean; canRetry: boolean; quotedPrice: number; orderId?: string; orderStatus?: string; usageNotice?: string;
  progress?: { stage: string; label: string; summary: string; elapsedSeconds: number; overdue: boolean; estimatedRemainingMin: number | null; estimatedRemainingMax: number | null; estimateNote: string };
}
interface Project {
  id: string; title: string; serviceId: string; initialPrice: number; revisionPrice: number; freeRevisionUsed: boolean;
  basePaid: boolean; busy: boolean; readiness: { available: boolean; reason: string }; versions: Version[];
}
interface Attachment { id: string; name: string; localPath: string; include?: boolean }
const LABELS: Record<string, string> = { CHECKING: '正在检查修改要求', WAITING_PAYMENT: '修改要求已通过 · 待付款', QUEUED: '已提交 · 排队制作中', RUNNING: '正在检查与制作报告', READY: '报告已完成', FAILED: '本次制作未成功', REJECTED: '请调整本次要求', CANCELLED: '已撤销这次修改' };
const pending = (v: Version) => ['QUEUED', 'RUNNING', 'CHECKING'].includes(v.status);
const failureMessage = (v: Version) => {
  if (v.canRetry) return v.error;
  const [reason] = (v.error || '本次制作未成功').split(/[；;]/);
  const notes = [
    reason.replace(/[,，]?\s*(?:请重试|可重试).*$/, ''),
    '自动重试次数已用完，请联系客服协助处理',
  ];
  if (v.error.includes('未扣除免费修改次数')) notes.push('未扣除免费修改次数');
  if (v.error.includes('已付订单无需重复付款')) notes.push('已付订单无需重复付款');
  return notes.filter(Boolean).join('；') + '。';
};
const MAX_ATTACHMENTS = 7;
const PPT_ASSETS = API_BASE.replace(/\/api\/?$/, '') + '/uploads/career-ppt-cinema-v2';
const SLIDE_SAMPLES = ['封面设计', '岗位认知', '行动路线'];
const TRACKS = ['挑战杯', '互联网+ / 创新大赛', '科创答辩', '成长赛道', '就业赛道', '可填写模板'];
const STYLES = ['电影工业', '电影人文', '电影自然', '电影史诗', '科技蓝', '自然绿', '人文暖色'];
const ASSETS = `${API_BASE.replace(/\/api\/?$/, '')}/uploads/report-studio-v1`;
const SHOWCASE = [
  { image: 'rail-cover.jpg', title: '铁路物流 · 日落叙事', tag: '封面设计', description: '把专业方向融入视觉表达' },
  { image: 'editorial-cover.jpg', title: '暖调人文 · 编辑质感', tag: '封面设计', description: '用克制的版式呈现个人规划' },
  { image: 'contents-page.jpg', title: '清晰目录 · 有序表达', tag: '内页排版', description: '让内容层次与阅读节奏更清楚' },
];
const eta = (v: Version) => {
  if (!v.progress || v.progress.stage === 'QUEUED') return '开始后通常约 2–6 分钟';
  if (v.progress.overdue) return '耗时超出预计，正在继续处理';
  const min = Math.max(1, Math.ceil((v.progress.estimatedRemainingMin || 60) / 60));
  const max = Math.max(min, Math.ceil((v.progress.estimatedRemainingMax || 120) / 60));
  return min === max ? `预计还需约 ${max} 分钟` : `预计还需约 ${min}–${max} 分钟`;
};

export default function AIReport() {
  const { theme } = useTheme();
  const router = useRouter();
  const [serviceId, setServiceId] = useState(router.params.serviceId || '');
  const ppt = serviceId === 'ai-career-ppt';
  const [track, setTrack] = useState(TRACKS[0]);
  const [level, setLevel] = useState('省赛');
  const [subject, setSubject] = useState('');
  const [design, setDesign] = useState(STYLES[0]);
  const [id, setId] = useState(router.params.id || '');
  const [project, setProject] = useState<Project | null>(null);
  const [service, setService] = useState<any>(null);
  const [ready, setReady] = useState<{ available: boolean; reason: string; defaultPageMin?: number; defaultPageMax?: number; requirementsPlaceholder?: string; upstreamDisclosure?: string }>();
  const [requirements, setRequirements] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<string[]>([]);
  const [downloading, setDownloading] = useState('');
  const lock = useRef(false);
  const confirmAIData = async (upload = false) => {
    const token = userStore.token;
    if (!token) { void openLogin(); return false; }
    const status = await get<{ available: boolean; upstreamDisclosure?: string }>('/reports/status', { auth: false });
    const supplier = status.upstreamDisclosure?.trim();
    if (!status.available || !supplier || !supplier.includes('.')) {
      throw new Error('暂时无法确认 AI 服务及接收方，请稍后再试');
    }
    if (token !== userStore.token) return false;
    const result = await Taro.showModal({
      title: upload ? '添加要求图片' : ppt ? 'PPT 资料处理说明' : 'AI 报告资料处理说明',
      content: (upload ? '选图或拍照后立即上传至商店，移除仅取消草稿引用。请先遮挡无关信息。' : '') +
        '提交制作时，文字、所选图片和必要上下文将交给' + supplier +
        '进行内容检查、撰写及按需设计封面和插图。处理地点尚未全部核实，可能涉及境外。请勿提供敏感资料。取消不影响浏览。',
      confirmText: upload ? '同意选图' : '同意提交', cancelText: '暂不使用',
    });
    return result.confirm && token === userStore.token;
  };
  useEffect(() => {
    const owner = userStore.token;
    return userStore.subscribe(() => {
      if (owner !== userStore.token) {
        setAttachments([]); setRequirements(''); setProject(null);
      }
    });
  }, []);
  const currentId = useRef(id); currentId.current = id;
  const load = async () => {
    if (!currentId.current) return;
    const requestId = currentId.current;
    try { const p = await get<Project>(`/reports/${requestId}`); if (requestId === currentId.current) { setProject(p); setServiceId(p.serviceId); } }
    catch (e: any) { setError(e.message || '报告加载失败'); }
  };
  useEffect(() => {
    get<any>('/reports/status', { auth: false }).then(setReady).catch(() => setReady({ available: false, reason: '暂时无法连接 AI 服务' }));
    if (serviceId) get<any>(`/services/${serviceId}`, { auth: false }).then(setService).catch(() => {});
  }, [serviceId]);
  useEffect(() => { void load(); }, [id]);
  useDidShow(() => { void load(); });
  const hasPending = project?.versions.some(pending);
  useEffect(() => {
    if (!id || !hasPending) return;
    const timer = setInterval(() => { void load(); }, 5000);
    return () => clearInterval(timer);
  }, [id, hasPending]);

  const addImages = async () => {
    if (uploading || busy || attachments.length >= MAX_ATTACHMENTS) return;
    const token = userStore.token;
    if (!token) { void openLogin(); return; }
    setUploading(true); setError('');
    try {
      if (!await confirmAIData(true)) return;
      await ensureWechatPrivacy();
      if (token !== userStore.token) return;
      const chosen = await Taro.chooseImage({ count: MAX_ATTACHMENTS - attachments.length, sizeType: ['compressed'], sourceType: ['album', 'camera'] });
      for (const path of chosen.tempFilePaths) {
        // File-info support varies by platform. Failure here must not prevent upload.
        let size = chosen.tempFiles?.find(file => file.path === path)?.size;
        try { const info = await Taro.getFileInfo({ filePath: path }); if ('size' in info) size = info.size; } catch {}
        if (typeof size === 'number' && size > MAX_REPORT_IMAGE_BYTES) {
          throw new Error('图片大小超过 5MB，请压缩后重试');
        }
        assertPrivacyConsent();
        if (token !== userStore.token) return;
        const response = await Taro.uploadFile({
          url: `${API_BASE}/reports/attachments`,
          filePath: path,
          name: 'file',
          header: { Authorization: `Bearer ${userStore.token}` },
        });
        if (token !== userStore.token) return;
        let body: any = {};
        try { body = typeof response.data === 'string' ? JSON.parse(response.data || '{}') : (response.data || {}); }
        catch { body = {}; }
        const message = Array.isArray(body?.message) ? body.message.join('；') : (body?.message || body?.error || '');
        if ((response.statusCode !== 201 && response.statusCode !== 200) || (body && 'code' in body && body.code !== 0)) {
          throw { statusCode: response.statusCode, message, errMsg: response.errMsg };
        }
        const data = body?.data || body;
        if (!data?.id) throw new Error('服务器未返回图片编号，请重试');
        setAttachments(items => [...items, { ...data, localPath: path }]);
      }
    } catch (e: any) {
      if (!/chooseImage:fail cancel/i.test(String(e?.errMsg || e?.message || ''))) {
        if (token !== userStore.token) return;
        if (Number(e?.statusCode) === 401) userStore.clear();
        setError(privacyErrorMessage(e) || (/无法确认 AI/.test(e?.message) ? e.message : reportUploadError(e)));
      }
    } finally { setUploading(false); }
  };
  const submit = async () => {
    if (lock.current || uploading) return;
    if (requirements.trim().length < 10) { setError('请至少输入 10 个字，说明背景、职业目标或修改要求'); return; }
    if (project?.freeRevisionUsed) {
      const confirmation = await Taro.showModal({ title: '额外修改', content: `一次免费修改已使用。本次要求通过检查后需支付 ¥${formatAmount(project.revisionPrice)}，付款后开始制作。`, confirmText: '提交要求' });
      if (!confirmation.confirm) return;
    }
    lock.current = true; setBusy(true); setError('');
    try {
      if (!await confirmAIData()) return;
      const options = ppt && !id ? ['比赛类型：' + track, '展示级别：' + level, '视觉风格：' + design, subject.trim() ? '项目题材：' + subject.trim() : ''].filter(Boolean) : [];
      const submission = {
        requirements: [requirements.trim(), ...options].join('\n'),
        attachmentIds: attachments.map(a => a.id),
        ...(ppt ? { slideImageIds: attachments.filter(a => a.include).map(a => a.id) } : {}),
      };
      if (id) {
        await post(`/reports/${id}/revisions`, submission);
        await load();
      } else {
        const result = await post<{ id: string }>('/reports', { serviceId, ...submission });
        currentId.current = result.id; setId(result.id); await load();
      }
      setRequirements(''); setAttachments([]);
    } catch (e: any) { setError(e.message || '提交失败，请重试'); }
    finally { lock.current = false; setBusy(false); }
  };
  const checkout = async (v: Version) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try {
      const result = await post<{ orderId: string; paid: boolean }>(`/reports/${id}/versions/${v.id}/checkout`);
      if (result.paid) { await load(); return; }
      await navigation.navigateTo({ url: `/pages/checkout/index?orderId=${encodeURIComponent(result.orderId)}` });
    } catch (e: any) { setError(e.message || '订单创建失败'); }
    finally { lock.current = false; setBusy(false); }
  };
  const action = async (v: Version, name: 'retry' | 'cancel') => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try {
      if (name === 'retry' && !await confirmAIData()) return;
      await post(`/reports/${id}/versions/${v.id}/${name}`);
      await load();
    }
    catch (e: any) { setError(e.message || '操作失败'); }
    finally { lock.current = false; setBusy(false); }
  };
  const preview = async (v: Version, index: number) => {
    try {
      const refreshed = await get<Project>(`/reports/${id}`);
      const version = refreshed.versions.find(x => x.id === v.id);
      const urls = (version?.previews || []).map(path => API_BASE + path);
      if (urls.length) await Taro.previewImage({ current: urls[index], urls });
    } catch (e: any) { setError(e.message || '预览打开失败'); }
  };
  const download = async (v: Version, format: 'pdf' | 'docx' | 'pptx') => {
    if (downloading) return;
    setDownloading(v.id + format); setError('');
    try {
      // Refresh authenticated state before requesting a binary file.
      await get<Project>(`/reports/${id}`);
      const url = `${API_BASE}/reports/${id}/versions/${v.id}/files/${format}`;
      if (process.env.TARO_ENV === 'h5') {
        const response = await fetch(url, { headers: { Authorization: `Bearer ${userStore.token}` } });
        if (!response.ok) throw new Error('文件未解锁或登录已失效，请刷新并确认付款状态');
        const objectUrl = URL.createObjectURL(await response.blob());
        const disposition = response.headers.get('Content-Disposition') || '';
        const encodedName = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
        let name = `${ppt ? '职业规划PPT' : '职业生涯规划报告'}-v${v.number}.${format}`;
        if (encodedName) { try { name = decodeURIComponent(encodedName); } catch {} }
        const link = document.createElement('a'); link.href = objectUrl; link.download = name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '');
        document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
      } else {
        // wx.downloadFile needs a separate "downloadFile legal domain" in the MP console; wx.request (already whitelisted) does not.
        const res = await Taro.request({ url, method: 'GET', header: { Authorization: `Bearer ${userStore.token}` }, responseType: 'arraybuffer', timeout: 60000 });
        if (res.statusCode !== 200 || !(res.data instanceof ArrayBuffer) || res.data.byteLength < 100) throw new Error('下载失败，请确认付款状态或重新登录');
        const fs = Taro.getFileSystemManager();
        const base = Taro.env.USER_DATA_PATH;
        const names = [`${ppt ? '职业规划PPT' : '职业生涯规划报告'}-v${v.number}.${format}`, `career-report-v${v.number}.${format}`];
        let opened = false; let lastErr = '';
        for (const fname of names) {
          const filePath = `${base}/${fname}`;
          try {
            await new Promise<void>((resolve, reject) => fs.writeFile({ filePath, data: res.data as ArrayBuffer, success: () => resolve(), fail: reject }));
            await Taro.openDocument({ filePath, fileType: format, showMenu: true });
            opened = true; break;
          } catch (err: any) { lastErr = err?.errMsg || err?.message || ''; }
        }
        if (!opened) throw new Error(`文件打开失败，请重试${lastErr ? '（' + lastErr.slice(0, 60) + '）' : ''}`);
      }
    } catch (e: any) { setError(e.message || '文件打开失败，请重试'); }
    finally { setDownloading(''); }
  };
  const latest = project?.versions.filter(v => v.status !== 'CANCELLED').slice(-1)[0];
  const canCompose = !id && Boolean(serviceId) || Boolean(project?.basePaid && !project.busy && latest && ['READY', 'REJECTED'].includes(latest.status));
  const available = project?.readiness.available ?? ready?.available;
  const price = project?.initialPrice ?? service?.price ?? (ppt ? 1490 : 1000);
  const notice = ppt ? '逐页预览，付款后在本页下载 PPTX 和 PDF。' : REPORT_DOWNLOAD_NOTICE;
  const openShowcase = (index: number) => Taro.previewImage({ current: `${ASSETS}/${SHOWCASE[index].image}`, urls: SHOWCASE.map(item => `${ASSETS}/${item.image}`) });
  const openHistory = () => navigation.navigateTo({ url: '/pages/report-history/index' + (serviceId ? `?serviceId=${encodeURIComponent(serviceId)}` : '') });
  const startWriting = () => Taro.pageScrollTo({ selector: '#report-composer', duration: 0 });

  return <View className={`page ai-report ${ppt ? 'ppt-studio' : ''} theme-${theme}`}>
    <NavBar title={ppt ? "比赛路演 PPT 制作" : "职业生涯规划报告"} showBack />
    <View className="ar-wrap">
      <View className="ar-topline"><Text className="ar-studio-label"><Text className="ar-studio-dot" />{ppt ? 'AI 比赛路演工作室' : 'AI 职业规划工作室'}</Text><Button className="ar-history-link" onClick={openHistory}>制作记录 <Text>↗</Text></Button></View>
      <View className="ar-hero">
        {ppt ? <>
          <View className="ar-heading"><Text className="ar-eyebrow">CINEMATIC PITCH</Text>
            <Text className="ar-title">让你的项目，<Text className="ar-accent">拥有电影感的开场。</Text></Text>
            <Text className="ar-hero-copy">填写比赛、项目题材和真实材料。按主题设计电影场景，逐页预览后购买。</Text>
          </View>
          <View className="ppt-sample" onClick={() => Taro.previewImage({ current: PPT_ASSETS + '/1.jpg', urls: SLIDE_SAMPLES.map((_, i) => PPT_ASSETS + '/' + (i + 1) + '.jpg') })}>
            <Image src={PPT_ASSETS + '/1.jpg'} className="ppt-cover" mode="widthFix" />
          </View>
        </> : <>
        <View className="ar-heading"><Text className="ar-eyebrow">CAREER PLANNING / 为你的未来提笔</Text><Text className="ar-title">把你的方向，<Text className="ar-accent">写成看得见的未来。</Text></Text><Text className="ar-hero-copy">从专业、兴趣到行动计划，<Text>做一份属于自己的职业生涯规划。</Text></Text></View>
        <View className="ar-hero-art"><Image className="ar-hero-image" src={`${ASSETS}/studio-hero.jpg`} mode="aspectFill" /><Text className="ar-art-label">AI 风格示意</Text><View className="ar-hero-caption"><Text>有内容，也有好设计。</Text><Text>PDF · WORD</Text></View></View>
        </>}
        <View className="ar-benefits"><View><Text className="ar-benefit-value">免费<Text>预览</Text></Text><Text className="ar-benefit-label">先看成品再决定</Text></View><View><Text className="ar-benefit-value"><Text>¥</Text>{formatAmount(price)}</Text><Text className="ar-benefit-label">{ppt ? 'PPTX + PDF' : '首次解锁双格式'}</Text></View><View><Text className="ar-benefit-value">1<Text>次</Text></Text><Text className="ar-benefit-label">含免费售后修改</Text></View></View>
        {!id && serviceId && <Button className="ar-primary ar-hero-cta" onClick={startWriting}>{ppt ? '开始制作我的 PPT' : '开始定制我的报告'} <Text>↗</Text></Button>}
      </View>
      {!id && ppt && <View className="ar-showcase"><Text className="ar-section-title">作品展示</Text>
        <View className="ppt-examples">{SLIDE_SAMPLES.slice(1).map((name, index) => <View key={name} className="ppt-example" onClick={() => Taro.previewImage({ current: PPT_ASSETS + '/' + (index + 2) + '.jpg', urls: SLIDE_SAMPLES.map((_, i) => PPT_ASSETS + '/' + (i + 1) + '.jpg') })}>
          <Image className="ppt-cover" src={PPT_ASSETS + '/' + (index + 2) + '.jpg'} mode="widthFix" /><Text>{name} ↗</Text></View>)}</View>
        <Text className="ar-showcase-disclaimer">虚构样例 · 点击放大。成品按你的职业方向与资料设计，附逐页演讲备注。</Text></View>}
      {!id && !ppt && <View className="ar-showcase">
        <View className="ar-section-heading"><View><Text className="ar-section-kicker">SELECTED WORKS</Text><Text className="ar-section-title">先看看，报告可以有多出彩</Text></View><Text className="ar-section-hint">点击放大 ↗</Text></View>
        <View className="ar-showcase-grid">{SHOWCASE.map((item, i) => <View className="ar-showcase-item" key={item.image} onClick={() => openShowcase(i)}>
          <View className="ar-showcase-frame"><Image className="ar-showcase-image" src={`${ASSETS}/${item.image}`} mode="aspectFit" lazyLoad /><Text className="ar-showcase-tag">{item.tag}</Text><Text className="ar-zoom-mark">↗</Text></View><Text className="ar-showcase-title">{item.title}</Text><Text className="ar-showcase-description">{item.description}</Text>
        </View>)}</View>
        <Text className="ar-showcase-disclaimer">客户成果节选 · 身份信息已打码 · 风格可按需求定制</Text>
      </View>}
      {!id && <View className="ar-workflow"><View><Text className="ar-step-number">01</Text><Text>写下需求</Text></View><Text className="ar-step-connector">···</Text><View><Text className="ar-step-number">02</Text><Text>免费预览</Text></View><Text className="ar-step-connector">···</Text><View><Text className="ar-step-number">03</Text><Text>付款取文件</Text></View></View>}
      {project && <View className="ar-project-heading"><Text className="ar-section-kicker">MY REPORT</Text><Text className="ar-section-title">{project.title}</Text></View>}
      {project?.versions.map(v => <View className="ar-version" key={v.id}>
        <View className="ar-user"><Text className="ar-speaker">你 · {v.number === 1 ? '首次制作' : `v${v.number} 修改要求`}</Text><Text className="ar-copy">{v.requirements}</Text>{v.attachmentCount > 0 && <Text className="ar-muted">已附 {v.attachmentCount} 张需求图片</Text>}</View>
        <View className="ar-assistant ar-card"><View className="ar-status-line"><Text className="ar-speaker">规划助手</Text><Text className={`ar-status ${v.status === 'REJECTED' ? 'ar-status--warning' : ''}`}>{ppt ? (LABELS[v.status] || v.status).replace('报告', 'PPT') : LABELS[v.status] || v.status}</Text></View>
          {v.usageNotice && <View className="ar-usage-notice"><Text>{v.usageNotice}</Text></View>}
          {pending(v) && <View className="ar-progress" aria-live="polite"><View className="ar-progress-top"><View className="ar-progress-signal" /><Text>{v.progress?.label || '等待制作'}</Text></View><Text className="ar-copy">{v.progress?.summary || '需求已保存，轮到你的任务后自动开始。'}</Text><Text className="ar-muted">{notice}</Text>{v.error && <Text className="ar-muted">{v.error}</Text>}<View className="ar-progress-steps">{['需求检查', '内容撰写', '定制设计', '文件排版'].map((label, i) => <View className={`ar-progress-step ${['SECURITY', 'WRITING', 'COVER', 'LAYOUT'].indexOf(v.progress?.stage || '') >= i ? 'is-active' : ''}`} key={label}><Text>{i + 1}</Text><Text>{label}</Text></View>)}</View><View className="ar-eta"><Text>{eta(v)}</Text><Text>自动保存，无需一直停留</Text></View><Text className="ar-muted">{v.progress?.estimateNote || '时间为粗略估计。完成后可在制作记录查看，无需重复提交。'}</Text></View>}
          {(v.status === 'FAILED' || v.status === 'REJECTED') && <Text className="ar-warning">{v.status === 'FAILED' ? failureMessage(v) : v.error}</Text>}
          {v.status === 'REJECTED' && v.kind === 'INITIAL' && <Button onClick={() => { setId(''); currentId.current = ''; setProject(null); setError(''); }}>重新填写制作要求</Button>}
          {v.status === 'READY' && <>
            <Text className="ar-muted">{notice}</Text>
            <Text className="ar-copy">v{v.number} 已完成，共 {v.pageCount} 页。点击图片可放大查看。</Text>
            <Text className="ar-muted">{ppt ? '演讲稿在 PowerPoint 备注区。可继续修改文字和照片，PDF 适合直接展示。' : 'PDF 为最终排版版本。Word 正文可编辑，分页可能随软件和字体变化。'}</Text>
            <View className="ar-previews">{v.previews.slice(0, expanded.includes(v.id) ? v.previews.length : 2).map((path, i) => <View className="ar-preview" key={path.split('?')[0]} onClick={() => preview(v, i)}>
              <Image src={API_BASE + path} mode="widthFix" lazyLoad className="ar-preview-image" /><Text>第 {i + 1} 页 · 点击放大</Text>
            </View>)}</View>
            {v.pageCount > 2 && <Text className="ar-text-action" onClick={() => setExpanded(items => items.includes(v.id) ? items.filter(x => x !== v.id) : [...items, v.id])}>{expanded.includes(v.id) ? '收起预览' : `展开全部 ${v.pageCount} 页`}</Text>}
            {v.canDownload ? <View className="ar-actions"><Button disabled={Boolean(downloading)} onClick={() => download(v, 'pdf')}>{downloading === v.id + 'pdf' ? '正在下载…' : '下载 PDF'}</Button><Button disabled={Boolean(downloading)} onClick={() => download(v, ppt ? 'pptx' : 'docx')}>{downloading === v.id + (ppt ? 'pptx' : 'docx') ? '正在下载…' : ppt ? '下载 PPTX' : '下载 Word'}</Button></View>
              : v.kind === 'INITIAL' && !project.basePaid && <Button className="ar-primary" disabled={busy || !available || v.orderStatus === 'REFUNDED'} onClick={() => checkout(v)}>¥{formatAmount(v.quotedPrice)} · 付款解锁 {ppt ? 'PPTX / PDF' : 'PDF / Word'}</Button>}
          </>}
          {v.status === 'WAITING_PAYMENT' && <><Text className="ar-copy">这次修改要求已通过检查。支付 ¥{formatAmount(v.quotedPrice)} 后开始制作，原版文件可继续下载。</Text><View className="ar-actions"><Button className="ar-primary" disabled={busy || !available} onClick={() => checkout(v)}>支付修改费 ¥{formatAmount(v.quotedPrice)}</Button><Button disabled={busy} onClick={() => action(v, 'cancel')}>撤销本次修改</Button></View></>}
          {v.canRetry && <Button disabled={busy || !available} onClick={() => action(v, 'retry')}>重试本次制作 · 无需重复付款</Button>}
        </View>
      </View>)}
      {error && <View className="ar-warning ar-card" role="alert"><Text>{error}</Text></View>}
      {!available && ready && <View className="ar-warning ar-card"><Text>{project?.readiness.reason || ready.reason}</Text></View>}
      {canCompose && <View className="ar-card ar-composer" id="report-composer">
        <View className="ar-composer-heading"><View><Text className="ar-section-kicker">{id ? 'REFINE YOUR REPORT' : 'LET’S MAKE IT YOURS'}</Text><Text className="ar-card-title">{id ? project?.freeRevisionUsed ? '提出额外修改要求' : '申请 1 次免费修改' : '填写你的项目与要求'}</Text></View><Text className="ar-assistant-badge">AI 规划助手</Text></View>
        <Text className="ar-composer-intro">{id ? '把需要调整的地方一次告诉我，我们继续打磨。' : ppt ? '说一说你做过什么、遇到了什么难题、怎样解决。可以补充页数、演讲时长和学校要求。' : '专业、职业目标、字数与老师要求，越具体越贴合。'}</Text>
        {!id && ppt && <View className="ppt-options">
          <Text className="ppt-label">比赛类型</Text><View className="ppt-choices">{TRACKS.map(t => <Text key={t} onClick={() => setTrack(t)} className={track === t ? 'selected' : ''}>{t}</Text>)}</View>
          <Text className="ppt-label">展示级别</Text><View className="ppt-choices">{['校赛', '省赛', '国赛'].map(t => <Text key={t} onClick={() => setLevel(t)} className={level === t ? 'selected' : ''}>{t}</Text>)}</View>
          <Text className="ppt-label">项目题材</Text><Input className="ppt-subject" value={subject} maxlength={80} onInput={e => setSubject(e.detail.value)} placeholder="例如：低空经济、智慧农业、AI教育、医疗器械" />
          <Text className="ppt-label">视觉风格</Text><View className="ppt-choices">{STYLES.map(t => <Text key={t} onClick={() => setDesign(t)} className={design === t ? 'selected' : ''}>{t}</Text>)}</View>
        </View>}
        {!id && !ppt && <View className="ar-input-hints"><Text>个人背景</Text><Text>目标职业</Text><Text>字数 / 版式</Text></View>}
        <View className="ar-input-shell"><Textarea value={requirements} maxlength={ppt ? 5700 : 6000} autoHeight={false} className="ar-textarea" placeholderClass="ar-placeholder" onInput={e => setRequirements(e.detail.value)} placeholder={id ? '请说明希望修改的段落、方向、版式或封面。每次提交会生成一个完整新版本。' : ppt ? '例如：参加挑战杯省赛，项目是校园低成本节水系统，做16页、5分钟路演。已有传感器原型和一轮测试，请突出技术创新、试验方法与商业模式，不虚构数据。' : (ready?.requirementsPlaceholder || '例如：把你的名字 专业名称 学号 班级 性格 兴趣爱好 和实践经历 职业目标 要不要目录和封面 简单告诉我就行')} /><View className="ar-counter"><Text>{ppt ? '允许上传照片和要求截图' : '支持补充图片要求'}</Text><Text>{requirements.length} / {ppt ? 5700 : 6000}</Text></View></View>
        {ppt && <Text className="ar-format-note">{id ? '不选新照片时沿用原图。选择新的入稿照片将替换原有照片。' : '默认 16 页，可指定 5–24 页（含封面）。'} 要求截图选“仅供参考”，实践照片点选“放入成品”。每页最多一张入稿照片。</Text>}
        {!id && !ppt && <Text className="ar-format-note">默认 {ready?.defaultPageMin ?? 6}–{ready?.defaultPageMax ?? 7} 页简洁正文，语气贴合你的职业与性格；封面、目录及指定页数按需制作。</Text>}
        {!!attachments.length && <View className="ar-attachments">{attachments.map(a => <View key={a.id}><Image src={a.localPath} mode="aspectFill" />{ppt && <Text className={a.include ? 'ppt-use selected' : 'ppt-use'} onClick={() => setAttachments(items => items.map(x => x.id === a.id ? { ...x, include: !x.include } : x))}>{a.include ? '✓ 放入成品' : '仅供参考'}</Text>}<Text onClick={() => setAttachments(items => items.filter(x => x.id !== a.id))}>移除</Text></View>)}</View>}
        <View className="ar-composer-tools"><Text className="ar-text-action" onClick={addImages}>{uploading ? '正在上传…' : `＋ 添加要求图片（${attachments.length}/${MAX_ATTACHMENTS}）`}</Text></View>
        <Text className="ar-muted" onClick={() => navigation.navigateTo({ url: '/pages/legal/index?type=privacy' })}>选图后立即上传至商店。提交制作或重试前会单独确认 AI 服务商与用途。查看隐私政策 ›</Text>
        <Button className="ar-primary" disabled={busy || uploading || !available} onClick={submit}>{busy ? '正在提交…' : !id ? '提交要求 · 免费制作预览' : project?.freeRevisionUsed ? '提交修改要求 · 检查后确认报价' : '提交免费修改要求'}</Button>
        <Text className="ar-muted">提交的文字与图片将交由 AI 处理，请确认你有权使用。报告提供规划建议，具体职业决策需结合实际情况。</Text>
      </View>}
      {!id && !serviceId && <View className="ar-card"><Text className="ar-card-title">继续你的报告</Text><Text className="ar-muted">从制作记录查看已有报告，或返回数字服务选择 AI 报告开始制作。</Text><Button onClick={openHistory}>查看制作记录</Button></View>}
      {!id && <Text className="ar-note">预览满意后，付款解锁 PDF 与可编辑 {ppt ? 'PPTX' : 'Word'}。含 1 次成功生成的免费修改，之后加页、扩写或其他修改 ¥{formatAmount(project?.revisionPrice ?? service?.revisionPrice ?? 100)} / 次，以提交时的报价为准。请勿上传身份证、密码等无关敏感信息。</Text>}
      {project?.basePaid && <View className="ar-aftercare"><Text>{project.freeRevisionUsed ? '已成功使用 1 次免费修改，后续修改按提交时的报价收费。' : '付款后含 1 次免费修改，成功生成新版后才计入使用。'} 历史已购版本可在此查看。</Text></View>}
      <Text className="ar-bottom">数字商店 · 让每一步都有方向</Text>
    </View>
  </View>;
}
