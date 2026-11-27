import { afterEach, describe, expect, it } from 'vitest';
import type { MiniAppTheme, MiniAppUser, Permission } from '@discourse-mini-app/sdk';
import { createMappHost, type MappHostSDK } from '../mapp/src/host';
import { loadMappFonts } from '../mapp/src/fonts';
import messages from '../mapp/strings.json';
import {
  STORAGE_KEY,
  applyMetaSave,
  defaultSave,
  deserializeMeta,
  loadMeta,
  persistMeta,
  resetMemoryStore,
  setPersistHook,
} from '../src/meta/save';

afterEach(() => {
  setPersistHook(null);
  resetMemoryStore();
  delete (globalThis as { FontFace?: unknown }).FontFace;
  delete (globalThis as { document?: unknown }).document;
});

function makeTheme(over: Partial<MiniAppTheme> = {}): MiniAppTheme {
  return {
    mode: 'dark',
    background: '#05050a',
    text: '#f3efe6',
    accent: '#f59e0b',
    border: '#6b5a2e',
    locale: 'zh_CN',
    reducedMotion: false,
    viewport: { width: 1280, height: 720 },
    ...over,
  };
}

describe('Linux.do mapp host adapter', () => {
  it('runs cleanly in local preview mode when sdk is null', async () => {
    const events: Array<{ mode?: string; audio?: boolean; fs?: boolean; user?: MiniAppUser | null }> = [];
    const host = createMappHost(null, messages, {
      onIdentity: (user) => events.push({ user }),
      onMode: (mode) => events.push({ mode }),
      onAudioPermission: (audio) => events.push({ audio }),
      onFullscreenAvailable: (fs) => events.push({ fs }),
    });

    const raw = await host.connect();
    expect(raw).toBeNull();
    expect(await host.saveRaw('{"version":1}')).toBe(false);
    expect(await host.toggleFullscreen()).toBe(false);
    expect(events).toEqual([{ audio: true }, { fs: false }, { user: null }, { mode: 'preview' }]);
  });

  it('connects user identity, theme, permissions, and user-scoped storage', async () => {
    let themeListener: ((theme: MiniAppTheme) => void) | undefined;
    let unsubscribed = false;
    let keepAwakeCalls: boolean[] = [];
    let rendered = false;

    const user: MiniAppUser = {
      id: 42,
      username: 'shanhai',
      name: '山海客',
      initials: '山',
      trustLevel: 3,
      avatarUrl: 'blob:avatar-42',
    };
    const granted = new Set<Permission>([
      'user.read',
      'theme.read',
      'storage.read',
      'storage.write',
      'audio.webAudio',
      'fullscreen',
      'screen.keepAwake',
    ]);
    const store = new Map<string, string>([
      [`${STORAGE_KEY}.u:42`, JSON.stringify({ essence: 500, difficulty: 2, selectedDifficulty: 2 })],
    ]);

    const sdk: MappHostSDK = {
      ready: Promise.resolve(),
      permissions: { has: (p) => granted.has(p) },
      user: { getCurrent: async () => user },
      theme: {
        get: async () => makeTheme({ mode: 'light', locale: 'en', reducedMotion: true }),
        onChange: (cb) => {
          themeListener = cb;
          return () => {
            unsubscribed = true;
          };
        },
      },
      localStorage: {
        getItem: async (k) => store.get(String(k)) ?? null,
        setItem: async (k, v) => {
          store.set(String(k), String(v));
          return null;
        },
      },
      fullscreen: {
        request: async () => ({ active: true }),
        exit: async () => ({ active: false }),
      },
      screen: {
        setKeepAwake: async (enabled) => {
          keepAwakeCalls.push(enabled);
          return { active: enabled };
        },
      },
      lifecycle: {
        ready: async () => {
          rendered = true;
        },
      },
    };

    const modes: string[] = [];
    let audioOk = false;
    let fsAvail = false;
    const themes: MiniAppTheme[] = [];
    const host = createMappHost(sdk, messages, {
      onMode: (m) => modes.push(m),
      onAudioPermission: (ok) => {
        audioOk = ok;
      },
      onFullscreenAvailable: (ok) => {
        fsAvail = ok;
      },
      onTheme: (theme) => {
        themes.push(theme);
      },
    });

    const raw = await host.connect();
    await host.rendered();
    expect(rendered).toBe(true);
    expect(host.getSaveKey()).toBe(`${STORAGE_KEY}.u:42`);
    expect(deserializeMeta(raw).essence).toBe(500);
    expect(audioOk).toBe(true);
    expect(fsAvail).toBe(true);
    expect(themes[0]?.reducedMotion).toBe(true);
    expect(modes).toEqual(['connected']);

    // Locale updates keep identity & mode intact
    themeListener?.(makeTheme({ locale: 'zh_TW', mode: 'dark' }));
    expect(host.t('guestName')).toBe(messages.zh_TW.guestName);
    expect(modes).toEqual(['connected', 'connected']);

    // Keep-awake deduplicates and releases on dispose
    await host.setKeepAwake(true);
    await host.setKeepAwake(true);
    expect(keepAwakeCalls).toEqual([true]);

    expect(await host.toggleFullscreen()).toBe(true);
    expect(await host.toggleFullscreen()).toBe(false);

    host.dispose();
    expect(unsubscribed).toBe(true);
    expect(keepAwakeCalls).toEqual([true, false]);
  });

  it('falls back to legacy key in guest mode and survives denied permissions', async () => {
    const notices: string[] = [];
    const modes: string[] = [];
    let audioOk = true;
    const legacy = JSON.stringify({ essence: 180 });
    const denied = async () => {
      throw Object.assign(new Error('Denied'), { code: 'PERMISSION_DENIED' });
    };

    const sdk: MappHostSDK = {
      ready: Promise.resolve(),
      permissions: { has: (p) => p === 'user.read' || p === 'storage.read' },
      user: { getCurrent: async () => null },
      localStorage: {
        getItem: async (k) => (k === STORAGE_KEY ? legacy : null),
        setItem: denied,
      },
    };

    const host = createMappHost(sdk, messages, {
      onMode: (m) => modes.push(m),
      onNotice: (n) => notices.push(n),
      onAudioPermission: (ok) => {
        audioOk = ok;
      },
    });

    const raw = await host.connect();
    expect(host.getSaveKey()).toBe(`${STORAGE_KEY}.guest`);
    expect(deserializeMeta(raw).essence).toBe(180);
    expect(modes).toEqual(['guest']);
    expect(audioOk).toBe(false);
    expect(notices.some((n) => n.includes('静音'))).toBe(true);
  });

  it('serializes async saveRaw writes and integrates with setPersistHook', async () => {
    const written: number[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const sdk: MappHostSDK = {
      ready: Promise.resolve(),
      permissions: { has: (p) => p === 'storage.write' },
      localStorage: {
        setItem: async (_k, v) => {
          const parsed = JSON.parse(String(v)) as { essence: number };
          if (parsed.essence === 10) await firstGate;
          written.push(parsed.essence);
          return null;
        },
      },
    };

    const host = createMappHost(sdk, messages);
    await host.connect();

    const p1 = host.saveRaw(JSON.stringify({ essence: 10 }));
    const p2 = host.saveRaw(JSON.stringify({ essence: 99 }));
    releaseFirst();
    expect(await Promise.all([p1, p2])).toEqual([true, true]);
    expect(written).toEqual([10, 99]);

    // Verify save.ts persist hook + applyMetaSave hydration
    const hooked: string[] = [];
    setPersistHook((s) => hooked.push(s));
    const m = defaultSave();
    applyMetaSave(m, deserializeMeta(JSON.stringify({ essence: 777 })));
    persistMeta(m);
    expect(JSON.parse(hooked[0]).essence).toBe(777);
    expect(loadMeta().essence).toBe(0);
  });

  it('handles fullscreen cancellation and storage unavailability gracefully', async () => {
    const notices: string[] = [];
    const sdk: MappHostSDK = {
      ready: Promise.resolve(),
      permissions: { has: (p) => p === 'fullscreen' || p === 'storage.write' },
      fullscreen: {
        request: async () => {
          throw Object.assign(new Error('Cancelled'), { code: 'USER_CANCELLED' });
        },
      },
      localStorage: {
        setItem: async () => {
          throw Object.assign(new Error('Unavailable'), { code: 'STORAGE_UNAVAILABLE' });
        },
      },
    };

    const host = createMappHost(sdk, messages, {
      onNotice: (n) => notices.push(n),
    });
    await host.connect();

    expect(await host.toggleFullscreen()).toBe(false);
    expect(await host.saveRaw('{"version":1}')).toBe(false);
    expect(notices).toContain(messages.zh_CN.fullscreenCancelled);
    expect(notices).toContain(messages.zh_CN.storageUnavailable);
  });

  it('loads fonts via sdk.assets.readBytes and stops cleanly on APP_UNLOADED', async () => {
    const added: string[] = [];
    class FakeFontFace {
      constructor(
        public family: string,
        public source: unknown,
        public descriptors: Record<string, string>,
      ) {}
      async load() {
        return this;
      }
    }
    (globalThis as unknown as { FontFace: unknown }).FontFace = FakeFontFace;
    (globalThis as unknown as { document: unknown }).document = {
      fonts: { add: (f: FakeFontFace) => added.push(f.family) },
    };

    const entries = [
      { family: 'Ma Shan Zheng', style: 'normal', weight: '400', file: 'a.woff2', unicodeRange: 'U+4E00' },
      { family: 'Noto Serif SC', style: 'normal', weight: '600', file: 'b.woff2', unicodeRange: 'U+4E01' },
      { family: 'Noto Serif SC', style: 'normal', weight: '600', file: 'c.woff2', unicodeRange: 'U+4E02' },
      { family: 'Noto Serif SC', style: 'normal', weight: '600', file: 'd.woff2', unicodeRange: 'U+4E03' },
      { family: 'Noto Serif SC', style: 'normal', weight: '600', file: 'e.woff2', unicodeRange: 'U+4E04' },
      { family: 'Noto Serif SC', style: 'normal', weight: '600', file: 'f.woff2', unicodeRange: 'U+4E05' },
      { family: 'Noto Serif SC', style: 'normal', weight: '900', file: 'g.woff2', unicodeRange: 'U+4E06' },
      { family: 'Noto Serif SC', style: 'normal', weight: '900', file: 'h.woff2', unicodeRange: 'U+4E07' },
    ];
    let aAdded!: () => void;
    const waitA = new Promise<void>((r) => {
      aAdded = r;
    });
    (globalThis as unknown as { document: unknown }).document = {
      fonts: {
        add: (f: FakeFontFace) => {
          added.push(f.family);
          if (f.family === 'Ma Shan Zheng') aAdded();
        },
      },
    };
    const requested: string[] = [];
    const sdk = {
      assets: {
        readBytes: async (path: string) => {
          requested.push(path);
          if (path === 'fonts/a.woff2') {
            return new Uint8Array([1, 2, 3]);
          }
          await waitA;
          throw Object.assign(new Error('Unloaded'), { code: 'APP_UNLOADED' });
        },
        readText: async () => '',
        readJson: async () => null,
      },
    };

    const loaded = await loadMappFonts(sdk, entries);
    expect(loaded).toBe(1);
    expect(added).toEqual(['Ma Shan Zheng']);
    expect(requested).not.toContain('fonts/h.woff2');
  });

  it('contains no TrustedHTML-forbidden DOM sinks in src/ or mapp/src/', () => {
    const srcFiles = import.meta.glob('../src/**/*.ts', {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>;
    const mappFiles = import.meta.glob('../mapp/src/**/*.ts', {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>;

    const allFiles = Object.entries({ ...srcFiles, ...mappFiles });
    expect(allFiles.length).toBeGreaterThan(0);

    const forbidden = [
      /\b(?:innerHTML|outerHTML|insertAdjacentHTML|setHTMLUnsafe|createContextualFragment)\b/,
      /\bdocument\.write(?:ln)?\b/,
      /\bnew\s+DOMParser\b/,
    ];

    const violations: string[] = [];
    for (const [file, content] of allFiles) {
      for (const re of forbidden) {
        const match = re.exec(content);
        if (match) violations.push(`${file}: matched ${match[0]}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it('keeps the trial bench hidden by default and gated to import.meta.env.DEV', () => {
    const htmlMap = import.meta.glob('../src/template.html', {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>;
    const modalsMap = import.meta.glob('../src/ui/modals.ts', {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>;

    const template = Object.values(htmlMap)[0] ?? '';
    const modals = Object.values(modalsMap)[0] ?? '';

    const toggleTag = template.match(/<button\b[^>]*\bid="btnSandboxToggle"[^>]*>/i)?.[0] ?? '';
    expect(toggleTag).toMatch(/\bclass="[^"]*\bhidden\b[^"]*"/);
    expect(modals).toMatch(/export function wireSandbox[\s\S]*?if\s*\(\s*!import\.meta\.env\.DEV\s*\)/);
  });
});
