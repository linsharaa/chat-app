import { Capacitor } from '@capacitor/core';

function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    nav.standalone === true ||
    Capacitor.isNativePlatform() ||
    window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'ionic:'
  );
}

function isAppleTouchDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const iOS = /iP(hone|ad|od)/.test(ua);
  const iPadOs = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return iOS || iPadOs || Capacitor.getPlatform() === 'ios';
}

let nativeKeyboardHeight = 0;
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
  const native =
    Capacitor.isNativePlatform() ||
    window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'ionic:';
  const measured = {
    top: readEnvInset('top'),
    right: readEnvInset('right'),
    bottom: readEnvInset('bottom'),
    left: readEnvInset('left'),
  };
  // Capacitor WKWebView sometimes reports 0 even with viewport-fit=cover.
  const top = measured.top >= 20 ? measured.top : native ? 59 : measured.top;
  const bottom = measured.bottom >= 16 ? measured.bottom : native ? 34 : measured.bottom;
  root.style.setProperty('--nc-safe-top', `${top}px`);
  root.style.setProperty('--nc-safe-right', `${measured.right}px`);
  root.style.setProperty('--nc-safe-bottom', `${bottom}px`);
  root.style.setProperty('--nc-safe-left', `${measured.left}px`);
}

function applyViewportMetrics(): void {
  const root = document.documentElement;
  const viewport = window.visualViewport;
  const innerHeight = Math.round(window.innerHeight);
  const visualHeight = Math.round(viewport?.height ?? innerHeight);
  const offsetTop = Math.round(viewport?.offsetTop ?? 0);
  const visualKeyboard = Math.max(0, Math.round(innerHeight - visualHeight - offsetTop));
  if (nativeKeyboardHeight < 80 && visualKeyboard < 80) {
    restingViewportHeight = Math.max(innerHeight, visualHeight);
  }
  const keyboard = Math.max(visualKeyboard, nativeKeyboardHeight);
  // Prefer a viewport that already shrank. If WKWebView stays full height,
  // subtract the native keyboard so the composer stays above the keys.
  let layoutHeight = Math.min(innerHeight, visualHeight);
  if (nativeKeyboardHeight > 80 && innerHeight >= restingViewportHeight - 80) {
    layoutHeight = Math.max(240, restingViewportHeight - nativeKeyboardHeight);
  }
  root.style.setProperty('--nc-vvh', `${layoutHeight}px`);
  root.style.setProperty('--nc-keyboard-inset', '0px');
  // Native resize can shrink innerHeight to the visible area, so the inset
  // alone may read as 0 even while the software keyboard is on screen.
  const shrunk = restingViewportHeight > 0 && layoutHeight < restingViewportHeight - 80;
  root.classList.toggle('nc-keyboard-open', keyboard > 80 || shrunk);
  window.dispatchEvent(new Event('nc-viewport'));
}

export async function syncIosStatusBar(theme: 'light' | 'dark'): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar');
    await StatusBar.setOverlaysWebView({ overlay: true });
    await StatusBar.setStyle({ style: theme === 'dark' ? Style.Dark : Style.Light });
  } catch {
    // Status bar plugin is optional in the browser preview.
  }
}

async function installNativePlugins(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const { Keyboard, KeyboardResize } = await import('@capacitor/keyboard');
    await Keyboard.setResizeMode({ mode: KeyboardResize.Native }).catch(() => {});
    await Keyboard.setAccessoryBarVisible({ isVisible: true }).catch(() => {});
    await Keyboard.addListener('keyboardWillShow', (info) => {
      nativeKeyboardHeight = Math.round(info.keyboardHeight || 0);
      applyViewportMetrics();
    });
    await Keyboard.addListener('keyboardDidShow', (info) => {
      nativeKeyboardHeight = Math.round(info.keyboardHeight || 0);
      applyViewportMetrics();
    });
    await Keyboard.addListener('keyboardWillHide', () => {
      nativeKeyboardHeight = 0;
      applyViewportMetrics();
    });
    await Keyboard.addListener('keyboardDidHide', () => {
      nativeKeyboardHeight = 0;
      applyViewportMetrics();
    });
  } catch {
    // Keyboard plugin is optional in the browser preview.
  }
  const theme = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  await syncIosStatusBar(theme);
}

export function installIosShell(): void {
  if (typeof window === 'undefined') return;
  const root = document.documentElement;
  const apple = isAppleTouchDevice();
  root.classList.toggle('nc-ios', apple);
  root.classList.toggle('nc-standalone', isStandaloneDisplay());
  root.classList.toggle('nc-native', Capacitor.isNativePlatform());
  // CSS glass on Apple touch devices: WebGL refraction can blank WKWebView.
  root.classList.toggle('nc-css-glass', apple || Capacitor.isNativePlatform());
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

  void installNativePlugins();
}
