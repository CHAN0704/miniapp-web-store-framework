// Public workflow summaries only. Never expose model reasoning or provider payloads.
const STAGES = {
  QUEUED: { label: '等待制作', summary: '需求已保存，轮到你的任务后自动开始。' },
  SECURITY: { label: '检查与理解需求', summary: '检查文字与参考图片，确认报告范围和制作要求。' },
  WRITING: { label: '撰写报告内容', summary: '结合你的专业与目标组织自我分析、职业方向和行动计划。' },
  COVER: { label: '制作封面与配图', summary: '按你的要求生成封面或正文插图，并准备嵌入报告。' },
  LAYOUT: { label: '排版与生成文件', summary: '整理标题、段落和表格，制作 PDF、Word 及预览图片。' },
  READY: { label: '制作完成', summary: '预览已准备好，可以放大检查报告效果。' },
};
export function reportProgress(v: { status: string; progressStage?: string; requirements: string; startedAt: Date | null; createdAt: Date }, now = Date.now(), ppt = false) {
  if (!['QUEUED', 'CHECKING', 'RUNNING', 'READY'].includes(v.status)) return null;
  const stage = v.status === 'READY' ? 'READY' : v.status === 'RUNNING' ? (v.progressStage && v.progressStage !== 'QUEUED' ? v.progressStage : 'SECURITY') : 'QUEUED';
  const imageProgress = /^IMAGES_(\d{1,2})_(\d{1,2})$/.exec(stage);
  const info = (ppt && imageProgress && Number(imageProgress[1]) <= Number(imageProgress[2]) && Number(imageProgress[2]) <= 24
    ? { label: `逐页设计配图 ${imageProgress[1]}/${imageProgress[2]}`, summary: '正在按统一视觉规范生成各页画面，已完成页面会保留。' } : null) || (ppt && ({
    SECURITY: { label: '核对演示要求', summary: '检查文字、参考图和入稿照片。' },
    WRITING: { label: '编排演讲内容', summary: '组织章节、逐页要点和演讲备注。' },
    DESIGN: { label: '设计整套视觉', summary: '规划逐页构图、配色、文字层级与照片位置。' },
    VISUAL_QA: { label: '逐页检查成品', summary: '检查实际渲染的可读性、遮挡与图文一致性。' },
    COVER: { label: '设计职业主题封面', summary: '根据目标岗位与配色准备封面背景。' },
    LAYOUT: { label: '制作可编辑文件', summary: '排版文字与照片，生成 PPTX、PDF 和预览图。' },
    READY: { label: 'PPT 已完成', summary: '逐页检查内容与版式。' },
  })[stage]) || STAGES[stage] || STAGES.SECURITY;
  const elapsedSeconds = v.startedAt && v.status === 'RUNNING' ? Math.max(0, Math.floor((now - v.startedAt.getTime()) / 1000)) : 0;
  // An approximate range, never an invented percentage or a promised completion time.
  const custom = ppt || /封面|模板|风格|cover|template/i.test(v.requirements);
  const fullDesign = ppt && (imageProgress || ['DESIGN', 'VISUAL_QA'].includes(stage));
  const expected = fullDesign ? 1200 : /插图|配图|图文并茂/.test(v.requirements) ? 600 : custom ? 360 : 240;
  const overdue = elapsedSeconds >= expected;
  const minimum = Math.max(15, Math.round((expected * .5 - elapsedSeconds) / 15) * 15);
  const maximum = Math.max(30, Math.round((expected - elapsedSeconds) / 15) * 15);
  return { stage, ...info, elapsedSeconds, overdue, estimatedRemainingMin: stage === 'READY' || overdue ? null : minimum, estimatedRemainingMax: stage === 'READY' || overdue ? null : maximum,
    estimateNote: fullDesign ? '整套逐页生图通常需要更长时间，受页数与上游负载影响，进度按实际完成页数更新' : stage === 'QUEUED' ? '开始后通常约 2–6 分钟，排队时间另计' : overdue ? '本次比预计耗时更长，仍在处理中，请稍候' : '预计时间仅供参考，受字数、封面和服务负载影响' };
}
