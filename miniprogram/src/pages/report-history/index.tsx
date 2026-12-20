import { useRef, useState } from 'react';
import { View, Text, Button } from '@tarojs/components';
import Taro, { useDidShow, useRouter } from '@tarojs/taro';
import NavBar from '../../components/NavBar';
import { get, request } from '../../services/request';
import { useTheme } from '../../store/theme';
import { navigation } from '../../utils/navigation';
import '../ai-report/index.scss';

interface RecordItem { serviceId: string; id: string; title: string; createdAt: string; status: string; canDelete: boolean }
const LABELS: Record<string, string> = { QUEUED: '排队中', CHECKING: '需求检查中', RUNNING: '制作中', READY: '已完成', FAILED: '待重试', REJECTED: '待调整要求', WAITING_PAYMENT: '修改待付款', CANCELLED: '修改已撤销' };
export default function ReportHistory() {
  const { theme } = useTheme();
  const { serviceId = '' } = useRouter().params;
  const [items, setItems] = useState<RecordItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState('');
  const lock = useRef(false);
  const load = async () => {
    try { setError(''); setItems(await get<RecordItem[]>('/reports' + (serviceId ? `?serviceId=${encodeURIComponent(serviceId)}` : ''))); }
    catch (e: any) { setError(e.message || '制作记录加载失败'); }
    finally { setLoading(false); }
  };
  useDidShow(() => { void load(); });
  const remove = async (item: RecordItem) => {
    if (lock.current || !item.canDelete) return;
    lock.current = true;
    try {
      const choice = await Taro.showModal({ title: '删除这条制作记录？', content: '删除后从此列表移除，不能在此恢复。已付订单与售后权益保留；删除不退费，也不重置预览额度或免费修改次数。', confirmText: '删除记录', confirmColor: '#79559c' });
      if (!choice.confirm) return;
      setDeleting(item.id);
      await request(`/reports/${item.id}`, { method: 'DELETE' });
      setItems(list => list.filter(row => row.id !== item.id));
      Taro.showToast({ title: '记录已删除', icon: 'success' });
    } catch (e: any) { setError(e.message || '删除失败，请重试'); }
    finally { lock.current = false; setDeleting(''); }
  };
  const open = (item: RecordItem) => navigation.navigateTo({ url: `/pages/ai-report/index?id=${encodeURIComponent(item.id)}` });
  return <View className={`page ai-report theme-${theme}`}><NavBar title="制作记录" showBack /><View className="ar-wrap">
    <View className="ar-history-intro"><Text className="ar-section-kicker">YOUR REPORT LIBRARY</Text><Text className="ar-title">每一次规划，<Text className="ar-accent">都在这里继续。</Text></Text><Text className="ar-hero-copy">查看制作进度、预览成品与下载已购文件。</Text></View>
    {error && <View className="ar-card ar-warning"><Text>{error}</Text><Button onClick={load}>重新加载</Button></View>}
    {loading && <Text className="ar-muted">正在读取制作记录…</Text>}
    {!loading && !error && !items.length && <View className="ar-card ar-history-empty"><Text className="ar-card-title">还没有制作记录</Text><Text className="ar-muted">写下背景与职业目标，开启你的第一份规划。</Text><Button className="ar-primary" onClick={() => navigation.navigateTo({ url: `/pages/ai-report/index?serviceId=${encodeURIComponent(serviceId || 'ai-career-report')}` })}>{serviceId === 'ai-career-ppt' ? '开始制作 PPT' : '开始制作报告'}</Button></View>}
    {items.map(item => <View className="ar-card ar-history-entry" key={item.id}><View className="ar-history-open" onClick={() => open(item)}><View className="ar-history-entry-top"><Text>{LABELS[item.status] || item.status}</Text><Text>{item.createdAt?.slice(0, 10)}</Text></View><Text className="ar-history-entry-title">{item.serviceId === 'ai-career-ppt' ? 'PPT · ' : ''}{item.title}</Text></View><View className="ar-history-entry-bottom"><Text onClick={() => open(item)}>{item.serviceId === 'ai-career-ppt' ? '查看 PPT' : '查看报告'} ↗</Text><Button className="ar-delete-record" disabled={!item.canDelete || Boolean(deleting)} onClick={() => remove(item)}>{deleting === item.id ? '正在删除…' : item.canDelete ? '删除记录' : '处理中'}</Button></View></View>)}
    {!!items.length && <Text className="ar-note">制作中的任务和待处理修改暂不能删除。删除记录不重置生成额度或售后次数；已购作品也可从订单进入。</Text>}
    <Text className="ar-bottom">数字商店 · 让每一步都有方向</Text>
  </View></View>;
}
