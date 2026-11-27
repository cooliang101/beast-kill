import type { MiniAppSDK } from '@discourse-mini-app/sdk';

export interface FontManifestEntry {
  family: string;
  style: string;
  weight: string;
  file: string;
  unicodeRange: string;
}

export type FontAssetsSDK = Pick<MiniAppSDK, 'assets'>;

const CONCURRENCY = 6;

/** 通过 sdk.assets.readBytes 按需加载包内字体分片，避免微应用禁用的 CSS url() 字体加载 */
export async function loadMappFonts(
  sdk: FontAssetsSDK,
  entries: readonly FontManifestEntry[],
  signal?: AbortSignal,
): Promise<number> {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !document.fonts) {
    return 0;
  }

  let nextIdx = 0;
  let loaded = 0;
  let unloaded = false;

  async function worker(): Promise<void> {
    while (!unloaded && !signal?.aborted) {
      const idx = nextIdx++;
      if (idx >= entries.length) return;
      const entry = entries[idx];
      try {
        const bytes = await sdk.assets.readBytes(`fonts/${entry.file}`, signal ? { signal } : undefined);
        if (unloaded || signal?.aborted) return;
        const face = new FontFace(entry.family, bytes, {
          style: entry.style,
          weight: entry.weight,
          unicodeRange: entry.unicodeRange,
        });
        await face.load();
        if (unloaded || signal?.aborted) return;
        document.fonts.add(face);
        loaded++;
      } catch (err) {
        const code = (err as { code?: string } | null)?.code;
        if (code === 'APP_UNLOADED' || signal?.aborted) {
          unloaded = true;
          return;
        }
        // 单个分片失败不阻断其余字形加载，回退系统字体即可
      }
    }
  }

  const workerCount = Math.min(CONCURRENCY, entries.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return loaded;
}
