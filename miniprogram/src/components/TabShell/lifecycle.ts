import { createContext, useContext, useEffect, useRef } from 'react';
import { useDidHide, useDidShow } from '@tarojs/taro';

export const SectionContext = createContext<{ active: boolean } | null>(null);

// Page hooks also fire in retained, hidden sections. Only the visible section
// should refresh data, intercept Back or update native page state.
export function useSectionLifecycle(onShow?: () => void, onHide?: () => void) {
  const section = useContext(SectionContext);
  const active = section?.active ?? true;
  const callbacks = useRef({ onShow, onHide, active });
  callbacks.current = { onShow, onHide, active };
  const shown = useRef(false);
  const nativeVisible = useRef(true);
  const show = () => {
    if (!nativeVisible.current || !callbacks.current.active || shown.current) return;
    shown.current = true;
    callbacks.current.onShow?.();
  };
  const hide = () => {
    if (!shown.current) return;
    shown.current = false;
    callbacks.current.onHide?.();
  };
  useDidShow(() => { nativeVisible.current = true; show(); });
  useDidHide(() => { nativeVisible.current = false; hide(); });
  useEffect(() => { if (active) show(); else hide(); }, [active]);
}
