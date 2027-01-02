function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    nav.standalone === true
  );
}

function isAppleTouchDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const iOS = /iP(hone|ad|od)/.test(ua);
  const iPadOs = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return iOS || iPadOs;
}

let restingViewportHeight = 0;

function readEnvInset(edge: 'top' | 'right' | 'bottom' | 'left'): number {
  if (typeof document === 'undefined') return 0;
  const probe = document.createElement('div');
  probe.style.cssText = `position:fixed;visibility:hidden;pointer-events:none;padding-${edge}:env(safe-area-inset-${edge}, 0px);`;
  document.documentElement.appendChild(probe);
  const value = parseFloat(getComputedStyle(probe).getPropertyValue(`padding-${edge}`)) || 0;
  probe.remove();
  return value;
}

function applySafeAreaInsets(): void {
  const root = document.documentElement;
  root.style.setProperty('--nc-safe-top', `${readEnvInset('top')}px`);
  root.style.setProperty('--nc-safe-right', `${readEnvInset('right')}px`);
  root.style.setProperty('--nc-safe-bottom', `${readEnvInset('bottom')}px`);
  root.style.setProperty('--nc-safe-left', `${readEnvInset('left')}px`);
}

function applyViewportMetrics(): void {
  const root = document.documentElement;
  const viewport = window.visualViewport;
  const innerHeight = Math.round(window.innerHeight);
  const visualHeight = Math.round(viewport?.height ?? innerHeight);
  const offsetTop = Math.round(viewport?.offsetTop ?? 0);
  const visualKeyboard = Math.max(0, Math.round(innerHeight - visualHeight - offsetTop));
  if (visualKeyboard < 80) {
    restingViewportHeight = Math.max(innerHeight, visualHeight);
  }
  const layoutHeight = Math.min(innerHeight, visualHeight);
  root.style.setProperty('--nc-vvh', `${layoutHeight}px`);
  root.style.setProperty('--nc-keyboard-inset', '0px');
  const shrunk = restingViewportHeight > 0 && layoutHeight < restingViewportHeight - 80;
  root.classList.toggle('nc-keyboard-open', visualKeyboard > 80 || shrunk);
  window.dispatchEvent(new Event('nc-viewport'));
}

export async function syncIosStatusBar(theme: 'light' | 'dark'): Promise<void> {
  if (typeof document === 'undefined') return;
  const color = theme === 'dark' ? '#14161a' : '#ffffff';
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', color);
  }
}

export function installIosShell(): void {
  if (typeof window === 'undefined') return;
  const root = document.documentElement;
  root.classList.toggle('nc-ios', isAppleTouchDevice());
  root.classList.toggle('nc-standalone', isStandaloneDisplay());
  applySafeAreaInsets();
  applyViewportMetrics();

  const viewport = window.visualViewport;
  viewport?.addEventListener('resize', applyViewportMetrics);
  viewport?.addEventListener('scroll', applyViewportMetrics);
  window.addEventListener('resize', applyViewportMetrics);
  window.addEventListener('orientationchange', () => {
    applySafeAreaInsets();
    applyViewportMetrics();
  });
  window.addEventListener('focusin', applyViewportMetrics);
  window.addEventListener('focusout', () => {
    window.setTimeout(applyViewportMetrics, 80);
  });
}
