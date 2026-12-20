import { useState } from 'react';
import { View, Text, Input } from '@tarojs/components';
import Taro from '@tarojs/taro';
import NavBar from '../../components/NavBar';
import Cover from '../../components/Cover';
import Empty from '../../components/Empty';
import { get } from '../../services/request';
import { openService } from '../../utils/open-service';
import { formatPrice } from '../../utils/format';
import './index.scss';

const HOT_KEYWORDS = ['网站部署', 'CAD制图', '论文排版', 'PPT', '简历优化', '素材包', '安全体检'];

interface Svc {
  id: string;
  title: string;
  subtitle: string;
  cover: string;
  price: number;
  unit: string;
  sales: number;
  categoryName: string;
}

export default function Search() {
  const [keyword, setKeyword] = useState('');
  const [list, setList] = useState<Svc[] | null>(null);
  const [loading, setLoading] = useState(false);

  const doSearch = async (kw?: string) => {
    const q = (kw ?? keyword).trim();
    if (!q) {
      Taro.showToast({ title: '请输入关键词', icon: 'none' });
      return;
    }
    setKeyword(q);
    setLoading(true);
    try {
      const res = await get<{ list: Svc[] }>(
        `/services?keyword=${encodeURIComponent(q)}&pageSize=50`,
        { auth: false },
      );
      setList(res.list || []);
    } catch {
      setList([]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <PageTransition className="page search-page">
      <NavBar title="搜索" showBack />

      <View className="container">
        <View className="s-bar">
          <View className="s-bar__icon">
            <View className="s-bar__circle" />
            <View className="s-bar__handle" />
          </View>
          <Input
            className="s-bar__input"
            value={keyword}
            placeholder="搜索服务，例如：网站部署、CAD制图..."
            placeholderClass="s-bar__placeholder"
            confirmType="search"
            onInput={(e) => setKeyword(e.detail.value)}
            onConfirm={() => doSearch()}
            focus
          />
          <View className="s-bar__btn" data-click-feedback="true" onClick={() => doSearch()}>
            <Text className="s-bar__btn-text">搜索</Text>
          </View>
        </View>

        {/* 热门搜索 */}
        {list === null && (
          <View className="s-hot">
            <Text className="s-hot__title">热门搜索</Text>
            <View className="s-hot__tags">
              {HOT_KEYWORDS.map((k) => (
                <View key={k} className="s-hot__tag" data-click-feedback="true" onClick={() => doSearch(k)}>
                  <Text className="s-hot__tag-text">{k}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* 结果 */}
        {list !== null && (
          <View className="s-results">
            <Text className="s-results__count">
              {loading ? '搜索中...' : `找到 ${list.length} 个相关服务`}
            </Text>

            {list.map((s) => (
              <View
                key={s.id}
                className="s-item"
                data-click-feedback="true" onClick={() => { void openService(s.id); }}
              >
                <Cover src={s.cover} icon="cube" width="140px" height="140px" radius="14px" />
                <View className="s-item__body">
                  <Text className="s-item__title">{s.title}</Text>
                  <Text className="s-item__sub">{s.subtitle}</Text>
                  <View className="s-item__foot">
                    <Text className="s-item__price">
                      ¥{formatPrice(s.price)}
                      <Text className="s-item__unit">/{s.unit}</Text>
                    </Text>
                    <Text className="s-item__sales">已售 {s.sales}</Text>
                  </View>
                </View>
              </View>
            ))}

            {!loading && list.length === 0 && (
              <Empty text="没有找到相关服务" hint="换个关键词试试，或直接联系客服定制" />
            )}
          </View>
        )}
      </View>
    </PageTransition>
  );
}
import PageTransition from '../../components/PageTransition';
