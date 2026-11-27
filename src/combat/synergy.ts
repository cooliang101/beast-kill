// 基因羁绊、敌人异常状态与四组元素共鸣反应（纯逻辑 + 池化特效，无 DOM 依赖）。

import { BALANCE } from '../config/balance';
import { getPassiveLevel } from '../progression/genes';
import { sfx } from '../audio/sfx';
import type { GeneId } from '../config/types';
import type { Enemy, GroundZone, PlayerState, Vec2, World } from '../game/types';

export type BondTier = 0 | 1 | 2 | 3;

export interface BondDef {
  title: string;
  tiers: [string, string, string];
}

export const BOND_DEFS: Record<GeneId, BondDef> = {
  wind: {
    title: '御风迅捷',
    tiers: ['全器官冷却 -6%，冲刺冷却 -12%', '全器官冷却 -12%，冲刺冷却 -22%', '全器官冷却 -18%，冲刺冷却 -32%'],
  },
  fire: {
    title: '炽焰焚身',
    tiers: ['火伤附带灼烧，对灼烧目标 +15% 伤', '火系灼烧强化，对灼烧目标 +25% 伤', '火系灼烧暴走，对灼烧目标 +40% 伤'],
  },
  thunder: {
    title: '天雷易伤',
    tiers: ['20% 概率挂感电（受全伤害 +25%）', '35% 概率挂感电（受全伤害 +30%）', '50% 概率挂感电（受全伤害 +38%）'],
  },
  poison: {
    title: '瘟疫传染',
    tiers: ['毒杀引发小范围毒爆并传染', '毒爆范围与叠层扩大', '大范围连环瘟疫毒爆'],
  },
  blood: {
    title: '血煞狂战',
    tiers: ['每损 10% 血 +2% 伤害；每 15 杀回 4% 血', '每损 10% 血 +3.5% 伤害；每 12 杀回 6% 血', '每损 10% 血 +5% 伤害；每 10 杀回 8% 血'],
  },
  ice: {
    title: '极寒碎冰',
    tiers: ['攻击减速/冻结敌人暴击率 +12%', '暴击率 +20%，寒霜减速更深', '暴击率 +30%，极寒强力控场'],
  },
  rock: {
    title: '玄甲反震',
    tiers: ['全减伤 6%，受击反震 4×护甲伤', '全减伤 12%，受击反震 7×护甲伤', '全减伤 18%，受击反震 10×护甲伤'],
  },
  dark: {
    title: '归墟斩杀',
    tiers: ['秒杀 <15% 血非 Boss（对 Boss +20%）', '秒杀 <22% 血非 Boss（对 Boss +35%）', '秒杀 <30% 血非 Boss（对 Boss +50%）'],
  },
  phantom: {
    title: '幻影追击',
    tiers: ['暴击 25% 触发幻影追加斩击', '暴击 45% 触发幻影追加斩击', '暴击 70% 触发幻影追加斩击'],
  },
};

export interface ReactionCardDef {
  id: 'burn_poison' | 'superconduct' | 'blood_burst' | 'wind_infuse';
  name: string;
  formula: string;
  desc: string;
  color: string;
}

export const REACTION_DEFS: ReactionCardDef[] = [
  {
    id: 'burn_poison',
    name: '🔥 燃毒爆裂',
    formula: '火 + 毒',
    desc: '火系命中中毒敌人（或毒系命中灼烧敌人）立刻引爆毒层，炸出大范围炎爆并消耗半数毒层。',
    color: '#fb923c',
  },
  {
    id: 'superconduct',
    name: '⚡ 碎冰超导',
    formula: '雷 + 冰',
    desc: '雷系命中寒霜敌人（或冰系命中感电敌人）迸发 3 段寒冰天雷链，造成破冰额外伤害并深层冻结。',
    color: '#38bdf8',
  },
  {
    id: 'blood_burst',
    name: '🩸 血煞引爆',
    formula: '血 + 暗',
    desc: '暗影命中流血敌人（或拥有暗系构筑时血击流血目标）触发腥红血环爆破，并恢复 2% 最大气血。',
    color: '#f43f5e',
  },
  {
    id: 'wind_infuse',
    name: '🌪 疾风染色',
    formula: '风 + 火 / 毒',
    desc: '龙卷飓风掠过地面火坑或毒潭时被染色强化，体积扩大 20%、伤害提升 45%，沿途持续挂火/挂毒。',
    color: '#34d399',
  },
];

// ---------------------------------------------------------------- 基因羁绊阶数与收益

export function getGeneBondTier(player: PlayerState, gene: GeneId): BondTier {
  const count = player.geneCounts[gene] || 0;
  const [t1, t2, t3] = BALANCE.bondThresholds;
  if (count >= t3) return 3;
  if (count >= t2) return 2;
  if (count >= t1) return 1;
  return 0;
}

export function windCdrBonus(player: PlayerState): number {
  const t = getGeneBondTier(player, 'wind');
  return [0, 0.06, 0.12, 0.18][t];
}

export function windDashCdrMult(player: PlayerState): number {
  const t = getGeneBondTier(player, 'wind');
  return [1, 0.88, 0.78, 0.68][t];
}

export function bloodBerserkMult(player: PlayerState): number {
  const t = getGeneBondTier(player, 'blood');
  if (t === 0 || player.maxHp <= 0) return 1;
  const missingRatio = Math.max(0, Math.min(1, 1 - player.hp / player.maxHp));
  const maxBonus = [0, 0.2, 0.35, 0.5][t];
  return 1 + missingRatio * maxBonus;
}

export function bloodKillHealRule(player: PlayerState): { killsNeeded: number; healPct: number } | null {
  const t = getGeneBondTier(player, 'blood');
  if (t === 0) return null;
  if (t === 1) return { killsNeeded: 15, healPct: 0.04 };
  if (t === 2) return { killsNeeded: 12, healPct: 0.06 };
  return { killsNeeded: 10, healPct: 0.08 };
}

export function rockDmgReduction(player: PlayerState): number {
  const t = getGeneBondTier(player, 'rock');
  return [0, 0.06, 0.12, 0.18][t];
}

export function rockThornsDmg(player: PlayerState): number {
  const t = getGeneBondTier(player, 'rock');
  if (t === 0) return 0;
  return player.armor * [0, 4, 7, 10][t];
}

export function iceCritBonus(player: PlayerState, enemy: Enemy): number {
  if (enemy.slowTimer <= 0) return 0;
  const t = getGeneBondTier(player, 'ice');
  return [0, 0.12, 0.2, 0.3][t];
}

export function darkExecuteRule(player: PlayerState): { threshold: number; bossBonus: number } {
  const t = getGeneBondTier(player, 'dark');
  return {
    threshold: [0, 0.15, 0.22, 0.3][t],
    bossBonus: [0, 0.2, 0.35, 0.5][t],
  };
}

export function getShockDmgMult(player: PlayerState, enemy: Enemy): number {
  if (enemy.shockTimer <= 0) return 1;
  const t = getGeneBondTier(player, 'thunder');
  return 1 + [0.2, 0.25, 0.3, 0.38][t];
}

// ---------------------------------------------------------------- 状态施加

export function applySlow(enemy: Enemy, duration: number, factor: number): void {
  enemy.slowTimer = Math.max(enemy.slowTimer, duration);
  enemy.slowFactor = Math.min(enemy.slowFactor || 1, Math.max(0.15, factor));
}

export function applyBurn(enemy: Enemy, duration: number, dps: number): void {
  enemy.burnTimer = Math.max(enemy.burnTimer, duration);
  enemy.burnDmg = Math.max(enemy.burnDmg, dps);
}

export function applyPoison(enemy: Enemy, stacks: number, duration: number): void {
  enemy.poisonStacks = Math.min(BALANCE.maxPoisonStacks, enemy.poisonStacks + stacks);
  enemy.poisonTimer = Math.max(enemy.poisonTimer, duration);
}

export function applyShock(enemy: Enemy, duration: number): void {
  enemy.shockTimer = Math.max(enemy.shockTimer, duration);
}

export function applyBleed(enemy: Enemy, duration: number): void {
  enemy.bleedTimer = Math.max(enemy.bleedTimer, duration);
}

// ---------------------------------------------------------------- 视觉辅助（池化直接写入，避免循环引用）

export function spawnFloatingLabel(world: World, x: number, y: number, text: string, color: string, size = 14): void {
  if (world.texts.length >= BALANCE.floatingTextCap) return;
  const t = world.pools.text.acquire();
  t.x = x;
  t.y = y;
  t.text = text;
  t.color = color;
  t.size = size;
  t.life = 0.6;
  world.texts.push(t);
}

function pushVisualZone(world: World, x: number, y: number, r: number, color: string, life: number, type: GroundZone['type']): void {
  const z = world.pools.zone.acquire();
  z.x = x;
  z.y = y;
  z.r = r;
  z.color = color;
  z.dmg = 0;
  z.life = life;
  z.maxLife = life;
  z.tickTimer = 99;
  z.type = type;
  z.rot = Math.random() * Math.PI;
  z.element = undefined;
  world.zones.push(z);
}

function fillSegments(out: Vec2[], x1: number, y1: number, x2: number, y2: number, disp: number): void {
  out.length = 0;
  out.push({ x: x1, y: y1 });
  for (let i = 1; i < 6; i++) {
    const t = i / 6;
    out.push({
      x: x1 + (x2 - x1) * t + (Math.random() - 0.5) * disp,
      y: y1 + (y2 - y1) * t + (Math.random() - 0.5) * disp,
    });
  }
  out.push({ x: x2, y: y2 });
}

export type ReactionHitFn = (target: Enemy, dmg: number, color: string, kb: number, reactionElement: GeneId) => void;

const reactionIdxBuf: number[] = [];

/** 触发三组即时元素共鸣反应（疾风染色在 updateWorld 龙卷风循环处理） */
export function tryTriggerElementalReaction(
  world: World,
  enemy: Enemy,
  element: GeneId,
  hitFn: ReactionHitFn,
): boolean {
  if (enemy.reactionCd > 0 || enemy.hp <= 0) return false;
  const player = world.player;
  const coreLv = getPassiveLevel(player, 'core');
  const bloodSLv = getPassiveLevel(player, 'blood_s');

  // 1) 火 + 毒 → 燃毒爆裂
  if ((element === 'fire' && enemy.poisonStacks > 0) || (element === 'poison' && enemy.burnTimer > 0)) {
    enemy.reactionCd = 0.5;
    const stacks = Math.max(1, enemy.poisonStacks);
    const burst = Math.round((34 + stacks * 16) * (1 + coreLv * 0.12 + bloodSLv * 0.15));
    enemy.poisonStacks = Math.floor(enemy.poisonStacks / 2);
    const radius = 115 * (1 + coreLv * 0.15 + bloodSLv * 0.12);
    pushVisualZone(world, enemy.x, enemy.y, radius, '#fb923c', 0.48, 'magma_crater');
    const idx = world.grid.queryCircle(enemy.x, enemy.y, radius, reactionIdxBuf);
    for (let k = 0; k < idx.length; k++) {
      const o = world.enemies[idx[k]];
      if (!o || o.hp <= 0) continue;
      const dx = o.x - enemy.x;
      const dy = o.y - enemy.y;
      if (dx * dx + dy * dy <= radius * radius) {
        hitFn(o, burst, '#fb923c', 6, 'fire');
      }
    }
    spawnFloatingLabel(world, enemy.x, enemy.y - enemy.radius - 12, '🔥燃毒!', '#fb923c', 15);
    sfx.playReaction();
    return true;
  }

  // 2) 雷 + 冰 → 碎冰超导
  if ((element === 'thunder' && enemy.slowTimer > 0) || (element === 'ice' && enemy.shockTimer > 0)) {
    enemy.reactionCd = 0.5;
    const bonus = Math.round(30 + player.stage * 15);
    applyShock(enemy, 3.5);
    applySlow(enemy, 2.2, 0.25);

    let currX = enemy.x;
    let currY = enemy.y;
    const hitSet = new Set<Enemy>([enemy]);
    hitFn(enemy, bonus, '#7dd3fc', 3, 'thunder');
    for (let j = 0; j < 3; j++) {
      let best: Enemy | null = null;
      let minD2 = 280 * 280;
      const idx = world.grid.queryCircle(currX, currY, 280, reactionIdxBuf);
      for (let k = 0; k < idx.length; k++) {
        const cand = world.enemies[idx[k]];
        if (!cand || cand.hp <= 0 || hitSet.has(cand)) continue;
        const d2 = (cand.x - currX) ** 2 + (cand.y - currY) ** 2;
        if (d2 < minD2) {
          minD2 = d2;
          best = cand;
        }
      }
      if (!best) break;
      hitSet.add(best);
      applySlow(best, 2.0, 0.35);
      hitFn(best, Math.round(bonus * 0.85), '#7dd3fc', 2, 'ice');
      const bolt = world.pools.bolt.acquire();
      fillSegments(bolt.pts, currX, currY, best.x, best.y, 26);
      bolt.branchPts.length = 0;
      bolt.targetX = best.x;
      bolt.targetY = best.y;
      bolt.hasTarget = true;
      bolt.color = '#7dd3fc';
      bolt.isEvolved = true;
      bolt.life = 0.24;
      bolt.maxLife = 0.24;
      world.bolts.push(bolt);
      currX = best.x;
      currY = best.y;
    }
    spawnFloatingLabel(world, enemy.x, enemy.y - enemy.radius - 12, '⚡超导!', '#38bdf8', 15);
    sfx.playReaction();
    return true;
  }

  // 3) 血 + 暗 → 血煞引爆
  const hasDarkBond = getGeneBondTier(player, 'dark') >= 1;
  if ((element === 'dark' && enemy.bleedTimer > 0) || (element === 'blood' && enemy.bleedTimer > 0 && hasDarkBond)) {
    enemy.reactionCd = 0.6;
    enemy.bleedTimer = 0;
    const radius = 110;
    const dmg = Math.round(28 + player.stage * 14);
    pushVisualZone(world, enemy.x, enemy.y, radius, '#f43f5e', 0.42, 'sonic_bagua');
    const idx = world.grid.queryCircle(enemy.x, enemy.y, radius, reactionIdxBuf);
    for (let k = 0; k < idx.length; k++) {
      const o = world.enemies[idx[k]];
      if (!o || o.hp <= 0) continue;
      const dx = o.x - enemy.x;
      const dy = o.y - enemy.y;
      if (dx * dx + dy * dy <= radius * radius) {
        hitFn(o, dmg, '#f43f5e', 7, 'blood');
      }
    }
    player.hp = Math.min(player.maxHp, player.hp + Math.max(2, Math.round(player.maxHp * 0.02)));
    spawnFloatingLabel(world, enemy.x, enemy.y - enemy.radius - 12, '🩸血爆!', '#f43f5e', 15);
    sfx.playReaction();
    return true;
  }

  return false;
}

// ---------------------------------------------------------------- 状态每帧推进与中毒亡语爆破

export function tickEnemyStatuses(
  world: World,
  enemy: Enemy,
  dt: number,
  dotHit: (target: Enemy, dmg: number, color: string) => void,
): void {
  if (enemy.reactionCd > 0) enemy.reactionCd = Math.max(0, enemy.reactionCd - dt);

  if (enemy.slowTimer > 0) {
    enemy.slowTimer -= dt;
    if (enemy.slowTimer <= 0) {
      enemy.slowTimer = 0;
      enemy.slowFactor = 1;
    }
  }
  if (enemy.shockTimer > 0) enemy.shockTimer = Math.max(0, enemy.shockTimer - dt);
  if (enemy.bleedTimer > 0) enemy.bleedTimer = Math.max(0, enemy.bleedTimer - dt);
  if (enemy.burnTimer > 0) {
    enemy.burnTimer -= dt;
    if (enemy.burnTimer <= 0) {
      enemy.burnTimer = 0;
      enemy.burnDmg = 0;
    }
  }
  if (enemy.poisonTimer > 0) {
    enemy.poisonTimer -= dt;
    if (enemy.poisonTimer <= 0) {
      enemy.poisonTimer = 0;
      enemy.poisonStacks = 0;
    }
  }

  if (enemy.burnTimer > 0 || enemy.poisonStacks > 0) {
    enemy.dotTickTimer -= dt;
    if (enemy.dotTickTimer <= 0) {
      enemy.dotTickTimer = 0.5;
      if (enemy.burnTimer > 0 && enemy.burnDmg > 0) {
        dotHit(enemy, Math.max(2, Math.round(enemy.burnDmg * 0.5)), '#fb923c');
      }
      if (enemy.poisonStacks > 0 && enemy.hp > 0) {
        const poisonDmg = Math.max(2, Math.round(enemy.poisonStacks * (4 + world.player.stage * 1.5)));
        dotHit(enemy, poisonDmg, '#a3e635');
      }
    }
  }
}

let poisonBurstDepth = 0;

/** 带毒敌人死亡时：若毒系羁绊 >= 1 或剧毒腺体已觉醒，则引发传染毒爆 */
export function triggerPoisonDeathBurst(
  world: World,
  enemy: Enemy,
  burstHit: (target: Enemy, dmg: number, color: string) => void,
): void {
  if (enemy.poisonStacks <= 0 || poisonBurstDepth >= 1) return;
  const player = world.player;
  const poisonTier = getGeneBondTier(player, 'poison');
  const venomEvo = player.organs.some((o) => o.id === 'venom' && o.evolved);
  if (poisonTier === 0 && !venomEvo) return;

  poisonBurstDepth++;
  try {
    const bloodSLv = getPassiveLevel(player, 'blood_s');
    const radius = (75 + poisonTier * 15 + (venomEvo ? 25 : 0)) * (1 + bloodSLv * 0.15);
    const dmg = Math.round((14 + enemy.poisonStacks * 8) * (1 + bloodSLv * 0.2));
    const spreadStacks = poisonTier >= 2 || venomEvo ? 2 : 1;
    pushVisualZone(world, enemy.x, enemy.y, radius * 0.65, '#a3e635', 0.35, 'poison_web');
    // 在敌人死亡循环内触发时 world.enemies 已被 splice，直接线性扫描避免过期网格下标
    for (let k = 0; k < world.enemies.length; k++) {
      const o = world.enemies[k];
      if (!o || o === enemy || o.hp <= 0) continue;
      const dx = o.x - enemy.x;
      const dy = o.y - enemy.y;
      if (dx * dx + dy * dy <= radius * radius) {
        applyPoison(o, spreadStacks, 4.0);
        burstHit(o, dmg, '#a3e635');
      }
    }
  } finally {
    poisonBurstDepth--;
  }
}
