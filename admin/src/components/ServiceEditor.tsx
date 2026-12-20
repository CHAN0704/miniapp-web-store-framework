import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Collapse, Drawer, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Tag, message } from 'antd';
import { ArrowLeftOutlined, ArrowRightOutlined, DeleteOutlined, PlusOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { categoryApi, serviceApi, uploadApi } from '../services/api';
import ImageField from './ImageField';
import ServiceImageField from './ServiceImageField';
import ImageDisplayEditor from './ImageDisplayEditor';
import DeliveryItemsEditor from './DeliveryItemsEditor';
import { safeParse, yuan } from '../utils';
import { DEFAULT_IMAGE_DISPLAY, frameStyle, imageLayerStyle, normalizeGallery, type ImageDisplay } from '../utils/image-display';
import './service-editor.css';

interface Photo extends ImageDisplay { id: string }
interface Copy { title: string; subtitle: string; summary: string; tags: string[] }
const parseArray = (value: any): any[] => Array.isArray(value) ? value : safeParse(value || '[]', []);
const DEFAULT_FEATURES = [
  { icon: 'cube', title: '专业团队', desc: '平均 5 年以上行业经验，交付前内部评审' },
  { icon: 'cube', title: '进度可追踪', desc: '每个节点主动同步，随时可查订单状态' },
  { icon: 'cube', title: '按需定制', desc: '不用套模板，按你的实际场景产出' },
  { icon: 'cube', title: '售后无忧', desc: '交付后 7 天内免费答疑' },
];

export default function ServiceEditor({ open, item, onClose, onSaved }: {
  open: boolean; item: any; onClose: () => void; onSaved: () => void;
}) {
  const [form] = Form.useForm();
  const isPpt = item?.id === 'ai-career-ppt';
  const [categories, setCategories] = useState<any[]>([]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [uploading, setUploading] = useState(false);
  const [deliveryUploading, setDeliveryUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [available, setAvailable] = useState<boolean>();
  const [suggestion, setSuggestion] = useState<Copy>();
  const [tone, setTone] = useState('professional');
  const [dirty, setDirty] = useState(false);
  const [imageUrl, setImageUrl] = useState('');
  const [adjusting, setAdjusting] = useState<Photo | null>(null);
  const session = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const title = Form.useWatch('title', form);
  const price = Form.useWatch('price', form);
  const deliveryType = Form.useWatch('deliveryType', form);
  const tags = Form.useWatch('tags', form) || [];
  const displaySalesWatch = Form.useWatch('displaySales', form);

  useEffect(() => {
    if (!open) return;
    session.current++;
    setDirty(false); setSuggestion(undefined); setImageUrl(''); setGenerating(false); setUploading(false); setDeliveryUploading(false);
    form.resetFields();
    form.setFieldsValue(item ? {
      ...item, price: item.price / 100, originalPrice: item.originalPrice / 100, revisionPrice: (item.revisionPrice ?? 100) / 100,
      tags: parseArray(item.tags), features: parseArray(item.features).length ? parseArray(item.features) : DEFAULT_FEATURES.map(f => ({ ...f })),
      displaySales: Math.max(0, item.sales ?? ((item.salesReal ?? 0) + (item.salesOffset ?? 0))),
      caseStudies: parseArray(item.caseStudies), faqs: parseArray(item.faqs),
      deliveryTemplate: JSON.stringify(parseArray(item.deliveryTemplate), null, 2),
      deliveryItems: parseArray(item.deliveryItems), // BOT-49: listAdmin may return a JSON string
    } : { price: 0, originalPrice: 0, revisionPrice: 1, unit: '次', stock: -1, sort: 99, displaySales: 0, duration: '1-3 个工作日', deliveryType: 'MANUAL', tags: [], features: DEFAULT_FEATURES.map(f => ({ ...f })), deliveryTemplate: '[]', deliveryItems: [] });
    const galleryRaw = parseArray(item?.gallery);
    const loaded = normalizeGallery(galleryRaw.length ? galleryRaw : item?.gallery, item?.cover);
    setPhotos(loaded.map((photo, i) => ({ id: `existing-${i}`, ...photo })));
    categoryApi.list().then(setCategories).catch(() => null);
    serviceApi.copywritingStatus().then(r => setAvailable(r.available)).catch(() => setAvailable(false));
    return () => { session.current++; };
  }, [open, item, form]);

  function close() {
    if (saving || uploading || deliveryUploading || generating) return;
    if (dirty) Modal.confirm({ title: '尚有未保存的修改', content: '可以先存草稿保留这次编辑。确定放弃修改并关闭？', okText: '放弃修改', cancelText: '继续编辑', onOk: onClose });
    else onClose();
  }

  async function upload(files: File[]) {
    const accepted = files.slice(0, Math.max(0, 9 - photos.length));
    if (files.length > accepted.length) message.info('最多添加 9 张商品图片');
    if (!accepted.length) return;
    if (accepted.some(f => !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(f.type) || f.size > 10 * 1024 * 1024)) {
      message.error('请选择 JPG、PNG、WebP 或 GIF 图片，每张不超过 10MB'); return;
    }
    const currentSession = session.current;
    setUploading(true);
    const results = await Promise.allSettled(accepted.map(file => uploadApi.upload(file)));
    if (session.current !== currentSession) return;
    const added: Photo[] = [];
    results.forEach((r, i) => { if (r.status === 'fulfilled') added.push({ id: `${Date.now()}-${i}`, url: r.value.url, ...DEFAULT_IMAGE_DISPLAY }); });
    setPhotos(previous => [...previous, ...added]);
    if (added.length) setDirty(true);
    setUploading(false);
    if (added.length < accepted.length) message.warning('部分图片上传失败，已保留成功的图片，可重新添加失败图片');
  }

  function move(index: number, to: number) {
    setPhotos(previous => { const next = [...previous]; const [photo] = next.splice(index, 1); next.splice(to, 0, photo); return next; }); setDirty(true);
  }

  async function optimize() {
    const values = form.getFieldsValue(true);
    if (!values.title?.trim() || !values.summary?.trim()) { message.info('请先填写商品标题和描述，再让 AI 润色'); return; }
    if (!Number.isFinite(values.price) || values.price < 0) { message.info('请先填写有效价格'); return; }
    const currentSession = session.current;
    setGenerating(true);
    try {
      const result = await serviceApi.optimizeCopy({
        title: values.title, subtitle: values.subtitle || '', summary: values.summary,
        categoryName: categories.find(c => c.id === values.categoryId)?.name || '',
        price: yuan(values.price), unit: values.unit || '次', duration: values.duration || '', tags: values.tags || [], tone,
      });
      if (currentSession === session.current) setSuggestion(result);
    } catch { /* http interceptor displays the error; original text stays intact */ }
    finally { if (currentSession === session.current) setGenerating(false); }
  }

  async function save(status: 'ON_SALE' | 'OFF_SHELF') {
    let v: any;
    try { v = await form.validateFields(); } catch { message.info('请完善标记的商品信息'); return; }
    if (uploading || deliveryUploading || generating || saving) return;
    if (status === 'ON_SALE' && !photos.length) { message.info('请至少添加一张商品图片再发布'); return; }
    let deliveryTemplate: any;
    try { deliveryTemplate = JSON.parse(v.deliveryTemplate || '[]'); if (!Array.isArray(deliveryTemplate)) throw new Error(); }
    catch { message.error('自动交付内容格式有误，请检查高级设置'); return; }
    setSaving(true);
    try {
      const payload = {
        categoryId: v.categoryId, title: v.title.trim(), subtitle: v.subtitle?.trim() || '',
        cover: photos[0]?.url || '', banner: v.banner || '', gallery: photos.map(({ url, displayMode, focalX, focalY, zoom }) => ({ url, displayMode, focalX, focalY, zoom })),
        ...(isPpt ? { pptProductId: v.pptProductId?.trim() || undefined, pptRevisionId: v.pptRevisionId?.trim() || undefined } : {}),
        price: yuan(v.price), originalPrice: yuan(v.originalPrice || 0), unit: v.unit || '次',
        tags: [...new Set<string>((v.tags || []).map((t: string) => t.trim()).filter(Boolean))],
        summary: v.summary || '', features: (v.features || []).map((f: any) => ({ icon: f.icon || 'cube', title: f.title || '', desc: f.desc || '', image: f.image || '' })),
        caseStudies: v.caseStudies || [], faqs: v.faqs || [],
        deliveryType: v.deliveryType, revisionPrice: yuan(v.revisionPrice ?? 1), deliveryTemplate, deliveryItems: Array.isArray(v.deliveryItems) ? v.deliveryItems : [], deliveryNote: v.deliveryNote || '',
        duration: v.duration || '', stock: v.stock ?? -1, sort: v.sort ?? 99,
        ...(!item || Number(v.displaySales) !== Math.max(0, item.sales ?? ((item.salesReal ?? 0) + (item.salesOffset ?? 0)))
          ? { displaySales: Math.max(0, Math.floor(Number(v.displaySales ?? 0) || 0)) } : {}),
        status,
      };
      if (item) await serviceApi.update(item.id, payload); else await serviceApi.create(payload);
      message.success(status === 'ON_SALE' ? '商品已上架，网站与小程序将展示最新内容' : '草稿已保存，买家暂不可见');
      setDirty(false); onSaved();
    } catch { /* http interceptor displays errors */ } finally { setSaving(false); }
  }

  const drawerWidth = typeof window !== 'undefined' && window.innerWidth <= 768 ? '100%' : 1040;
  return <Drawer open={open} title={item ? '编辑商品' : '发布商品'} width={drawerWidth} placement="right" destroyOnClose className="product-editor" rootClassName="product-editor-root" styles={{ wrapper: { maxWidth: '100vw' } }} onClose={close}
    maskClosable={false} keyboard={!saving && !generating && !uploading && !deliveryUploading} closable={!saving && !generating && !uploading && !deliveryUploading}
    extra={<Space wrap><Button disabled={uploading || deliveryUploading || generating || saving} onClick={() => save('OFF_SHELF')}>存草稿</Button>
      <Button type="primary" loading={saving} disabled={uploading || deliveryUploading || generating} onClick={() => save('ON_SALE')}>{item ? '保存并上架' : '发布商品'}</Button></Space>}>
    <div className="publish-layout">
      <Form form={form} layout="vertical" className="publish-form" onValuesChange={changed => {
        setDirty(true);
        if (isPpt && 'price' in changed) form.setFieldValue('pptProductId', yuan(changed.price || 0) === item.price ? item.pptProductId : '');
        if (isPpt && 'revisionPrice' in changed) form.setFieldValue('pptRevisionId', yuan(changed.revisionPrice || 0) === item.revisionPrice ? item.pptRevisionId : '');
      }}>
        <section className="publish-card">
          <div className="publish-section-head"><h3>商品图片</h3><span>{photos.length}/9 · 第一张为封面</span></div>
          <p className="publish-muted">添加实物、作品或服务示意图。推荐 4:3 或 3:2 横图、边长 ≥1200px；竖图可点「调整显示」选焦点，或用「完整显示」保留整张图片。第一张为封面。调整后请点击「保存并上架」或「存草稿」。原图不会被裁切。</p>
          <div className="publish-photos">
            {photos.map((photo, i) => <div className="publish-photo" key={photo.id}>
              <div className="publish-photo-meta">
                {i === 0 && <span className="publish-cover-badge">封面</span>}
                <span className="publish-photo-mode">{photo.displayMode === 'contain' ? '完整' : '裁剪'}</span>
                <Button className="publish-photo-delete" size="small" danger icon={<DeleteOutlined />} aria-label={`删除图片${i + 1}`} disabled={uploading} onClick={() => { setPhotos(p => p.filter(x => x.id !== photo.id)); setDirty(true); }} />
              </div>
              <div className={`publish-photo-frame${photo.displayMode === 'contain' ? ' publish-photo-frame--contain' : ''}`} style={frameStyle(photo, photo.url)}><div style={imageLayerStyle(photo, photo.url)} /></div>
              <div className="publish-photo-actions">
                <Button size="small" disabled={uploading} onClick={() => setAdjusting(photo)}>调整显示</Button>
                <Button size="small" disabled={i === 0 || uploading} icon={<ArrowLeftOutlined />} aria-label={`图片${i + 1}前移`} onClick={() => move(i, i - 1)} />
                <Button size="small" disabled={i === 0 || uploading} onClick={() => move(i, 0)}>设为封面</Button>
                <Button size="small" disabled={i === photos.length - 1 || uploading} icon={<ArrowRightOutlined />} aria-label={`图片${i + 1}后移`} onClick={() => move(i, i + 1)} />
              </div>
            </div>)}
            {photos.length < 9 && <Button className="publish-upload" loading={uploading} onClick={() => fileInput.current?.click()} disabled={uploading}>
              <PlusOutlined /><span>{uploading ? '正在上传…' : '添加图片'}</span><small>多选 · ≤10MB · 荐 4:3/3:2</small>
            </Button>}
          </div>
          <input ref={fileInput} type="file" style={{ display: 'none' }} multiple accept="image/png,image/jpeg,image/webp,image/gif" onChange={e => { const files = Array.from(e.target.files || []); e.target.value = ''; void upload(files); }} />
          <Collapse ghost size="small" items={[{ key: 'url', label: '使用已有图片链接', children: <Space.Compact style={{ width: '100%' }}>
            <Input value={imageUrl} onChange={e => setImageUrl(e.target.value)} placeholder="https://… 或 /uploads/…" />
            <Button disabled={uploading || photos.length >= 9} onClick={() => {
              const url = imageUrl.trim(); if (!/^(https?:\/\/[^\s]+|\/(?:uploads|assets)\/[^\s]+)$/.test(url)) { message.info('请输入有效的图片链接'); return; }
              if (photos.some(p => p.url === url)) { message.info('这张图片已经添加'); return; }
              setPhotos(p => [...p, { id: `${Date.now()}`, url, ...DEFAULT_IMAGE_DISPLAY }]); setImageUrl(''); setDirty(true);
            }}>添加</Button></Space.Compact> }]} />
        </section>

        <section className="publish-card">
          <h3>介绍一下你的商品</h3>
          <Form.Item name="title" label="商品标题" rules={[{ required: true, whitespace: true, message: '请输入商品标题' }, { max: 60 }]}>
            <Input maxLength={60} showCount placeholder="例如：CAD 制图服务，支持工程图与图纸修改" />
          </Form.Item>
          <Form.Item name="summary" label="商品描述" rules={[{ max: 5000 }]}>
            <Input.TextArea rows={7} maxLength={5000} showCount placeholder="写清服务内容、适用场景、交付文件和注意事项。AI 可以帮你把已有内容整理得更清晰。" />
          </Form.Item>
          <div className="publish-ai">
            <div className="publish-section-head"><h3><ThunderboltOutlined /> AI 优化文案</h3><Tag color="purple">DeepSeek</Tag></div>
            <p className="publish-muted">保留已有事实，优化表达。生成后可预览、编辑，再决定是否采用。</p>
            <Space wrap><Select aria-label="文案风格" value={tone} onChange={setTone} options={[{ value: 'professional', label: '专业清晰' }, { value: 'concise', label: '简洁直接' }, { value: 'friendly', label: '亲和自然' }]} style={{ width: 145 }} />
              <Button icon={<ThunderboltOutlined />} loading={generating} disabled={available !== true || saving} onClick={optimize}>优化文案</Button></Space>
            {available === false && <Alert type="info" showIcon message="DeepSeek 尚未配置，手动编辑与发布可正常使用。" style={{ marginTop: 12 }} />}
            {suggestion && <div className="publish-ai-result">
              <strong>{suggestion.title}</strong><p>{suggestion.subtitle}</p><div className="publish-copy">{suggestion.summary}</div>
              <Space wrap>{suggestion.tags.map(t => <Tag key={t}>{t}</Tag>)}</Space>
              <div className="publish-ai-footer"><span>请核对内容后采用</span><Space><Button onClick={() => setSuggestion(undefined)}>舍弃</Button>
                <Button type="primary" onClick={() => { form.setFieldsValue(suggestion); setDirty(true); setSuggestion(undefined); message.success('已采用，可继续编辑；价格和图片保持原设置'); }}>采用文案</Button></Space></div>
            </div>}
          </div>
          <Form.Item name="subtitle" label="一句话卖点" rules={[{ max: 120 }]}><Input maxLength={120} placeholder="在商品列表展示的简短介绍" /></Form.Item>
          <Form.Item name="tags" label="自定义标签" extra="输入后按回车添加，最多 10 个，每个不超过 20 字" rules={[{ validator: (_, value = []) => value.length <= 10 && value.every((t: string) => t.trim().length > 0 && t.length <= 20) ? Promise.resolve() : Promise.reject(new Error('最多 10 个标签，每个 1–20 字')) }]}>
            <Select mode="tags" tokenSeparators={[',', '，']} placeholder="例如：按需定制、支持多格式" options={['按需定制', '支持多格式', '源文件交付'].map(t => ({ label: t, value: t }))} />
          </Form.Item>
        </section>

        <section className="publish-card">
          <h3>分类与价格</h3>
          <Form.Item name="categoryId" label="商品分类" rules={[{ required: true, message: '请选择分类' }]}><Select placeholder="选择所属分类" options={categories.map(c => ({ value: c.id, label: c.name }))} /></Form.Item>
          <div className="publish-grid">
            <Form.Item name="price" label="售价（元）" rules={[{ required: true, message: '请输入售价' }]}><InputNumber min={isPpt ? 1 : 0} max={9999999} precision={2} prefix="¥" /></Form.Item>
            <Form.Item name="unit" label="计价单位" rules={[{ max: 12 }]}><Input maxLength={12} placeholder="次 / 份 / 套" /></Form.Item>
            <Form.Item name="originalPrice" label="划线价（元，可不填）"><InputNumber min={0} max={9999999} precision={2} prefix="¥" /></Form.Item>
            <Form.Item name="stock" label="库存（-1 为不限量）"><InputNumber min={-1} precision={0} /></Form.Item>
          </div>
          <Form.Item name="duration" label="预计交付时间" rules={[{ max: 80 }]}><Input maxLength={80} placeholder="例如：确认需求后 1–3 个工作日" /></Form.Item>
          <Form.Item name="deliveryType" label="交付方式"><Select disabled={isPpt} options={[{ value: 'MANUAL', label: '人工交付 · 数字服务' }, { value: 'AUTO', label: '自动交付 · 虚拟资料' }, { value: 'AI_REPORT', label: isPpt ? '职业规划 PPT · 先预览后付款' : 'AI 职业报告 · 先预览后付款' }]} /></Form.Item>
          {deliveryType === 'AI_REPORT' && <>
            <Form.Item name="revisionPrice" label="一次免费修改后的单次修改价格（元）" rules={[{ required: true }]} extra="首次下载按上方售价收费。已提交的作品和修改保留原报价；调整仅影响之后的新请求。"><InputNumber min={isPpt ? 1 : 0.01} max={999999} precision={2} prefix="¥" /></Form.Item>
            {isPpt && <div className="publish-grid">
              <Form.Item name="pptProductId" label="微信首次下载道具 ID" rules={[{pattern: /^[A-Za-z0-9_-]{1,20}$/, message: '请输入已发布的道具 ID'}]}><Input placeholder="与售价一致的微信道具" maxLength={20} /></Form.Item>
              <Form.Item name="pptRevisionId" label="微信额外修改道具 ID" rules={[{pattern: /^[A-Za-z0-9_-]{1,20}$/, message: '请输入已发布的道具 ID'}]}><Input placeholder="与修改费一致的微信道具" maxLength={20} /></Form.Item>
            </div>}
            <Alert type="info" showIcon message={isPpt ? '带水印逐页预览，付款交付可编辑 PPTX 和 PDF。改价前先在微信发布同价道具，填写新 ID。新价格留空 ID 时，仅网站可购买，直到绑定该价位。已提交的作品保留原报价。' : '先制作图片预览，付款后开放 PDF / Word；含一次成功的免费修改。额外修改先检查要求，通过后付款再制作。安全规则可在“AI 报告与安全”中管理。'} />
          </>}
          <Form.Item name="deliveryNote" label="交付说明"><Input.TextArea rows={2} placeholder="向买家说明交付方式及使用注意事项" /></Form.Item>
        </section>

        <Collapse className="publish-advanced" items={[{ key: 'advanced', label: '详情内容 · 服务优势、作品展示、常见问题、自动交付', forceRender: true, children: <>
          <Form.Item name="banner" label="独立详情大图链接（可选）"><Input placeholder="留空时使用封面图" /></Form.Item>
          <Form.Item name="sort" label="排序（数值越小越靠前）"><InputNumber precision={0} /></Form.Item>

        <Form.Item
          name="displaySales"
          label="显示销量"
          extra={`客户端将显示「已售 ${Number(displaySalesWatch || 0)}」。直接填写期望展示的总数，不再与原销量相加；真实订单记录不变，之后的新成交会继续累加。`}
          rules={[{ type: 'number', min: 0, message: '不能为负数' }]}
        >
          <InputNumber min={0} precision={0} style={{ width: '100%' }} placeholder="例如 128" />
        </Form.Item>

          <Form.List name="features">{(fields, { add, remove }) => <>
            <h4>服务优势卡片</h4><p className="publish-muted">下面就是客户端“为什么选择我们”的文案，可修改标题、说明和图片，保存后同步。没有自定义内容时，这里会填入页面当前使用的默认文案。</p>{fields.map(field => <div className="publish-feature" key={field.key}>
              <Form.Item name={[field.name, 'title']} label="标题" rules={[{ required: true }]}><Input maxLength={40} /></Form.Item>
              <Form.Item name={[field.name, 'desc']} label="说明"><Input.TextArea maxLength={500} rows={3} showCount /></Form.Item>
              <Form.Item name={[field.name, 'icon']} label="图标"><Input placeholder="cube / ruler / shield" /></Form.Item>
              <Form.Item name={[field.name, 'image']} label="优势图片（可选）"><ImageField /></Form.Item>
              <Popconfirm title="删除这张优势卡片？" okText="删除" cancelText="取消" onConfirm={() => remove(field.name)}><Button danger icon={<DeleteOutlined />} aria-label="删除优势卡片" /></Popconfirm>
            </div>)}<Button onClick={() => add({ icon: 'cube', title: '', desc: '' })} icon={<PlusOutlined />}>添加优势</Button>
          </>}</Form.List>
          <Form.List name="caseStudies">{(fields, { add, remove }) => <section className="publish-detail-list">
            <h4>作品展示</h4><p className="publish-muted">每个商品可设置自己的作品图片和说明。</p>
            {fields.map(field => <div className="publish-feature" key={field.key}>
              <Form.Item name={[field.name, 'title']} label="作品标题"><Input maxLength={80} placeholder="例如：品牌官网首页设计" /></Form.Item>
              <Form.Item name={[field.name, 'desc']} label="作品说明"><Input.TextArea maxLength={500} rows={2} /></Form.Item>
              <ServiceImageField index={field.name} onDirty={() => setDirty(true)} />
              <Popconfirm title="删除这个作品？" okText="删除" cancelText="取消" onConfirm={() => remove(field.name)}><Button danger icon={<DeleteOutlined />}>删除作品</Button></Popconfirm>
            </div>)}
            <Button onClick={() => add({ title: '', desc: '', image: '' })} icon={<PlusOutlined />}>添加作品</Button>
          </section>}</Form.List>
          <Form.List name="faqs">{(fields, { add, remove }) => <section className="publish-detail-list">
            <h4>常见问题</h4><p className="publish-muted">设置后会显示在该商品详情页的常见问题栏目。</p>
            {fields.map(field => <div className="publish-feature" key={field.key}>
              <Form.Item name={[field.name, 'q']} label="问题"><Input maxLength={200} /></Form.Item>
              <Form.Item name={[field.name, 'a']} label="回答"><Input.TextArea maxLength={1000} rows={3} /></Form.Item>
              <Popconfirm title="删除这条问答？" okText="删除" cancelText="取消" onConfirm={() => remove(field.name)}><Button danger icon={<DeleteOutlined />}>删除问题</Button></Popconfirm>
            </div>)}
            <Button onClick={() => add({ q: '', a: '' })} icon={<PlusOutlined />}>添加问题</Button>
          </section>}</Form.List>
        <section className="publish-card">
          <div className="publish-card__head"><h3>发货内容</h3><span>付款后在订单页展示给买家；支持链接、文件、视频、图片、文本</span></div>
          <Form.Item name="deliveryItems" valuePropName="value" trigger="onChange"><DeliveryItemsEditor onBusyChange={setDeliveryUploading} /></Form.Item>
        </section>
          <Form.Item name="deliveryTemplate" label="自动交付内容（JSON）" extra="这里的内容仅用于付款后的自动发货，不会展示在商品详情。" style={{ marginTop: 24 }}><Input.TextArea rows={5} className="code-block" /></Form.Item>
        </> }]} />
        <p className="publish-muted publish-draft-hint">存草稿后商品保持下架，买家不可见；点击“发布商品”或“保存并上架”后对外展示。</p>
      </Form>
      <aside className="publish-preview">
        <div className="publish-preview-label">商品卡片预览</div>
        <div className="publish-preview-card">{photos[0] ? <div className="publish-preview-cover" style={frameStyle(photos[0], photos[0].url)}><div style={imageLayerStyle(photos[0], photos[0].url)} /></div> : <div className="publish-preview-empty"><PlusOutlined /><span>添加商品封面</span></div>}
          <div className="publish-preview-body"><strong>{title || '给你的商品起个名字'}</strong><Space wrap>{tags.slice(0, 3).map((t: string) => <Tag key={t}>{t}</Tag>)}</Space>
            <div className="publish-preview-price">¥{Number(price || 0).toFixed(2)}<small> / {Form.useWatch('unit', form) || '次'}</small></div>
          </div>
        </div>
        <p className="publish-muted">封面、标签和价格将同步用于网站与小程序，实际布局随页面适配。</p>
      </aside>
    </div>
  <ImageDisplayEditor open={!!adjusting} photo={adjusting} onCancel={() => setAdjusting(null)}
      onOk={(next) => { const cur = adjusting; setPhotos(list => list.map(p => cur && p.id === cur.id ? { ...p, ...next } : p)); setAdjusting(null); setDirty(true); }} />
  </Drawer>;
}
