// 统一伤害结算：暴击（通灵妖魂 + 冰霜碎冰）、生命汲取（嗜血獠牙）、击退（狂暴肌腱 + Boss 抗性）、
// 元素被动增伤、异常状态施加、九大基因羁绊与元素共鸣反应。

import { BALANCE } from '../config/balance';
import { sfx } from '../audio/sfx';
import { getPassiveLevel } from '../progression/genes';
import {
  applyBleed,
  applyBurn,
  applyPoison,
  applyShock,
  applySlow,
  bloodBerserkMult,
  darkExecuteRule,
  getGeneBondTier,
  getShockDmgMult,
  iceCritBonus,
  spawnFloatingLabel,
  tryTriggerElementalReaction,
} from './synergy';
import type { GeneId } from '../config/types';
import type { Enemy, World } from '../game/types';

export interface DamageOpts {
  element?: GeneId;
  isReaction?: boolean;
  isDot?: boolean;
  melee?: boolean;
}

export function dealDamage(
  world: World,
  enemy: Enemy,
  amount: number,
  color = '#fef08a',
  knockback = 3,
  opts?: DamageOpts,
): void {
  const player = world.player;
  const element = opts?.element;
  const isDot = opts?.isDot ?? false;
  const isReaction = opts?.isReaction ?? false;

  const spiritLv = getPassiveLevel(player, 'spirit');
  const coreLv = getPassiveLevel(player, 'core');
  const bloodSLv = getPassiveLevel(player, 'blood_s');
  const crystalLv = getPassiveLevel(player, 'crystal');
  const muscleLv = getPassiveLevel(player, 'muscle');

  const critChance = 0.08 + spiritLv * 0.08 + player.meta.critAdd + iceCritBonus(player, enemy);
  const isCrit = !isDot && Math.random() < critChance;

  // 被动与羁绊伤害乘区
  let elemMult = 1;
  if (element === 'fire') elemMult *= 1 + coreLv * 0.12;
  if (element === 'phantom') elemMult *= 1 + spiritLv * 0.18;
  if (element === 'poison' || isDot) elemMult *= 1 + bloodSLv * 0.2;

  const fireTier = getGeneBondTier(player, 'fire');
  if (element === 'fire' && enemy.burnTimer > 0 && fireTier > 0) {
    elemMult *= 1 + [0, 0.15, 0.25, 0.4][fireTier];
  }

  let dmgScale = player.dmgMult * bloodBerserkMult(player) * elemMult * getShockDmgMult(player, enemy);

  const darkRule = darkExecuteRule(player);
  if (enemy.isBoss && darkRule.bossBonus > 0 && enemy.hp / Math.max(1, enemy.maxHp) <= darkRule.threshold) {
    dmgScale *= 1 + darkRule.bossBonus;
  }

  let finalDmg = Math.max(1, Math.round(amount * dmgScale * (isCrit ? 1.85 : 1)));
  // 重甲/护盾：伤害减免（击退亦免疫）
  if (enemy.kbImmune && !enemy.isBoss) finalDmg = Math.round(finalDmg * BALANCE.armoredDamageMult);

  const wasAlive = enemy.hp > 0;
  enemy.hp -= finalDmg;
  enemy.hurtTimer = 0.12;

  // 归墟斩杀：非 Boss 低于阈值直接处决
  if (wasAlive && !enemy.isBoss && darkRule.threshold > 0 && enemy.hp > 0 && enemy.hp / Math.max(1, enemy.maxHp) <= darkRule.threshold) {
    enemy.hp = 0;
    spawnFloatingLabel(world, enemy.x, enemy.y - enemy.radius - 8, '💀斩杀!', '#c084fc', 14);
  }

  const fangLv = getPassiveLevel(player, 'fang');
  if (!isDot && fangLv > 0 && Math.random() < 0.2) {
    player.hp = Math.min(player.maxHp, player.hp + fangLv * 0.7);
  }

  // 幻影追击（幻系羁绊）：暴击概率追加幻影斩
  if (isCrit && !isReaction && !isDot && enemy.hp > 0 && player.phantomEchoCd <= 0) {
    const phantomTier = getGeneBondTier(player, 'phantom');
    const echoChance = [0, 0.25, 0.45, 0.7][phantomTier];
    const echoMult = [0, 0.4, 0.55, 0.75][phantomTier];
    if (echoChance > 0 && Math.random() < echoChance) {
      player.phantomEchoCd = 0.25;
      const echoDmg = Math.max(2, Math.round(finalDmg * echoMult));
      enemy.hp -= echoDmg;
      spawnFloatingLabel(world, enemy.x, enemy.y - enemy.radius - 10, `✦${echoDmg}`, '#f472b6', 13);
    }
  }

  // 先尝试元素共鸣反应（利用目标当前已有异常状态），再施加本次新状态
  if (element && !isReaction && !isDot && enemy.hp > 0) {
    tryTriggerElementalReaction(world, enemy, element, (target, rDmg, rColor, rKb, rElem) => {
      dealDamage(world, target, rDmg, rColor, rKb, { element: rElem, isReaction: true });
    });
  }

  // 根据技能元素属性与基因羁绊施加异常状态
  if (!isDot && enemy.hp > 0) {
    const iceTier = getGeneBondTier(player, 'ice');
    const thunderTier = getGeneBondTier(player, 'thunder');
    if (element === 'ice') {
      const slowFactor = Math.max(0.2, 0.65 - crystalLv * 0.09 - iceTier * 0.06);
      applySlow(enemy, 2.2 + crystalLv * 0.5, slowFactor);
    }
    if (element === 'fire' && (fireTier > 0 || isCrit)) {
      applyBurn(enemy, 3.0, 6 + fireTier * 6);
    }
    if (element === 'thunder') {
      applyShock(enemy, 3.5);
    } else if (!isReaction && thunderTier > 0 && Math.random() < [0, 0.2, 0.35, 0.5][thunderTier]) {
      applyShock(enemy, 2.8);
    }
    if (element === 'poison') {
      applyPoison(enemy, 1, 4.0);
    }
    if (element === 'blood' || element === 'dark') {
      applyBleed(enemy, 3.5);
    }
  }

  if (knockback !== 0) {
    const dx = enemy.x - player.x;
    const dy = enemy.y - player.y;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const kbBoost = knockback > 0 ? 1 + muscleLv * 0.2 : 1;
    const kb = knockback * kbBoost * (enemy.isBoss ? 0.15 : enemy.kbImmune ? 0 : 1);
    enemy.x += (dx / len) * kb;
    enemy.y += (dy / len) * kb;
  }

  if (!isDot) sfx.playHit();

  if (world.texts.length < BALANCE.floatingTextCap && (isCrit || (!isDot && Math.random() < 0.45))) {
    const t = world.pools.text.acquire();
    t.x = enemy.x + (Math.random() - 0.5) * 14;
    t.y = enemy.y - enemy.radius;
    t.text = isCrit ? `💥${finalDmg}` : `${finalDmg}`;
    t.color = isCrit ? '#fde047' : color;
    t.size = isCrit ? 16 : 12;
    t.life = 0.45;
    world.texts.push(t);
  }

  if (!isDot && world.particles.length < BALANCE.particleCap) {
    for (let i = 0; i < 2; i++) {
      const pa = Math.random() * Math.PI * 2;
      const spd = 2 + Math.random() * 3.5;
      const p = world.pools.particle.acquire();
      p.x = enemy.x;
      p.y = enemy.y;
      p.vx = Math.cos(pa) * spd;
      p.vy = Math.sin(pa) * spd;
      p.r = 2 + Math.random() * 2.5;
      p.color = color;
      p.life = 0.28;
      p.maxLife = 0.28;
      world.particles.push(p);
    }
  }
}
