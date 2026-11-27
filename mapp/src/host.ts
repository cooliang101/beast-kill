import type { MiniAppSDK, MiniAppTheme, MiniAppUser, Permission } from '@discourse-mini-app/sdk';
import { STORAGE_KEY } from '../../src/meta/save';

export type MappMode = 'preview' | 'connected' | 'guest' | 'disconnected';

export type MappHostSDK = Pick<MiniAppSDK, 'ready'> & {
  permissions: Pick<MiniAppSDK['permissions'], 'has'>;
  user?: Pick<MiniAppSDK['user'], 'getCurrent'>;
  theme?: Pick<MiniAppSDK['theme'], 'get' | 'onChange'>;
  localStorage?: Partial<MiniAppSDK['localStorage']>;
  fullscreen?: Partial<MiniAppSDK['fullscreen']>;
  screen?: Partial<MiniAppSDK['screen']>;
  lifecycle?: Partial<MiniAppSDK['lifecycle']>;
};

export type MappMessages = Record<string, Record<string, string>>;

export interface MappHostCallbacks {
  onNotice?: (text: string) => void;
  onTheme?: (theme: MiniAppTheme) => void;
  onIdentity?: (user: MiniAppUser | null) => void;
  onMode?: (mode: MappMode) => void;
  onAudioPermission?: (granted: boolean) => void;
  onFullscreenAvailable?: (available: boolean) => void;
  onFullscreenChange?: (active: boolean) => void;
}

export function createMappHost(
  sdk: MappHostSDK | null,
  messages: MappMessages,
  callbacks: MappHostCallbacks = {},
) {
  let locale = 'zh_CN';
  let connected = false;
  let saveKey = `${STORAGE_KEY}.guest`;
  let fullscreenActive = false;
  let keepAwakeActive = false;
  let unsubscribeTheme: (() => void) | null | undefined;
  let session: { user: MiniAppUser | null; mode: MappMode } | undefined;
  let writes: Promise<boolean> = Promise.resolve(true);

  const t = (key: string, values: Record<string, string | number> = {}): string => {
    const dict = messages[locale] ?? messages.zh_CN ?? {};
    const template = dict[key] ?? messages.zh_CN?.[key] ?? key;
    return template.replace(/\{(\w+)\}/g, (_match, name: string) => String(values[name] ?? ''));
  };

  const has = (permission: Permission): boolean =>
    connected && Boolean(sdk?.permissions.has(permission));

  const reportError = (error: unknown): void => {
    const code = (error as { code?: string } | null)?.code || 'UNAVAILABLE';
    callbacks.onNotice?.(t('apiError', { code }));
  };

  const showSession = (user: MiniAppUser | null, mode: MappMode): void => {
    session = { user, mode };
    callbacks.onIdentity?.(user);
    callbacks.onMode?.(mode);
  };

  const applyTheme = (theme: MiniAppTheme): void => {
    if (theme.locale) {
      if (Object.hasOwn(messages, theme.locale)) {
        locale = theme.locale;
      } else if (theme.locale.startsWith('zh_TW') || theme.locale.startsWith('zh_HK')) {
        locale = Object.hasOwn(messages, 'zh_TW') ? 'zh_TW' : 'zh_CN';
      } else if (theme.locale.startsWith('en')) {
        locale = Object.hasOwn(messages, 'en') ? 'en' : 'zh_CN';
      } else {
        locale = 'zh_CN';
      }
    }
    callbacks.onTheme?.(theme);
    if (session) {
      showSession(session.user, session.mode);
    }
  };

  async function call<T, F = null>(
    permission: Permission,
    action: () => Promise<T> | T,
    fallback: F = null as F,
  ): Promise<T | F> {
    if (!has(permission)) return fallback;
    try {
      return await action();
    } catch (error) {
      reportError(error);
      return fallback;
    }
  }

  return {
    t,
    has,
    getSaveKey: () => saveKey,
    isFullscreen: () => fullscreenActive,

    async connect(): Promise<string | null> {
      unsubscribeTheme?.();
      unsubscribeTheme = null;
      fullscreenActive = false;

      if (!sdk) {
        callbacks.onAudioPermission?.(true);
        callbacks.onFullscreenAvailable?.(false);
        showSession(null, 'preview');
        return null;
      }

      try {
        await sdk.ready;
        connected = true;

        if (has('theme.read') && sdk.theme) {
          unsubscribeTheme = sdk.theme.onChange(applyTheme);
          const theme = await call('theme.read', () => sdk.theme!.get());
          if (theme) applyTheme(theme);
        }

        const audioGranted = has('audio.webAudio');
        callbacks.onAudioPermission?.(audioGranted);
        if (!audioGranted) {
          callbacks.onNotice?.(t('audioMutedHint'));
        }

        callbacks.onFullscreenAvailable?.(has('fullscreen') && Boolean(sdk.fullscreen));

        const user = await call('user.read', () => sdk.user!.getCurrent());
        saveKey = user ? `${STORAGE_KEY}.u:${user.id}` : `${STORAGE_KEY}.guest`;

        let rawSave: string | null = null;
        if (has('storage.read') && sdk.localStorage?.getItem) {
          rawSave = await call('storage.read', () => sdk.localStorage!.getItem!(saveKey), null);
          if (rawSave === null) {
            rawSave = await call('storage.read', () => sdk.localStorage!.getItem!(STORAGE_KEY), null);
          }
        }

        showSession(user, user ? 'connected' : 'guest');
        return rawSave;
      } catch (error) {
        connected = false;
        callbacks.onAudioPermission?.(false);
        callbacks.onFullscreenAvailable?.(false);
        showSession(null, 'disconnected');
        const code = (error as { code?: string } | null)?.code || 'UNAVAILABLE';
        callbacks.onNotice?.(t('disconnected', { code }));
        return null;
      }
    },

    saveRaw(serialized: string): Promise<boolean> {
      if (!has('storage.write') || !sdk?.localStorage?.setItem) {
        return Promise.resolve(false);
      }
      const targetKey = saveKey;
      writes = writes.then(async () => {
        if (!has('storage.write') || !sdk?.localStorage?.setItem) return false;
        try {
          await sdk.localStorage.setItem(targetKey, serialized);
          return true;
        } catch (error) {
          const code = (error as { code?: string } | null)?.code || 'UNAVAILABLE';
          if (code === 'STORAGE_UNAVAILABLE') {
            callbacks.onNotice?.(t('storageUnavailable'));
          } else if (code !== 'APP_UNLOADED') {
            callbacks.onNotice?.(t('saveFailed', { code }));
          }
          return false;
        }
      });
      return writes;
    },

    async toggleFullscreen(): Promise<boolean> {
      if (!has('fullscreen') || !sdk?.fullscreen) return false;
      try {
        const res = fullscreenActive
          ? await sdk.fullscreen.exit?.()
          : await sdk.fullscreen.request?.();
        fullscreenActive = Boolean(res?.active);
        callbacks.onFullscreenChange?.(fullscreenActive);
        return fullscreenActive;
      } catch (error) {
        const code = (error as { code?: string } | null)?.code;
        if (code === 'USER_CANCELLED') {
          callbacks.onNotice?.(t('fullscreenCancelled'));
        } else if (code !== 'APP_UNLOADED') {
          reportError(error);
        }
        return fullscreenActive;
      }
    },

    async setKeepAwake(enabled: boolean): Promise<void> {
      if (!has('screen.keepAwake') || !sdk?.screen?.setKeepAwake) return;
      if (keepAwakeActive === enabled) return;
      keepAwakeActive = enabled;
      try {
        const res = await sdk.screen.setKeepAwake(enabled);
        keepAwakeActive = Boolean(res?.active);
      } catch {
        keepAwakeActive = false;
      }
    },

    async rendered(): Promise<void> {
      if (!sdk?.lifecycle?.ready) return;
      try {
        await sdk.lifecycle.ready();
      } catch (error) {
        reportError(error);
      }
    },

    dispose(): void {
      const wasKeepAwake = keepAwakeActive;
      const canReleaseAwake = has('screen.keepAwake') && Boolean(sdk?.screen?.setKeepAwake);
      connected = false;
      keepAwakeActive = false;
      unsubscribeTheme?.();
      unsubscribeTheme = null;
      if (wasKeepAwake && canReleaseAwake) {
        void sdk!.screen!.setKeepAwake!(false).catch(() => {});
      }
    },
  };
}
