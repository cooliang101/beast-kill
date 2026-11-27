import { afterEach, describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../src/config/balance';
import { ALL_FORMS } from '../src/config/forms';
import { dealDamage } from '../src/combat/damage';
import { spawnProjectile } from '../src/combat/effects';
import { triggerFormInnateSkill } from '../src/combat/skills';
import {
  applyBleed,
  applyBurn,
  applyPoison,
  applyShock,
  applySlow,
  getGeneBondTier,
  windDashCdrMult,
} from '../src/combat/synergy';
import { updateOrbitingSpikes, updateWeapons } from '../src/combat/weapons';
import { createWorld } from '../src/game/world';
import { updateWorld } from '../src/game/update';
import { recalculateStatsAndGenes } from '../src/progression/genes';
import { summarizeBuild } from '../src/progression/summary';
import type { Enemy, World } from '../src/game/types';

const STEP = 1 / 60;
const STILL = { x: 0, y: 0 };

function quietWorld(): World {
  const world = createWorld();
  recalculateStatsAndGenes(world);
  world.spawnTimer = 99999;
  world.nextBossTime = 99999;
  world.director.eventTimer = 99999;
  return world;
}

function addEnemy(world: World, x: number, y: number, hp = 1000): Enemy {
  const e = world.pools.enemy.acquire();
  e.x = x;
  e.y = y;
  e.maxHp = hp;
  e.hp = hp;
  e.speed = 2;
  e.radius = 16;
  e.isBoss = false;
  e.behavior = 'chaser';
  e.elite = false;
  e.affix = 'none';
  e.contactMult = 1;
  e.kbImmune = false;
  e.regen = 0;
  e.slowTimer = 0;
  e.slowFactor = 1;
  e.burnTimer = 0;
  e.burnDmg = 0;
  e.poisonStacks = 0;
  e.poisonTimer = 0;
  e.shockTimer = 0;
  e.bleedTimer = 0;
  e.dotTickTimer = 0.5;
  e.reactionCd = 0;
  world.enemies.push(e);
  return e;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Phase A：修复被动与超武机制', () => {
  it('miasma 幻梦毒瘴：减速附近敌人并降低接触伤害', () => {
    const baseW = quietWorld();
    baseW.player.organs = [];
    baseW.player.formSkillTimer = 999;
    const eBase = addEnemy(baseW, 30, 0, 10000);
    baseW.player.hp = 500;
    baseW.player.maxHp = 500;
    updateWorld(baseW, STEP, STILL);
    const dmgBase = 500 - baseW.player.hp;

    const w = quietWorld();
    w.player.organs = [];
    w.player.formSkillTimer = 999;
    w.player.passives = [{ id: 'miasma', level: 4 }];
    w.player.hp = 500;
    w.player.maxHp = 500;
    const e = addEnemy(w, 30, 0, 10000);
    updateWorld(w, STEP, STILL);
    const dmgMiasma = 500 - w.player.hp;

    expect(e.slowTimer).toBeGreaterThan(0);
    expect(e.slowFactor).toBeLessThan(eBase.slowFactor || 1);
    expect(dmgMiasma).toBeLessThan(dmgBase);
  });

  it('muscle 狂暴肌腱：提高击退力度', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const w0 = quietWorld();
    const e0 = addEnemy(w0, 100, 0, 5000);
    dealDamage(w0, e0, 10, '#fff', 10);

    const w1 = quietWorld();
    w1.player.passives = [{ id: 'muscle', level: 5 }];
    const e1 = addEnemy(w1, 100, 0, 5000);
    dealDamage(w1, e1, 10, '#fff', 10);

    expect(e1.x - 100).toBeGreaterThan(e0.x - 100);
  });

  it('feather 疾风翎羽加速度；crystal 极寒冰晶全飞弹加穿透并附冰缓', () => {
    const w = quietWorld();
    w.player.passives = [
      { id: 'feather', level: 5 },
      { id: 'crystal', level: 3 },
    ];
    w.player.organs = [{ id: 'wing_b', level: 1, evolved: false, timer: 0 }];
    updateWeapons(w, 0.05);
    expect(w.projectiles.length).toBeGreaterThan(0);
    const shuriken = w.projectiles[0];
    expect(shuriken.pierce).toBe(3 + 3);
    expect(Math.hypot(shuriken.vx, shuriken.vy)).toBeGreaterThan(7.2 * 1.9);

    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const e = addEnemy(w, 100, 0, 1000);
    dealDamage(w, e, 20, '#38bdf8', 0, { element: 'ice' });
    expect(e.slowTimer).toBeGreaterThan(2);

    spawnProjectile(w, { x: 0, y: 0, vx: 10, vy: 0, r: 8, color: '#fff', dmg: 10, pierce: 1, style: 'ice_sword', life: 1 });
    expect(Math.hypot(w.projectiles.at(-1)!.vx, w.projectiles.at(-1)!.vy)).toBeCloseTo(20, 4);
  });

  it('core / blood_s / spirit 分别真实加成火系、中毒/DOT、幻系伤害', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const base = quietWorld();
    const eb1 = addEnemy(base, 100, 0, 10000);
    dealDamage(base, eb1, 100, '#fff', 0, { element: 'fire' });
    const fireBase = 10000 - eb1.hp;

    const powered = quietWorld();
    powered.player.passives = [
      { id: 'core', level: 5 },
      { id: 'blood_s', level: 5 },
      { id: 'spirit', level: 5 },
    ];
    const epFire = addEnemy(powered, 100, 0, 10000);
    dealDamage(powered, epFire, 100, '#fff', 0, { element: 'fire' });
    expect(10000 - epFire.hp).toBeCloseTo(fireBase * 1.6, 0);

    const epDot = addEnemy(powered, 120, 0, 10000);
    dealDamage(powered, epDot, 100, '#fff', 0, { isDot: true });
    expect(10000 - epDot.hp).toBeCloseTo(200, 0);

    const epPh = addEnemy(powered, 140, 0, 10000);
    dealDamage(powered, epPh, 100, '#fff', 0, { element: 'phantom' });
    expect(10000 - epPh.hp).toBeCloseTo(190, 0);
  });

  it('超武：修罗剑骨阵为双圈 10 柄；天魔乱世曲出 3 环并吸血', () => {
    const w = quietWorld();
    w.player.formSkillTimer = 999;
    w.player.form = ALL_FORMS.stage2[0]; // 非暗系，避免同时引爆血煞干扰 sonic 自身 3 环计数
    w.player.organs = [
      { id: 'spikes', level: 5, evolved: true, timer: 0 },
      { id: 'sonic', level: 5, evolved: true, timer: 0 },
    ];
    w.player.hp = 50;
    w.player.maxHp = 200;
    addEnemy(w, 60, 0, 10000);
    w.grid.build(w.enemies);

    updateOrbitingSpikes(w);
    expect(w.spikes.length).toBe(10);
    expect(w.spikes.filter((s) => s.ring === 0).length).toBe(4);
    expect(w.spikes.filter((s) => s.ring === 1).length).toBe(6);

    updateWeapons(w, 0.05);
    expect(w.zones.filter((z) => z.type === 'sonic_bagua').length).toBe(3);
    expect(w.player.hp).toBeGreaterThan(50);
  });
});

describe('Phase B：九大基因羁绊与四组元素共鸣反应', () => {
  it('羁绊阶数阈值 4 / 8 / 12 与衍生收益', () => {
    const w = quietWorld();
    w.player.geneCounts.wind = 3;
    expect(getGeneBondTier(w.player, 'wind')).toBe(0);
    w.player.geneCounts.wind = 4;
    expect(getGeneBondTier(w.player, 'wind')).toBe(1);
    w.player.geneCounts.wind = 8;
    expect(getGeneBondTier(w.player, 'wind')).toBe(2);
    w.player.geneCounts.wind = 12;
    expect(getGeneBondTier(w.player, 'wind')).toBe(3);
    expect(windDashCdrMult(w.player)).toBe(0.68);
    expect(summarizeBuild(w.player).bonds.find((b) => b.id === 'wind')?.tier).toBe(3);
  });

  it('岩系反震、暗系斩杀、毒系传染爆破、血系击杀回血生效', () => {
    const w = quietWorld();
    w.player.organs = [];
    w.player.formSkillTimer = 999;
    w.player.geneCounts.rock = 8;
    w.player.geneCounts.dark = 12;
    w.player.geneCounts.poison = 4;
    w.player.geneCounts.blood = 12;
    w.player.armor = 20;
    w.player.hp = 80;
    w.player.maxHp = 200;

    const e = addEnemy(w, 20, 0, 1000);
    const eBurst = addEnemy(w, 200, 0, 100);
    applyPoison(eBurst, 3, 4);
    const bystander = addEnemy(w, 240, 0, 100);
    w.grid.build(w.enemies);

    // 暗系斩杀（<30% 血非 Boss 直接处决）
    const lowHp = addEnemy(w, 320, 0, 100);
    lowHp.hp = 25;
    dealDamage(w, lowHp, 1, '#c084fc', 0, { element: 'dark' });
    expect(lowHp.hp).toBeLessThanOrEqual(0);

    // 岩系反震 + 毒系带毒击杀触发传染
    eBurst.hp = 0;
    updateWorld(w, STEP, STILL);
    expect(e.hp).toBeLessThan(1000); // e 接触玩家触发岩系 7×护甲 反震
    expect(bystander.hp).toBeLessThan(100);
    expect(bystander.poisonStacks).toBeGreaterThan(0);

    // 血系每 10 杀回血（12 阶）
    w.player.bloodKillCounter = 9;
    w.player.hp = 100;
    const victim = addEnemy(w, 340, 0, 1);
    victim.hp = 0;
    updateWorld(w, STEP, STILL);
    expect(w.player.hp).toBeGreaterThan(100);
  });

  it('四大元素共鸣：燃毒爆裂 / 碎冰超导 / 血煞引爆 / 疾风染色', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);

    // 1) 燃毒爆裂
    const w1 = quietWorld();
    const pTarget = addEnemy(w1, 100, 0, 1000);
    const pNear = addEnemy(w1, 140, 0, 1000);
    applyPoison(pTarget, 4, 5);
    w1.grid.build(w1.enemies);
    dealDamage(w1, pTarget, 20, '#fb923c', 0, { element: 'fire' });
    expect(pTarget.poisonStacks).toBe(2);
    expect(pNear.hp).toBeLessThan(1000);
    expect(w1.zones.some((z) => z.type === 'magma_crater')).toBe(true);

    // 2) 碎冰超导
    const w2 = quietWorld();
    const iTarget = addEnemy(w2, 100, 0, 1000);
    const iChain = addEnemy(w2, 200, 0, 1000);
    applySlow(iTarget, 3, 0.5);
    w2.grid.build(w2.enemies);
    dealDamage(w2, iTarget, 20, '#facc15', 0, { element: 'thunder' });
    expect(iChain.hp).toBeLessThan(1000);
    expect(w2.bolts.length).toBeGreaterThan(0);

    // 3) 血煞引爆
    const w3 = quietWorld();
    const bTarget = addEnemy(w3, 100, 0, 1000);
    const bNear = addEnemy(w3, 140, 0, 1000);
    applyBleed(bTarget, 4);
    w3.player.hp = 100;
    w3.player.maxHp = 200;
    w3.grid.build(w3.enemies);
    dealDamage(w3, bTarget, 20, '#c084fc', 0, { element: 'dark' });
    expect(bNear.hp).toBeLessThan(1000);
    expect(w3.player.hp).toBeGreaterThan(100);

    // 4) 疾风染色
    const w4 = quietWorld();
    const tor = w4.pools.tornado.acquire();
    tor.x = 100;
    tor.y = 0;
    tor.vx = 0;
    tor.vy = 0;
    tor.r = 50;
    tor.color = '#34d399';
    tor.dmg = 30;
    tor.life = 2;
    tor.tickTimer = 1;
    tor.phase = 0;
    tor.element = 'wind';
    tor.infused = null;
    w4.tornadoes.push(tor);
    const z = w4.pools.zone.acquire();
    z.x = 110;
    z.y = 0;
    z.r = 70;
    z.type = 'magma_crater';
    z.life = 2;
    z.maxLife = 2;
    z.tickTimer = 99;
    z.color = '#fb923c';
    z.dmg = 0;
    w4.zones.push(z);
    updateWorld(w4, STEP, STILL);
    expect(tor.infused).toBe('fire');
    expect(tor.dmg).toBeGreaterThan(30);
    expect(tor.color).toBe('#fb923c');
  });
});

describe('Phase C & D：真身专属神通、涅槃免死与血脉冲刺', () => {
  it('烛龙创世本命神通昼夜交替触发火陨与冰阵', () => {
    const w = quietWorld();
    const zhulong = ALL_FORMS.stage5.find((f) => f.id === 'zhulong_creator')!;
    w.player.stage = 5;
    w.player.form = zhulong;
    addEnemy(w, 120, 0, 5000);
    w.grid.build(w.enemies);

    triggerFormInnateSkill(w, 1); // cycle = 1 -> 昼炎流星
    expect(w.meteors.length).toBe(3);

    triggerFormInnateSkill(w, 1); // cycle = 2 -> 夜寒冰阵 + 冰剑
    expect(w.zones.some((z) => z.type === 'ice_sigil')).toBe(true);
    expect(w.projectiles.some((p) => p.style === 'ice_sword')).toBe(true);
  });

  it('朱雀神鸟濒死触发涅槃免死护生', () => {
    const w = quietWorld();
    const zhuque = ALL_FORMS.stage4.find((f) => f.id === 'zhuque_phoenix')!;
    w.player.stage = 4;
    w.player.form = zhuque;
    w.player.organs = [];
    w.player.formSkillTimer = 999;
    w.player.maxHp = 600;
    w.player.hp = 10;
    w.player.armor = 0;
    w.time = 300; // 提高接触伤确保致命
    addEnemy(w, 20, 0, 5000);

    let died = false;
    w.events = { onGameOver: () => { died = true; } };
    updateWorld(w, STEP, STILL);

    expect(died).toBe(false);
    expect(w.player.hp).toBeGreaterThan(150);
    expect(w.player.nirvanaCd).toBe(60);
  });

  it('血脉冲刺：突进加速、冲刺无敌且进入冷却，并触发真身元素爆发', () => {
    const w = quietWorld();
    const e = addEnemy(w, 25, 0, 5000);
    w.player.hp = 200;
    w.player.maxHp = 200;
    w.player.organs = []; // 清空器官以孤立测试冲刺爆发

    updateWorld(w, STEP, { x: 1, y: 0 }, true);
    expect(w.player.dashTimer).toBeGreaterThan(0);
    expect(w.player.dashCooldown).toBeGreaterThan(BALANCE.dashCooldown * 0.5);
    expect(w.player.x).toBeGreaterThan(1);
    expect(w.player.hp).toBe(200); // 冲刺期免疫接触伤
    expect(e.hp).toBeLessThan(5000); // 冲刺元素爆发命中敌人
  });

  it('同帧多怪死亡引起配列缩删与分裂时，毒爆/岩系反震不发生过期下标越界并正确命中存活怪', () => {
    const w = quietWorld();
    w.player.organs = [];
    w.player.formSkillTimer = 999;
    w.player.geneCounts.poison = 8; // 2阶毒系传染（+2层）
    w.player.geneCounts.rock = 8;
    w.player.armor = 15;
    w.player.hp = 500;
    w.player.maxHp = 500;

    // 末尾排几只同帧即死怪与爆炸词缀/中毒怪，制造 splice 缩容后再触发毒爆+反震
    const survivor = addEnemy(w, 25, 0, 1000);
    const dead1 = addEnemy(w, 55, 0, 10);
    dead1.hp = 0;
    applyPoison(dead1, 4, 5);
    const dead2 = addEnemy(w, 70, 0, 10);
    dead2.hp = 0;
    applyPoison(dead2, 4, 5);

    expect(() => updateWorld(w, STEP, STILL)).not.toThrow();
    expect(survivor.hp).toBeLessThan(1000);
    expect(survivor.poisonStacks).toBeGreaterThanOrEqual(2);
  });

  it('灼烧 DOT 按线性 player.dmgMult 结算，不再二次平方倍率', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const w = quietWorld();
    w.player.dmgMult = 3;
    w.player.geneCounts.fire = 4; // 1阶火系：base burn = 6 + 1*6 = 12
    const e = addEnemy(w, 200, 0, 1000);
    dealDamage(w, e, 10, '#fb923c', 0, { element: 'fire' });
    // applyBurn 存基础 dps = 12，每次 0.5s 跳伤 6 * dmgMult(3) = 18
    expect(e.burnDmg).toBe(12);
    const hpBeforeTick = e.hp;
    e.dotTickTimer = 0.01;
    updateWorld(w, STEP, STILL);
    expect(hpBeforeTick - e.hp).toBe(18);
  });
});
