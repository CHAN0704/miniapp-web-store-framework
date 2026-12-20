import { PropsWithChildren, useEffect, useState } from 'react';
import { View, ScrollView } from '@tarojs/components';
import Category from '../Sections/Category';
import Contact from '../Sections/Contact';
import Mine from '../Sections/Mine';
import TabBar, { TabKey } from '../TabBar';
import PageTransition from '../PageTransition';
import { getSectionPath, subscribeSection, HOME_REFRESH_EVENT } from '../../utils/section-shell';
import Taro from '@tarojs/taro';
import { SectionContext } from './lifecycle';
import './index.scss';

const SECTIONS: { key: TabKey; path: string }[] = [
  { key: 'home', path: '/pages/index/index' },
  { key: 'category', path: '/pages/category/index' },
  { key: 'contact', path: '/pages/contact/index' },
  { key: 'mine', path: '/pages/mine/index' },
];

export default function TabShell({ children }: PropsWithChildren) {
  const [path, setPath] = useState(getSectionPath);
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => subscribeSection(setPath), []);
  const contents = [children, <Category key="category" />, <Contact key="contact" />, <Mine key="mine" />];
  return <PageTransition className="page tab-shell">
    {SECTIONS.map((section, index) => <View
      key={section.key}
      className={`tab-shell__panel ${section.path === path ? 'tab-shell__panel--active' : ''}`}
      style={{ display: section.path === path ? 'block' : 'none' }}
    >
      <SectionContext.Provider value={{ active: section.path === path }}>
        {section.key === 'category' ? contents[index] : <ScrollView scrollY className="tab-shell__scroll" showScrollbar={false}
          refresherEnabled={section.key === 'home'} refresherTriggered={section.key === 'home' && refreshing}
          onRefresherRefresh={() => { if (!refreshing) { setRefreshing(true); Taro.eventCenter.trigger(HOME_REFRESH_EVENT, () => setRefreshing(false)); } }}
        >{contents[index]}</ScrollView>}
      </SectionContext.Provider>
    </View>)}
    <TabBar active={SECTIONS.find(section => section.path === path)?.key || 'home'} />
  </PageTransition>;
}
