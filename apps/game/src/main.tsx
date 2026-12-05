import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-500.css';
import '@fontsource/jetbrains-mono/latin-700.css';
import '@fontsource/space-grotesk/latin-400.css';
import '@fontsource/space-grotesk/latin-500.css';
import '@fontsource/space-grotesk/latin-700.css';
import '@xterm/xterm/css/xterm.css';
import './theme/tokens.css';
import './theme/app.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { startAnalytics } from './analytics.ts';
import { audioProbe, setTension, unlockAudio } from './audio.ts';
import { getSettings } from './settings.ts';

// Browsers only let a page make sound after the player has clicked or typed.
for (const type of ['pointerdown', 'keydown'] as const)
  window.addEventListener(type, unlockAudio, { capture: true });
if (import.meta.env.DEV) Object.assign(window, { __audio: { audioProbe, setTension } });

/**
 * Refuse to run inside another site's frame: a page could lay invisible buttons over the game
 * (clickjacking). Hosts that read `_headers` already forbid it; GitHub Pages cannot.
 */
function framedByAnotherSite(): boolean {
  if (window.top === window.self) return false;
  try {
    return window.top?.location.origin !== window.location.origin;
  } catch {
    return true;
  }
}

if (!framedByAnotherSite()) {
  // Measure of visits: only with a token, never for robots, Do Not Track, GPC or a player who said no.
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  void startAnalytics({
    token: import.meta.env.VITE_RUM_TOKEN,
    version: import.meta.env.VITE_APP_VERSION,
    optedOut: !getSettings().analytics,
    signals: {
      userAgent: nav.userAgent,
      webdriver: nav.webdriver,
      doNotTrack: nav.doNotTrack,
      globalPrivacyControl: nav.globalPrivacyControl,
    },
  });
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
