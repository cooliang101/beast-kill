// 本命神通（37 种真身差异化机制）与血脉冲刺元素爆发（D）。

import { getPassiveLevel } from '../progression/genes';
import {
  hitCircle,
  spawnAbyssTentacles,
  spawnClawSlash,
  spawnGroundZone,
  spawnLaserBeam,
  spawnLightningChain,
  spawnMeteorStrike,
  spawnProjectile,
} from './effects';
import { applySlow, spawnFloatingLabel } from './synergy';
import type { GeneId } from '../config/types';
import type { World } from '../game/types';

function spawnTornado(world: World, x: number, y: number, angle: number, speed: number, r: number, color: string, dmg: number, element: GeneId): void {
  const tor = world.pools.tornado.acquire();
  tor.x = x;
  tor.y = y;
  tor.vx = Math.cos(angle) * speed;
  tor.vy = Math.sin(angle) * speed;
  tor.r = r;
  tor.color = color;
  tor.dmg = dmg;
  tor.life = 2.6;
  tor.tickTimer = 0;
  tor.phase = Math.random() * 6;
  tor.element = element;
  tor.infused = null;
  world.tornadoes.push(tor);
}

function castRadialProjectiles(
  world: World,
  num: number,
  color: string,
  dmg: number,
  style: 'ice_sword' | 'wind_shuriken' | 'soul_wisp',
  element: GeneId,
  homing = false,
  offset = 0,
): void {
  const player = world.player;
  const pierce = 2 + getPassiveLevel(player, 'crystal');
  for (let i = 0; i < num; i++) {
    const a = (i * Math.PI * 2) / num + offset;
    spawnProjectile(world, {
      x: player.x,
      y: player.y,
      vx: Math.cos(a) * 7.6,
      vy: Math.sin(a) * 7.6,
      r: 9 + player.stage,
      color,
      dmg,
      pierce,
      style,
      homing,
      hasTrail: homing,
      rot: a,
      life: 1.9,
      element,
    });
  }
}

export function triggerFormInnateSkill(world: World, areaMult: number): void {
  const player = world.player;
  const f = player.form;
  player.formCycle++;
  const stageDmg = 22 * Math.pow(1.65, player.stage - 1);
  const nearest = world.grid.nearest(player.x, player.y, 900);
  const aim = nearest ? Math.atan2(nearest.y - player.y, nearest.x - player.x) : player.angle;
  const tx = nearest ? nearest.x : player.x + Math.cos(aim) * 140;
  const ty = nearest ? nearest.y : player.y + Math.sin(aim) * 140;

  switch (f.id) {
    // ---- 一阶 ----
    case 'chaos_cub':
      for (const off of [-0.28, 0, 0.28]) {
        spawnClawSlash(world, player.x + Math.cos(aim + off) * 24, player.y + Math.sin(aim + off) * 24, aim + off, 78 * areaMult, f.secondary, stageDmg * 0.72, false, 'dark');
      }
      return;

    // ---- 二阶 ----
    case 'gale_wolf':
      spawnClawSlash(world, player.x, player.y, aim, 118 * areaMult, f.secondary, stageDmg, false, 'wind');
      spawnTornado(world, player.x, player.y, aim, 4.2, 46 * areaMult, f.secondary, stageDmg * 0.45, 'wind');
      return;

    case 'magma_drake':
      spawnMeteorStrike(world, tx, ty, 95 * areaMult, f.secondary, stageDmg, false, 'fire');
      spawnGroundZone(world, tx, ty, 82 * areaMult, '#fb923c', stageDmg * 0.35, 2.6, 'magma_crater', aim, 0.2, 'fire');
      return;

    case 'abyss_spider':
      spawnGroundZone(world, tx, ty, 108 * areaMult, '#a3e635', stageDmg * 0.4, 3.2, 'poison_web', aim, 0.2, 'poison');
      spawnAbyssTentacles(world, tx, ty, 4, 84 * areaMult, f.secondary, stageDmg * 0.6, false, 'poison');
      return;

    case 'frost_fox':
      castRadialProjectiles(world, 6, f.secondary, stageDmg * 0.75, 'ice_sword', 'ice', false, aim);
      spawnGroundZone(world, player.x, player.y, 105 * areaMult, '#7dd3fc', stageDmg * 0.35, 1.8, 'ice_sigil', aim, 0.25, 'ice');
      return;

    case 'berserk_bear':
      spawnGroundZone(world, player.x, player.y, 130 * areaMult, '#fbbf24', 0, 0.5, 'rock_spikes', aim, 99);
      hitCircle(world, player.x, player.y, 130 * areaMult, stageDmg * 1.15, f.secondary, 16, { addEnemyRadius: true, element: 'rock' });
      player.hp = Math.min(player.maxHp, player.hp + Math.round(player.maxHp * 0.03));
      return;

    case 'thunder_eel':
      spawnLightningChain(world, player.x, player.y, 6, stageDmg * 0.95, f.secondary, false, 'thunder');
      return;

    case 'bastion_turtle':
      spawnGroundZone(world, player.x, player.y, 125 * areaMult, '#d6d3d1', 0, 0.55, 'rock_spikes', world.time, 99);
      hitCircle(world, player.x, player.y, 125 * areaMult, stageDmg, '#38bdf8', 14, { addEnemyRadius: true, element: 'ice' });
      return;

    case 'vampire_bat':
      spawnGroundZone(world, player.x, player.y, 128 * areaMult, '#f43f5e', 0, 0.45, 'sonic_bagua', world.time, 99);
      hitCircle(world, player.x, player.y, 128 * areaMult, stageDmg, '#f43f5e', 6, { addEnemyRadius: true, element: 'blood' });
      player.hp = Math.min(player.maxHp, player.hp + Math.round(player.maxHp * 0.035));
      return;

    case 'phantom_cat':
      spawnClawSlash(world, player.x, player.y, aim, 110 * areaMult, f.secondary, stageDmg, false, 'phantom');
      spawnLaserBeam(world, player.x, player.y, aim, 320, 9, '#f472b6', stageDmg * 0.9, false, 'phantom');
      return;

    // ---- 三阶 ----
    case 'thunder_roc':
      spawnLightningChain(world, player.x, player.y, 9, stageDmg * 1.05, '#facc15', true, 'thunder');
      return;

    case 'qiongqi_beast':
      spawnClawSlash(world, player.x, player.y, aim, 155 * areaMult, '#f43f5e', stageDmg * 1.15, true, 'blood');
      castRadialProjectiles(world, 6, '#34d399', stageDmg * 0.75, 'wind_shuriken', 'wind', false, aim);
      player.hp = Math.min(player.maxHp, player.hp + Math.round(player.maxHp * 0.03));
      return;

    case 'yamata_serpent':
      castRadialProjectiles(world, 6, '#a3e635', stageDmg * 0.7, 'soul_wisp', 'poison', true, aim);
      spawnGroundZone(world, tx, ty, 120 * areaMult, '#84cc16', stageDmg * 0.4, 3.0, 'poison_web', aim, 0.2, 'poison');
      return;

    case 'bifang_bird':
      spawnMeteorStrike(world, tx, ty, 115 * areaMult, '#fb923c', stageDmg * 1.15, true, 'fire');
      spawnTornado(world, player.x, player.y, aim, 4.0, 56 * areaMult, '#fb923c', stageDmg * 0.55, 'fire');
      return;

    case 'bingyi_deity':
      spawnGroundZone(world, player.x, player.y, 155 * areaMult, '#38bdf8', stageDmg * 0.48, 2.4, 'ice_sigil', world.time, 0.2, 'ice');
      castRadialProjectiles(world, 8, '#7dd3fc', stageDmg * 0.8, 'ice_sword', 'ice', false, world.time);
      return;

    case 'kuiniu_beast':
      spawnGroundZone(world, player.x, player.y, 165 * areaMult, '#facc15', 0, 0.5, 'sonic_bagua', world.time, 99);
      hitCircle(world, player.x, player.y, 165 * areaMult, stageDmg, '#facc15', 14, { addEnemyRadius: true, element: 'rock' });
      spawnLightningChain(world, player.x, player.y, 7, stageDmg, '#fde047', true, 'thunder');
      return;

    case 'xiangliu_hydra':
      spawnAbyssTentacles(world, tx, ty, 8, 125 * areaMult, '#a3e635', stageDmg * 1.05, true, 'poison');
      spawnGroundZone(world, tx, ty, 118 * areaMult, '#84cc16', stageDmg * 0.42, 2.8, 'poison_web', aim, 0.2, 'poison');
      return;

    case 'golden_hou':
      spawnGroundZone(world, player.x, player.y, 145 * areaMult, '#fbbf24', 0, 0.45, 'sonic_bagua', world.time, 99);
      hitCircle(world, player.x, player.y, 145 * areaMult, stageDmg, '#fb923c', 12, { addEnemyRadius: true, element: 'fire' });
      spawnMeteorStrike(world, tx, ty, 110 * areaMult, '#fde047', stageDmg * 1.1, true, 'fire');
      return;

    case 'ninetail_fox':
      castRadialProjectiles(world, 7, '#f472b6', stageDmg * 0.72, 'soul_wisp', 'phantom', true, world.time);
      spawnLaserBeam(world, player.x, player.y, aim, 450, 12, '#f472b6', stageDmg * 1.1, true, 'phantom');
      return;

    // ---- 四阶 ----
    case 'kunpeng_myth':
      spawnGroundZone(world, tx, ty, 145 * areaMult, '#c084fc', stageDmg * 0.4, 2.5, 'blackhole', 0, 0.2, 'dark');
      spawnAbyssTentacles(world, tx, ty, 8, 130 * areaMult, '#34d399', stageDmg, true, 'dark');
      return;

    case 'yinglong_dragon':
      spawnMeteorStrike(world, tx, ty, 125 * areaMult, '#fde047', stageDmg * 1.15, true, 'fire');
      spawnLightningChain(world, player.x, player.y, 9, stageDmg * 1.0, '#facc15', true, 'thunder');
      return;

    case 'taotie_fiend':
      spawnGroundZone(world, tx, ty, 140 * areaMult, '#9333ea', stageDmg * 0.38, 2.2, 'blackhole', 0, 0.2, 'dark');
      spawnClawSlash(world, player.x, player.y, aim, 175 * areaMult, '#f43f5e', stageDmg * 1.25, true, 'blood');
      return;

    case 'zhurong_fire':
      for (let i = 0; i < 3; i++) {
        spawnMeteorStrike(world, tx + (i - 1) * 75, ty + (i % 2 ? -40 : 40), 115 * areaMult, '#fb923c', stageDmg * 0.9, true, 'fire');
      }
      return;

    case 'gonggong_water':
      castRadialProjectiles(world, 10, '#38bdf8', stageDmg * 0.85, 'ice_sword', 'ice', false, world.time);
      spawnGroundZone(world, tx, ty, 140 * areaMult, '#a3e635', stageDmg * 0.45, 2.8, 'poison_web', aim, 0.2, 'poison');
      return;

    case 'qilin_sage':
      spawnGroundZone(world, player.x, player.y, 165 * areaMult, '#fbbf24', 0, 0.55, 'rock_spikes', world.time, 99);
      hitCircle(world, player.x, player.y, 165 * areaMult, stageDmg, '#fbbf24', 15, { addEnemyRadius: true, element: 'rock' });
      spawnLightningChain(world, player.x, player.y, 8, stageDmg, '#facc15', true, 'thunder');
      player.hp = Math.min(player.maxHp, player.hp + Math.round(player.maxHp * 0.03));
      return;

    case 'baihu_slayer':
      spawnClawSlash(world, player.x, player.y, aim, 185 * areaMult, '#f43f5e', stageDmg * 1.2, true, 'blood');
      spawnTornado(world, player.x, player.y, aim, 4.3, 66 * areaMult, '#34d399', stageDmg * 0.6, 'wind');
      return;

    case 'xuanwu_saint':
      spawnGroundZone(world, player.x, player.y, 165 * areaMult, '#38bdf8', stageDmg * 0.48, 2.3, 'ice_sigil', world.time, 0.2, 'ice');
      spawnGroundZone(world, player.x, player.y, 150 * areaMult, '#d6d3d1', 0, 0.55, 'rock_spikes', world.time, 99);
      hitCircle(world, player.x, player.y, 150 * areaMult, stageDmg, '#d6d3d1', 16, { addEnemyRadius: true, element: 'rock' });
      return;

    case 'zhuque_phoenix':
      spawnMeteorStrike(world, tx - 45, ty, 118 * areaMult, '#f43f5e', stageDmg * 1.05, true, 'fire');
      spawnMeteorStrike(world, tx + 45, ty, 118 * areaMult, '#fb923c', stageDmg * 1.05, true, 'fire');
      spawnLaserBeam(world, player.x, player.y, aim, 500, 14, '#fb923c', stageDmg * 0.9, true, 'phantom');
      player.hp = Math.min(player.maxHp, player.hp + Math.round(player.maxHp * 0.04));
      return;

    // ---- 五阶创世真身 ----
    case 'pangu_titan':
      spawnLaserBeam(world, player.x, player.y, aim, 620, 22, '#fde047', stageDmg * 1.35, true, 'rock');
      spawnGroundZone(world, player.x, player.y, 185 * areaMult, '#fbbf24', 0, 0.6, 'rock_spikes', world.time, 99);
      hitCircle(world, player.x, player.y, 185 * areaMult, stageDmg * 1.1, '#fde047', 18, { addEnemyRadius: true, element: 'blood' });
      spawnLightningChain(world, player.x, player.y, 8, stageDmg * 0.9, '#facc15', true, 'thunder');
      return;

    case 'zhulong_creator':
      if (player.formCycle % 2 === 1) {
        spawnFloatingLabel(world, player.x, player.y - player.radius - 14, '☀️昼炎', '#fb923c', 13);
        for (let i = 0; i < 3; i++) {
          spawnMeteorStrike(world, tx + (i - 1) * 90, ty + ((i % 2) - 0.5) * 60, 130 * areaMult, '#fb923c', stageDmg * 1.1, true, 'fire');
        }
      } else {
        spawnFloatingLabel(world, player.x, player.y - player.radius - 14, '🌙夜寒', '#38bdf8', 13);
        spawnGroundZone(world, player.x, player.y, 185 * areaMult, '#38bdf8', stageDmg * 0.55, 2.5, 'ice_sigil', world.time, 0.2, 'ice');
        castRadialProjectiles(world, 10, '#7dd3fc', stageDmg * 0.9, 'ice_sword', 'ice', false, world.time);
      }
      return;

    case 'chaos_fiend':
      spawnGroundZone(world, tx, ty, 165 * areaMult, '#c084fc', stageDmg * 0.45, 2.6, 'blackhole', 0, 0.2, 'dark');
      spawnAbyssTentacles(world, tx, ty, 10, 145 * areaMult, '#a855f7', stageDmg * 1.1, true, 'poison');
      spawnLaserBeam(world, player.x, player.y, aim, 560, 16, '#f472b6', stageDmg, true, 'phantom');
      return;

    case 'nuwa_saint':
      for (let i = 0; i < 2; i++) {
        spawnMeteorStrike(world, tx + (i === 0 ? -55 : 55), ty, 125 * areaMult, i === 0 ? '#f472b6' : '#34d399', stageDmg * 1.05, true, 'fire');
      }
      spawnTornado(world, player.x, player.y, aim, 4.2, 72 * areaMult, '#34d399', stageDmg * 0.7, 'wind');
      player.hp = Math.min(player.maxHp, player.hp + Math.round(player.maxHp * 0.05));
      return;

    case 'dijun_emperor':
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + world.time * 0.5;
        spawnMeteorStrike(world, tx + Math.cos(a) * 85, ty + Math.sin(a) * 85, 118 * areaMult, '#fde047', stageDmg * 0.95, true, 'fire');
      }
      spawnLightningChain(world, player.x, player.y, 10, stageDmg * 0.9, '#facc15', true, 'thunder');
      return;

    case 'donghuang_taiyi':
      for (const mult of [0.7, 1.1]) {
        const r = 185 * areaMult * mult;
        spawnGroundZone(world, player.x, player.y, r, '#fde047', 0, 0.48, 'sonic_bagua', world.time + mult, 99);
        hitCircle(world, player.x, player.y, r, stageDmg * 0.85, '#fde047', 12, { addEnemyRadius: true, element: 'thunder' });
      }
      spawnLaserBeam(world, player.x, player.y, aim + 0.15, 580, 15, '#c084fc', stageDmg * 0.95, true, 'dark');
      spawnLaserBeam(world, player.x, player.y, aim - 0.15, 580, 15, '#f472b6', stageDmg * 0.95, true, 'phantom');
      return;

    case 'zulong_ancestor':
      castRadialProjectiles(world, 10, '#38bdf8', stageDmg * 0.88, 'ice_sword', 'ice', false, world.time);
      spawnLightningChain(world, player.x, player.y, 10, stageDmg * 1.05, '#c084fc', true, 'thunder');
      return;

    case 'yuanfeng_immortal':
      spawnMeteorStrike(world, tx, ty, 130 * areaMult, '#fb923c', stageDmg * 1.15, true, 'fire');
      spawnTornado(world, player.x, player.y, aim, 4.4, 70 * areaMult, '#f43f5e', stageDmg * 0.65, 'wind');
      castRadialProjectiles(world, 5, '#fde047', stageDmg * 0.78, 'soul_wisp', 'phantom', true, aim);
      player.hp = Math.min(player.maxHp, player.hp + Math.round(player.maxHp * 0.04));
      return;

    case 'shiqilin_sovereign':
      spawnGroundZone(world, player.x, player.y, 185 * areaMult, '#fbbf24', 0, 0.55, 'rock_spikes', world.time, 99);
      hitCircle(world, player.x, player.y, 185 * areaMult, stageDmg * 1.05, '#fbbf24', 16, { addEnemyRadius: true, element: 'rock' });
      spawnClawSlash(world, player.x, player.y, aim, 185 * areaMult, '#f43f5e', stageDmg * 1.1, true, 'blood');
      spawnGroundZone(world, tx, ty, 135 * areaMult, '#a3e635', stageDmg * 0.5, 2.8, 'poison_web', aim, 0.2, 'poison');
      return;

    default:
      spawnClawSlash(world, player.x, player.y, aim, (85 + player.stage * 22) * areaMult, f.secondary, stageDmg, player.stage >= 4, f.tags[0] ?? 'blood');
  }
}

/** 血脉冲刺触发的元素爆发（依据当前真身主基因决定爆发类型） */
export function triggerDashEffect(world: World): void {
  const player = world.player;
  const f = player.form;
  const primary: GeneId = f.tags[0] ?? 'blood';
  const dmg = 26 * Math.pow(1.45, player.stage - 1);
  const angle = Math.atan2(player.dashDirY, player.dashDirX);

  switch (primary) {
    case 'fire':
      spawnGroundZone(world, player.x, player.y, 92, '#fb923c', dmg * 0.5, 2.4, 'magma_crater', angle, 0.2, 'fire');
      hitCircle(world, player.x, player.y, 100, dmg, '#fb923c', 10, { addEnemyRadius: true, element: 'fire' });
      break;
    case 'ice':
      spawnGroundZone(world, player.x, player.y, 115, '#38bdf8', dmg * 0.4, 2.0, 'ice_sigil', angle, 0.25, 'ice');
      hitCircle(world, player.x, player.y, 115, dmg, '#7dd3fc', 8, { addEnemyRadius: true, element: 'ice' });
      break;
    case 'thunder':
      spawnLightningChain(world, player.x, player.y, 4 + player.stage, dmg * 1.05, '#facc15', player.stage >= 3, 'thunder');
      break;
    case 'poison':
      spawnGroundZone(world, player.x, player.y, 100, '#a3e635', dmg * 0.45, 2.8, 'poison_web', angle, 0.2, 'poison');
      break;
    case 'wind':
      spawnTornado(world, player.x, player.y, angle, 4.4, 56, '#34d399', dmg * 0.65, 'wind');
      break;
    case 'rock':
      spawnGroundZone(world, player.x, player.y, 125, '#fbbf24', 0, 0.5, 'rock_spikes', angle, 99);
      hitCircle(world, player.x, player.y, 125, dmg * 1.1, '#d6d3d1', 18, { addEnemyRadius: true, element: 'rock' });
      break;
    case 'phantom':
      castRadialProjectiles(world, 4 + player.stage, '#f472b6', dmg * 0.75, 'soul_wisp', 'phantom', true, angle);
      break;
    case 'dark':
      spawnAbyssTentacles(world, player.x, player.y, 5 + player.stage, 105, '#c084fc', dmg, true, 'dark');
      break;
    case 'blood':
    default:
      spawnClawSlash(world, player.x + Math.cos(angle) * 32, player.y + Math.sin(angle) * 32, angle, 125, '#f43f5e', dmg * 1.15, true, 'blood');
      break;
  }

  // 冰系形态冲刺额外寒霜震慑周围贴脸怪
  if (primary === 'ice') {
    const idx = world.grid.queryCircle(player.x, player.y, 95);
    for (let k = 0; k < idx.length; k++) {
      const e = world.enemies[idx[k]];
      if (e && e.hp > 0) applySlow(e, 2.0, 0.4);
    }
  }
}
