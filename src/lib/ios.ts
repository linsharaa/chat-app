function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    nav.standalone === true ||
    window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'ionic:'
  );
}

function isAppleTouchDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const iOS = /iP(hone|ad|od)/.test(ua);
  const iPadOs = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return iOS || iPadOs;
}

function applyViewportMetrics(): void {
  const root = document.documentElement;
  const viewport = window.visualViewport;
  const height = Math.round(viewport?.height ?? window.innerHeight);
  const offsetTop = Math.round(viewport?.offsetTop ?? 0);
  const keyboard = Math.max(0, Math.round(window.innerHeight - height - offsetTop));
  root.style.setProperty('--nc-vvh', `${height}px`);
  root.style.setProperty('--nc-keyboard-inset', `${keyboard}px`);
  root.classList.toggle('nc-keyboard-open', keyboard > 80);
}

export function installIosShell(): void {
  if (typeof window === 'undefined') return;
  const root = document.documentElement;
  root.classList.toggle('nc-ios', isAppleTouchDevice());
  root.classList.toggle('nc-standalone', isStandaloneDisplay());
  applyViewportMetrics();

  const viewport = window.visualViewport;
  viewport?.addEventListener('resize', applyViewportMetrics);
  viewport?.addEventListener('scroll', applyViewportMetrics);
  window.addEventListener('resize', applyViewportMetrics);
  window.addEventListener('orientationchange', applyViewportMetrics);
  window.addEventListener('focusin', applyViewportMetrics);
  window.addEventListener('focusout', () => {
    window.setTimeout(applyViewportMetrics, 80);
  });
}
