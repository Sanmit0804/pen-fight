import { useState } from 'react';
import { detectInAppBrowser } from '@/utils/browser';

/**
 * Non-blocking notice advising WhatsApp / Instagram / Facebook WebView users
 * to switch to Chrome or Safari for smooth touch controls, storage, and sharing.
 */
export function InAppBanner() {
  const [info] = useState(() => detectInAppBrowser());
  const [dismissed, setDismissed] = useState(false);

  if (!info.isInApp || dismissed) return null;

  return (
    <div className="inapp-strip" role="status">
      <span>
        Opened inside <strong>{info.appName}</strong> — tap ⋯ and choose{' '}
        <strong>Open in Chrome / Safari</strong> for the smoothest match.
      </span>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        style={{
          border: 'none',
          background: 'transparent',
          fontWeight: 700,
          cursor: 'pointer',
          color: '#3e2e0b',
          fontSize: '1rem',
        }}
        aria-label="Dismiss browser notice"
      >
        ×
      </button>
    </div>
  );
}
