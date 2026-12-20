import { reducedMotion } from './navigation';

export function installMotion() {
  if (reducedMotion()) return () => {};
  const effects = new WeakMap<HTMLElement, Animation[]>();
  const feedback = (event: MouseEvent) => {
    if (reducedMotion()) return;
    const element = event.target instanceof Element
      ? event.target.closest<HTMLElement>('[data-click-feedback], button, [role="button"]') : null;
    if (!element || element.closest('.ct-preview')) return;
    effects.get(element)?.forEach((animation) => animation.cancel());
    const easing = 'cubic-bezier(0.22, 1, 0.36, 1)';
    const animations = [
      element.animate([
        { opacity: 1, filter: 'brightness(1)' },
        { opacity: .9, filter: 'brightness(1.16)', offset: .28 },
        { opacity: 1, filter: 'brightness(1)' },
      ], { duration: 500, easing }),
      element.animate([
        { boxShadow: '0 0 0 0 rgba(216,190,255,0)' },
        { boxShadow: '0 0 22px 2px rgba(216,190,255,.19)', offset: .28 },
        { boxShadow: '0 0 0 0 rgba(216,190,255,0)' },
      ], { duration: 500, easing, composite: 'add' }),
    ];
    effects.set(element, animations);
  };
  document.addEventListener('click', feedback, true);
  return () => document.removeEventListener('click', feedback, true);
}
