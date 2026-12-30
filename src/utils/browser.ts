export interface InAppBrowserInfo {
  isInApp: boolean;
  appName: string | null;
}

export function detectInAppBrowser(userAgent?: string): InAppBrowserInfo {
  const ua = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  if (/Instagram/i.test(ua)) return { isInApp: true, appName: 'Instagram' };
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return { isInApp: true, appName: 'Facebook' };
  if (/WhatsApp/i.test(ua)) return { isInApp: true, appName: 'WhatsApp' };
  if (/Line\//i.test(ua)) return { isInApp: true, appName: 'Line' };
  if (/Snapchat/i.test(ua)) return { isInApp: true, appName: 'Snapchat' };
  return { isInApp: false, appName: null };
}

export function triggerHaptic(pattern: number | number[] = 10): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // unsupported or blocked
  }
}

export function isFullscreenSupported(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(document.fullscreenEnabled);
}

export function isCurrentlyFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(document.fullscreenElement);
}

export async function toggleFullscreen(): Promise<boolean> {
  if (typeof document === 'undefined' || !document.fullscreenEnabled) return false;
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return false;
    }
    await document.documentElement.requestFullscreen();
    return true;
  } catch {
    return false;
  }
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to textarea fallback
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}
