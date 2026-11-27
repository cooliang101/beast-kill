// Linux.do 微应用入口：PixiJS CSP polyfill 必须在渲染器初始化前加载。
import 'pixi.js/unsafe-eval';
import '../../src/styles.css';
import { getSDK, type MiniAppSDK } from '@discourse-mini-app/sdk';
import { Game } from '../../src/game/game';
import { defaultSave, deserializeMeta, setPersistHook } from '../../src/meta/save';
import { sfx } from '../../src/audio/sfx';
import { showHint } from '../../src/ui/modals';
import { createMappHost } from './host';
import { loadMappFonts, type FontManifestEntry } from './fonts';
import messages from '../strings.json';
import fontEntries from '../../src/assets/fonts-manifest.json';

function showFatalError(err: unknown, prefix = '游戏初始化失败'): void {
  console.error(prefix, err);
  if (document.body.querySelector('[data-fatal]')) return;
  const panel = document.createElement('div');
  panel.dataset.fatal = '1';
  panel.className =
    'fixed left-1/2 top-4 -translate-x-1/2 z-[9999] max-w-[90vw] px-4 py-3 border-2 border-rose-500 bg-rose-950/95 text-rose-100 text-sm whitespace-pre-wrap';
  panel.textContent = `${prefix}：${err instanceof Error ? err.message : String(err)}`;
  document.body.appendChild(panel);
}

window.addEventListener('error', (e) => {
  showFatalError(e.error ?? e.message, '运行期错误');
});

const gameRoot = document.getElementById('game-root');
if (!gameRoot) {
  throw new Error('缺少 #game-root 容器');
}

const hasMiniAppBridge =
  typeof (globalThis as { miniApp?: unknown }).miniApp !== 'undefined';
const sdk: MiniAppSDK | null = hasMiniAppBridge ? getSDK() : null;

// 若运行在微应用宿主内，需等待确认 audio.webAudio 权限后再启用 Web Audio
if (sdk) {
  sfx.setEnabled(false);
}

const mappBar = document.getElementById('mappBar');
const avatarImg = document.getElementById('mappAvatarImg') as HTMLImageElement | null;
const avatarFallback = document.getElementById('mappAvatarFallback');
const playerNameEl = document.getElementById('mappPlayerName');
const trustBadgeEl = document.getElementById('mappTrustBadge');
const connStatusEl = document.getElementById('mappConnStatus');
const btnStartFs = document.getElementById('btnMappFullscreenStart');
const btnHudFs = document.getElementById('btnHudFullscreen');
const btnPauseFs = document.getElementById('btnPauseFullscreen');

if (mappBar) {
  mappBar.classList.remove('hidden');
}

function updateReducedMotion(reduced: boolean): void {
  document.documentElement.dataset.reducedMotion = reduced ? 'true' : 'false';
  game.setReducedMotion(reduced);
}

const motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
let hostReducedMotion = false;

const host = createMappHost(sdk, messages, {
  onIdentity(user) {
    if (playerNameEl) {
      playerNameEl.textContent = user ? user.name || user.username : host.t('guestName');
    }
    if (trustBadgeEl) {
      if (user && user.trustLevel !== null && user.trustLevel !== undefined) {
        trustBadgeEl.textContent = host.t('trustLevel', { level: user.trustLevel });
        trustBadgeEl.classList.remove('hidden');
      } else {
        trustBadgeEl.classList.add('hidden');
      }
    }
    if (avatarImg && avatarFallback) {
      if (user?.avatarUrl) {
        avatarImg.src = user.avatarUrl;
        avatarImg.alt = user.name || user.username;
        avatarImg.classList.remove('hidden');
        avatarFallback.classList.add('hidden');
      } else {
        avatarImg.removeAttribute('src');
        avatarImg.classList.add('hidden');
        avatarFallback.textContent = user?.initials || '?';
        avatarFallback.classList.remove('hidden');
      }
    }
  },
  onMode(mode) {
    if (connStatusEl) {
      connStatusEl.textContent = host.t(mode);
    }
  },
  onNotice(text) {
    showHint(text);
  },
  onTheme(theme) {
    document.documentElement.dataset.themeMode = theme.mode;
    document.documentElement.style.colorScheme = theme.mode;
    hostReducedMotion = theme.reducedMotion;
    updateReducedMotion(hostReducedMotion || Boolean(motionQuery?.matches));
    game.resize();
  },
  onAudioPermission(granted) {
    sfx.setEnabled(granted);
  },
  onFullscreenAvailable(available) {
    for (const btn of [btnStartFs, btnHudFs, btnPauseFs]) {
      btn?.classList.toggle('hidden', !available);
    }
  },
  onFullscreenChange(active) {
    const label = host.t(active ? 'exitFullscreen' : 'fullscreen');
    if (btnStartFs) btnStartFs.textContent = label;
    if (btnHudFs) btnHudFs.textContent = label;
    if (btnPauseFs) btnPauseFs.textContent = label;
    game.resize();
  },
});

const game = new Game({
  initialMeta: sdk ? defaultSave() : undefined,
  skipFontWait: Boolean(sdk),
  onStateChange(state) {
    void host.setKeepAwake(state === 'PLAYING');
  },
});

updateReducedMotion(Boolean(motionQuery?.matches));
motionQuery?.addEventListener?.('change', (e) => {
  updateReducedMotion(hostReducedMotion || e.matches);
});

for (const btn of [btnStartFs, btnHudFs, btnPauseFs]) {
  btn?.addEventListener('click', () => {
    void host.toggleFullscreen();
  });
}

const fontAbort = new AbortController();

async function boot(): Promise<void> {
  try {
    await game.init(gameRoot!);
    const rawSave = await host.connect();
    if (rawSave) {
      game.hydrateMeta(deserializeMeta(rawSave));
    }
    if (sdk) {
      setPersistHook((serialized) => {
        void host.saveRaw(serialized);
      });
      void loadMappFonts(sdk, fontEntries as FontManifestEntry[], fontAbort.signal);
    }
  } catch (err) {
    showFatalError(err);
  } finally {
    await host.rendered();
  }
}

void boot();

window.addEventListener('pagehide', () => {
  fontAbort.abort();
  host.dispose();
  game.dispose();
  setPersistHook(null);
});

if (import.meta.env.DEV || import.meta.env.MODE === 'debug') {
  (window as unknown as { __game?: Game }).__game = game;
}
