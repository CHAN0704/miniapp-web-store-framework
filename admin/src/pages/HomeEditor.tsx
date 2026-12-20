import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Empty, Form, Input, Modal, Popconfirm, Select, Space, Spin, Switch, Tag, message } from 'antd';
import { AppstoreAddOutlined, DeleteOutlined, EditOutlined, EyeOutlined, PlusOutlined, ReloadOutlined, SaveOutlined } from '@ant-design/icons';
import { categoryApi, homeApi, serviceApi } from '../services/api';
import { BlockType, HomeBlock, HomeLayout } from '../types/home';
import SortableList from '../components/SortableList';
import ImageField from '../components/ImageField';
import ServiceEditor from '../components/ServiceEditor';
import OrderEditor from '../components/OrderEditor';
import { fen } from '../utils';
import './home-editor.css';

const TYPES: { value: BlockType; label: string; hint: string }[] = [
  { value: 'categories', label: '服务分类', hint: '展示已启用的分类卡片' },
  { value: 'products', label: '商品专区', hint: '选择商品、独立排序、逐个开关' },
  { value: 'banner', label: '图片卡片', hint: '自定义图片、名称和跳转目标' },
  { value: 'promo', label: '推广组件', hint: '图片、介绍和行动按钮' },
  { value: 'search', label: '搜索入口', hint: '自定义搜索提示文字' },
];
const typeName = (type: string) => TYPES.find(t => t.value === type)?.label || type;
const makeBlock = (): HomeBlock => ({ id: 'block-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7), type: 'banner', title: '', enabled: true, showTitle: true, subtitle: '', image: '', targetType: 'none', targetId: '', products: [] });

export default function HomeEditor() {
  const [layout, setLayout] = useState<HomeLayout>(), [loading, setLoading] = useState(true), [saving, setSaving] = useState(false), [dirty, setDirty] = useState(false);
  const [goods, setGoods] = useState<any[]>([]), [categories, setCategories] = useState<any[]>([]);
  const [editing, setEditing] = useState<HomeBlock>(), [form] = Form.useForm();
  const [productBlock, setProductBlock] = useState<string>(), [imageBusy, setImageBusy] = useState(false);
  const [createProduct, setCreateProduct] = useState(false), [categoryOrder, setCategoryOrder] = useState(false);
  const [conflict, setConflict] = useState(false);
  const type = Form.useWatch('type', form), targetType = Form.useWatch('targetType', form);
  const goodsMap = useMemo(() => new Map(goods.map(g => [g.id, g])), [goods]);
  const selectedBlock = layout?.blocks.find(b => b.id === productBlock);

  async function load() {
    setLoading(true);
    try {
      const [next, all, cats] = await Promise.all([homeApi.get(), serviceApi.all(), categoryApi.list()]);
      setLayout(next); setGoods(all); setCategories(cats); setDirty(false); setConflict(false);
    } catch { /* Keep the current draft; the HTTP layer explains the error. */ }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function change(blocks: HomeBlock[]) { setLayout(previous => previous ? { ...previous, blocks } : previous); setDirty(true); }
  function patch(id: string, value: Partial<HomeBlock>) { if (layout) change(layout.blocks.map(b => b.id === id ? { ...b, ...value } : b)); }
  function edit(block?: HomeBlock) {
    const draft = block ? { ...block } : makeBlock();
    setEditing(draft); form.resetFields(); form.setFieldsValue(draft);
  }
  async function saveBlock() {
    const values = await form.validateFields();
    if (!editing || !layout || imageBusy) return;
    const hasTarget = ['banner', 'promo'].includes(values.type);
    const block = { ...editing, ...values, title: values.title.trim(), targetType: hasTarget ? values.targetType : 'none', targetId: hasTarget && ['service', 'category'].includes(values.targetType) ? values.targetId : '' };
    if (layout.blocks.some(b => b.id === block.id)) patch(block.id, block);
    else change([...layout.blocks, block]);
    setEditing(undefined);
    if (block.type === 'products' && !block.products?.length) setProductBlock(block.id);
  }
  async function save() {
    if (!layout || saving) return;
    setSaving(true);
    try { setLayout(await homeApi.save(layout)); setDirty(false); setConflict(false); message.success('首页已保存，网站与小程序返回首页或刷新后同步'); }
    catch (error: any) { if (error?.response?.status === 409) setConflict(true); }
    finally { setSaving(false); }
  }
  function reload() {
    if (dirty) Modal.confirm({ title: '重新加载会放弃尚未保存的布局', okText: '重新加载', cancelText: '继续编辑', onOk: load });
    else void load();
  }
  const liveBlocks = (layout?.blocks || []).filter(b => b.enabled);

  return <>
    <div className="page-head home-editor-head">
      <div><h2 className="page-title">首页装修</h2><p className="page-sub">拖拽组件与商品，定制自己的首页 · 网站和小程序同步</p></div>
      <Space wrap>
        <Button icon={<ReloadOutlined />} onClick={reload} disabled={saving || loading}>重新加载</Button>
        <Button icon={<PlusOutlined />} onClick={() => edit()} disabled={saving || loading || !layout || layout.blocks.length >= 40}>添加组件</Button>
        <Button type="primary" icon={<SaveOutlined />} loading={saving} disabled={!dirty || loading || !!editing || !!productBlock || conflict} onClick={save}>保存并同步</Button>
      </Space>
    </div>
    {conflict && <Alert type="warning" showIcon message="首页配置已被其他窗口更新" description="当前草稿仍保留。请先记下需要的调整，再点击重新加载，以免覆盖其他修改。" style={{ marginBottom: 16 }} />}
    <div className="home-editor-status"><span className={dirty ? 'home-editor-status__dot is-dirty' : 'home-editor-status__dot'} />{dirty ? '有未保存的调整，点击「保存并同步」后生效' : '当前为已保存的布局'}<span className="home-editor-status__meta">关闭的组件不在买家首页展示</span></div>
    {loading ? <div style={{ padding: 60, textAlign: 'center' }}><Spin size="large" /></div> : !layout ? <Empty description="加载失败，请重试"><Button onClick={load}>重试</Button></Empty> : <div className="home-editor-grid">
      <div>
        <Card bordered={false} title={<Space><AppstoreAddOutlined />首页组件 <Tag>{layout.blocks.length}</Tag></Space>} extra={<Button size="small" onClick={() => setCategoryOrder(true)}>分类卡片排序</Button>}>
          <p className="home-editor-help">握住左侧手柄上下拖动。组件顺序就是首页展示顺序，支持鼠标、触屏和键盘操作。</p>
          {layout.blocks.length ? <SortableList items={layout.blocks} label={b => b.title} onChange={change} disabled={saving} renderItem={(block, index) => <div className={`sort-item home-block ${block.enabled ? '' : 'home-block--off'}`}>
            <div className="home-block__visual">{block.image ? <img src={block.image} alt="" /> : <AppstoreAddOutlined />}</div>
            <div className="sort-item__info"><div className="sort-item__title">{block.title}</div><div className="sort-item__sub">{String(index + 1).padStart(2, '0')} · {typeName(block.type)}{block.type === 'products' ? ` · ${(block.products || []).filter(p => p.enabled).length} 件已开启` : ''}</div></div>
            <div className="sort-item__actions">
              <Switch size="small" checked={block.enabled} disabled={saving} aria-label={`显示${block.title}`} onChange={enabled => patch(block.id, { enabled })} />
              {block.type === 'products' && <Button size="small" disabled={saving} onClick={() => setProductBlock(block.id)}>管理商品</Button>}
              <Button type="text" icon={<EditOutlined />} aria-label={`编辑${block.title}`} disabled={saving} onClick={() => edit(block)} />
              <Popconfirm title="移除此首页组件？" description="商品数据仍保留，可再次添加到首页。" onConfirm={() => change(layout.blocks.filter(b => b.id !== block.id))} okText="移除" cancelText="取消"><Button type="text" danger icon={<DeleteOutlined />} aria-label={`移除${block.title}`} disabled={saving} /></Popconfirm>
            </div>
          </div>} /> : <Empty description="还没有组件，添加第一个组件吧" />}
          <Button className="home-editor-add" type="dashed" icon={<PlusOutlined />} block disabled={saving || layout.blocks.length >= 40} onClick={() => edit()}>添加首页组件</Button>
        </Card>
        <Card bordered={false} className="home-editor-shortcuts"><div><h3>添加新的商品</h3><p>自定义名称、图片、价格和标签，发布后可放入首页商品专区。</p></div><Button icon={<PlusOutlined />} onClick={() => setCreateProduct(true)}>发布商品</Button></Card>
      </div>
      <Card bordered={false} title={<Space><EyeOutlined />布局预览</Space>} className="home-preview-card">
        <div className="home-preview"><div className="home-preview__brand">数字商店<span>虚拟商店</span></div><div className="home-preview__hero">用数字的力量<br />创造更多可能</div>
          {liveBlocks.map(block => {
            const items = (block.products || []).filter(p => p.enabled).map(p => goodsMap.get(p.id)).filter(g => g?.status === 'ON_SALE' && categories.some(c => c.id === g.categoryId && c.status === 'ON'));
            if (block.type === 'products' && !items.length) return null;
            if (block.type === 'categories' && !categories.some(c => c.status === 'ON')) return null;
            return <div key={block.id} className="home-preview__block" data-preview-block={block.id}>
              {block.type === 'search' ? <div className="home-preview__search">⌕ {block.title}</div> : block.type === 'categories' ? <>
                {block.showTitle && <h4>{block.title}</h4>}<div className="home-preview__categories">{categories.filter(c => c.status === 'ON').map(c => <div key={c.id}>{c.cover && <img src={c.cover} alt="" />}<span>{c.name}</span></div>)}</div>
              </> : block.type === 'products' ? <><h4>{block.title}</h4><p>{block.subtitle}</p><div className="home-preview__products">{items.slice(0, 6).map(g => <div key={g.id}>{g.cover && <img src={g.cover} alt="" />}<span>{g.title}</span><b>¥{fen(g.price)}</b></div>)}</div>{items.length > 6 && <small>还有 {items.length - 6} 件商品</small>}</> : <div className="home-preview__banner">{block.image && <img src={block.image} alt="" />}<div><h4>{block.title}</h4><p>{block.subtitle}</p>{block.buttonText && <span>{block.buttonText} →</span>}</div></div>}
            </div>;
          })}
          {!liveBlocks.length && <div className="home-preview__empty">所有组件已关闭</div>}
          <div className="home-preview__footer">数字商店示例</div>
        </div><p className="home-editor-help">预览展示当前草稿，保存后刷新买家首页查看完整效果。</p>
      </Card>
    </div>}

    <Modal open={!!editing} title={editing && layout?.blocks.some(b => b.id === editing.id) ? '编辑首页组件' : '添加首页组件'} onCancel={() => { if (!imageBusy) setEditing(undefined); }} onOk={saveBlock} okText="保存到布局" cancelText="取消" okButtonProps={{ disabled: imageBusy }} destroyOnClose>
      <Form layout="vertical" form={form} style={{ marginTop: 20 }}>
        <Form.Item name="type" label="组件类型" rules={[{ required: true }]}><Select options={TYPES.map(t => ({ value: t.value, label: `${t.label} · ${t.hint}` }))} /></Form.Item>
        <Form.Item name="title" label={type === 'search' ? '搜索提示文字' : '组件名称'} rules={[{ required: true, whitespace: true, message: '请填写名称' }]}><Input maxLength={60} placeholder="给组件起个名字" /></Form.Item>
        {type !== 'search' && <Form.Item name="subtitle" label="介绍文字"><Input.TextArea maxLength={200} rows={2} /></Form.Item>}
        {type !== 'search' && <Form.Item name="image" label="组件图片" rules={[{ pattern: /^(|https?:\/\/[^\s]+|\/(?:uploads|assets)\/[^\s]+)$/, message: '请使用有效图片链接' }]}><ImageField onBusyChange={setImageBusy} /></Form.Item>}
        {type === 'categories' && <Form.Item name="showTitle" label="显示分类标题" valuePropName="checked"><Switch /></Form.Item>}
        {['banner', 'promo'].includes(type) && <>
          <Form.Item name="buttonText" label="按钮文字"><Input maxLength={30} placeholder="例如：查看详情" /></Form.Item>
          <Form.Item name="targetType" label="点击后打开"><Select options={[{ value: 'none', label: '仅展示图片和文字' }, { value: 'service', label: '商品详情' }, { value: 'category', label: '服务分类' }, { value: 'contact', label: '联系客服' }, { value: 'search', label: '搜索商品' }]} /></Form.Item>
          {targetType === 'service' && <Form.Item name="targetId" label="选择商品" rules={[{ required: true }]}><Select showSearch optionFilterProp="label" options={goods.map(g => ({ value: g.id, label: `${g.title}${g.status === 'ON_SALE' ? '' : '（已下架）'}` }))} /></Form.Item>}
          {targetType === 'category' && <Form.Item name="targetId" label="选择分类" rules={[{ required: true }]}><Select options={categories.map(c => ({ value: c.id, label: `${c.name}${c.status === 'ON' ? '' : '（已关闭）'}` }))} /></Form.Item>}
        </>}
        <Form.Item name="enabled" label="在首页显示" valuePropName="checked"><Switch /></Form.Item>
      </Form>
    </Modal>

    <Modal title={selectedBlock ? `${selectedBlock.title} · 商品管理` : '首页商品'} open={!!selectedBlock} width={760} onCancel={() => setProductBlock(undefined)} footer={<Button type="primary" onClick={() => setProductBlock(undefined)}>完成，返回布局</Button>}>
      <Alert type="info" showIcon message="拖拽调整首页顺序，开关控制单件商品是否在此专区展示" description="这里的开关只影响当前首页专区；全部商品上下架请到商品管理。完成后点击页面顶部「保存并同步」。" style={{ margin: '18px 0' }} />
      <Select value={undefined} showSearch optionFilterProp="label" placeholder="搜索并添加商品" style={{ width: '100%', marginBottom: 16 }} options={goods.filter(g => !(selectedBlock?.products || []).some(p => p.id === g.id)).map(g => ({ value: g.id, label: `${g.title}${g.status !== 'ON_SALE' ? '（已下架）' : ''}` }))} disabled={(selectedBlock?.products?.length || 0) >= 100} onChange={id => { if (selectedBlock) patch(selectedBlock.id, { products: [...(selectedBlock.products || []), { id, enabled: true }] }); }} />
      {selectedBlock?.products?.length ? <SortableList items={selectedBlock.products} label={p => goodsMap.get(p.id)?.title || '已删除商品'} onChange={products => patch(selectedBlock.id, { products })} renderItem={(product, index) => {
        const g = goodsMap.get(product.id);
        return <div className="sort-item"><span className="sort-item__sub">{index + 1}</span>{g?.cover && <img className="sort-item__thumb" src={g.cover} alt="" />}<div className="sort-item__info"><div className="sort-item__title">{g?.title || '已删除商品'}</div><div className="sort-item__sub">{g ? `¥${fen(g.price)} · ${g.status === 'ON_SALE' ? '在售' : '已下架，不会展示'}` : '请移除此商品'}</div></div><div className="sort-item__actions"><Switch size="small" checked={product.enabled} aria-label={`首页显示${g?.title || product.id}`} onChange={enabled => patch(selectedBlock.id, { products: selectedBlock.products!.map(p => p.id === product.id ? { ...p, enabled } : p) })} /><Popconfirm title="从这个组件移除该商品？" okText="移除" cancelText="取消" onConfirm={() => patch(selectedBlock.id, { products: selectedBlock.products!.filter(p => p.id !== product.id) })}><Button type="text" danger icon={<DeleteOutlined />} aria-label={`移除商品${g?.title || product.id}`} /></Popconfirm></div></div>;
      }} /> : <Empty description="添加商品后即可拖动排序" />}
    </Modal>
    <ServiceEditor open={createProduct} item={null} onClose={() => setCreateProduct(false)} onSaved={() => { setCreateProduct(false); void serviceApi.all().then(setGoods); }} />
    <OrderEditor open={categoryOrder} kind="categories" onClose={() => setCategoryOrder(false)} onSaved={() => { void categoryApi.list().then(setCategories); }} />
  </>;
}
