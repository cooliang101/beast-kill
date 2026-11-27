import { describe, expect, it } from 'vitest';
import { ALL_FORMS } from '../src/config/forms';
import { beastTexelRadius, buildRamp, hexToRgba32, luminance } from '../src/render/pixel';
import {
  KNOWN_ARCHETYPES,
  KNOWN_AURA_STYLES,
  KNOWN_HORN_STYLES,
  KNOWN_TAIL_STYLES,
  KNOWN_WING_STYLES,
} from '../src/render/painter';

describe('像素真身密度与色彩阶梯', () => {
  it('一至五阶玩家世界半径精确对应 2x 艺术像素半径', () => {
    const cases: Array<[number, number]> = [
      [26, 13],
      [30, 15],
      [34, 17],
      [38, 19],
      [42, 21],
    ];
    for (const [worldR, expectedRT] of cases) {
      expect(beastTexelRadius(worldR)).toBe(expectedRT);
    }
    expect(beastTexelRadius(12)).toBe(10);
  });

  it('buildRamp 生成合法六位色值并做同一性缓存与深色提亮', () => {
    const dark = buildRamp('#0f172a');
    const hexPattern = /^#[0-9a-f]{6}$/;
    expect(dark.outline).toMatch(hexPattern);
    expect(dark.deep).toMatch(hexPattern);
    expect(dark.mid).toMatch(hexPattern);
    expect(dark.light).toMatch(hexPattern);
    expect(dark.highlight).toMatch(hexPattern);

    // 极暗主色会被提亮以防融进深色夜空地面
    expect(luminance(dark.mid)).toBeGreaterThan(luminance('#0f172a'));
    // 阶梯严格递增（从 outline -> deep -> mid -> light -> highlight）
    expect(luminance(dark.light)).toBeGreaterThan(luminance(dark.mid));
    expect(luminance(dark.highlight)).toBeGreaterThan(luminance(dark.light));

    // 同一输入大小写走同一缓存引用
    expect(buildRamp('#0F172A')).toBe(dark);
  });

  it('hexToRgba32 正确转为小端 ABGR Uint32 值', () => {
    // R=0x12, G=0x34, B=0x56, A=0xff => 0xff563412
    expect(hexToRgba32('#123456')).toBe(0xff563412 >>> 0);
    expect(hexToRgba32('#fff')).toBe(0xffffffff >>> 0);
  });

  it('全部 37 种形态特征均在 painter 支持清单内', () => {
    const allForms = Object.values(ALL_FORMS).flat();
    expect(allForms).toHaveLength(37);
    for (const f of allForms) {
      expect(KNOWN_ARCHETYPES.has(f.archetype), `archetype missing: ${f.id}:${f.archetype}`).toBe(true);
      expect(KNOWN_WING_STYLES.has(f.wings), `wings missing: ${f.id}:${f.wings}`).toBe(true);
      expect(KNOWN_TAIL_STYLES.has(f.tailStyle), `tailStyle missing: ${f.id}:${f.tailStyle}`).toBe(true);
      expect(KNOWN_HORN_STYLES.has(f.horns), `horns missing: ${f.id}:${f.horns}`).toBe(true);
      expect(KNOWN_AURA_STYLES.has(f.aura), `aura missing: ${f.id}:${f.aura}`).toBe(true);
    }
  });
});
