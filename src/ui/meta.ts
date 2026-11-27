// 局外成长 UI（P2）：吞噬祭坛（解锁树）、开局准备（择器降世 + 血脉祝福）、
// 胜负统一结算、随机事件横幅。
//
// 数值与存档规则全在 src/meta/save.ts；本文件只做渲染与交互。

import { BALANCE } from '../config/balance';
import { GENE_TAGS } from '../config/genes';
import { ACTIVE_ORGANS } from '../config/organs';
import { clearAndAppend, h } from './dom';
import { createOrganSvg } from './icons';
import { showHint } from './modals';
import { drawEndPreview } from './previews';
import {
  BLOODLINE_UNLOCK_COST,
  ORGAN_UNLOCK_COST,
  STAT_NODES,
  UNLOCKABLE_ORGANS,
  difficultyName,
  nodeCost,
  persistMeta,
} from '../meta/save';
import type { Game } from '../game/game';
import type { GeneId } from '../config/types';

function byId(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`缺少 DOM 节点 #${id}`);
  return el;
}

function byIdOpt(id: string): HTMLElement | null {
  const el = document.getElementById(id);
  if (!el) console.warn(`[UI] 缺少 DOM 节点 #${id}（若浏览器缓存了旧页面，请 Ctrl+Shift+R 强制刷新）`);
  return el;
}

function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- 事件横幅

let eventTimer = 0;

/** 随机事件 / 精英播报横幅（自动消失） */
export function showEventBanner(label: string, color: string): void {
  const el = byIdOpt('eventBanner');
  if (!el) return;
  el.textContent = label;
  el.style.borderColor = color;
  el.style.color = color;
  el.classList.remove('hidden');
  window.clearTimeout(eventTimer);
  eventTimer = window.setTimeout(() => el.classList.add('hidden'), 2800);
}

// ---------------------------------------------------------------- 吞噬祭坛

let metaReturn: (() => void) | null = null;

export function openMetaModal(game: Game, returnTo?: () => void): void {
  metaReturn = returnTo ?? null;
  renderMetaModal(game);
  byIdOrNull('metaModal')?.classList.remove('hidden');
}

function byIdOrNull(id: string): HTMLElement | null {
  return document.getElementById(id);
}

export function closeMetaModal(): void {
  byIdOrNull('metaModal')?.classList.add('hidden');
  const ret = metaReturn;
  metaReturn = null;
  ret?.();
}

function renderMetaModal(game: Game): void {
  const host = byIdOpt('metaContent');
  if (!host) return;
  const m = game.meta;

  byId('metaEssence').textContent = `💠 ${m.essence.toLocaleString()}`;
  byId('metaSummary').textContent =
    `累计精华 ${m.totalEarned.toLocaleString()} · 通关 ${m.clears} 次 · 最长存活 ${fmtTime(m.bestTime)} · 当前选择难度：${difficultyName(m.selectedDifficulty)}`;

  // ---- 难度层级（通关自动解锁；点击切换当前选择，解锁不会自动上调） ----
  const diffCards = BALANCE.difficultyNames.map((name, i) => {
    const tier = i + 1;
    const unlocked = tier <= m.difficulty;
    const cleared = m.clearedTiers.includes(tier);
    const selected = m.selectedDifficulty === tier;
    const cls = selected
      ? 'border-amber-400 bg-amber-500/15 text-amber-100'
      : cleared
        ? 'border-emerald-400/60 bg-emerald-950/40 text-emerald-200'
        : unlocked
          ? 'border-slate-500/60 bg-slate-900/90 text-slate-200 hover:border-amber-400/60'
          : 'border-slate-700/50 bg-slate-950/60 text-slate-500';
    const tag = selected ? '当前' : cleared ? '已通关' : unlocked ? '可挑战' : `通关「${difficultyName(tier - 1)}」后解锁`;
    const icon = selected ? '▶' : cleared ? '✅' : unlocked ? '⚔️' : '🔒';
    const inner = [
      h('div', 'font-bold mb-0.5', `${icon} ${name}${selected ? ' · 当前' : ''}`),
      h(
        'div',
        'text-[11px] text-slate-400',
        `敌人强度 ×${BALANCE.difficultyEnemyHpMult[i]} · 精华收益 ×${BALANCE.difficultyEssenceMult[i]}`,
      ),
      h('div', 'text-[11px] mt-0.5', tag),
    ];

    if (unlocked) {
      return h(
        'button',
        {
          className: `text-left rounded-none border ${cls} p-2.5 cursor-pointer transition`,
          dataset: { selectDiff: String(tier) },
          onClick: () => {
            if (tier > game.meta.difficulty) return;
            game.meta.selectedDifficulty = tier;
            persistMeta(game.meta);
            renderMetaModal(game);
          },
        },
        ...inner,
      );
    }
    return h('div', `rounded-none border ${cls} p-2.5`, ...inner);
  });

  // ---- 血脉祝福 ----
  const bloodlineCards = Object.values(GENE_TAGS).map((gt) => {
    const owned = m.unlockedBloodlines.includes(gt.id);
    return h(
      'button',
      {
        className: 'rounded-none border px-3 py-2 text-sm font-bold cursor-pointer transition',
        dataset: { buyBloodline: gt.id },
        style: {
          background: owned ? gt.bg : 'rgba(15,23,42,0.85)',
          color: gt.color,
          borderColor: owned ? gt.color : `${gt.color}55`,
        },
        onClick: () => buyBloodline(game, gt.id),
      },
      `${gt.name} 血脉`,
      h(
        'span',
        `block text-[10px] font-normal ${owned ? 'text-slate-200' : 'text-amber-300'}`,
        owned ? '已解锁 · 开局可选' : `💠 ${BLOODLINE_UNLOCK_COST}`,
      ),
    );
  });

  // ---- 起始器官 ----
  const organIds = ['claw', ...UNLOCKABLE_ORGANS];
  const organCards: HTMLElement[] = [];
  for (const id of organIds) {
    const def = ACTIVE_ORGANS.find((o) => o.id === id);
    if (!def) continue;
    const owned = m.unlockedOrgans.includes(id);
    const cls = owned
      ? 'border-amber-400/60 bg-slate-900/90'
      : 'border-slate-700/50 bg-slate-950/60 opacity-80 hover:border-amber-400/50';
    organCards.push(
      h(
        'button',
        {
          className: `rounded-none border ${cls} p-2.5 flex items-center gap-2.5 text-left cursor-pointer transition`,
          dataset: { buyOrgan: id },
          onClick: () => buyOrgan(game, id),
        },
        h(
          'span',
          'w-9 h-9 rounded-none bg-slate-950 border border-amber-500/30 p-1.5 shrink-0',
          createOrganSvg(def.id, def.color),
        ),
        h(
          'span',
          'min-w-0',
          h('span', 'block text-sm font-bold text-amber-100 truncate', def.name),
          h(
            'span',
            `block text-[10px] ${owned ? 'text-emerald-300' : 'text-amber-300'}`,
            owned ? '已解锁' : `💠 ${ORGAN_UNLOCK_COST} 解锁为起始器官`,
          ),
        ),
      ),
    );
  }

  // ---- 属性节点 ----
  const nodeCards = STAT_NODES.map((def) => {
    const lv = m.nodes[def.id] ?? 0;
    const maxed = lv >= def.max;
    const cost = nodeCost(def, lv);
    const dots = Array.from({ length: def.max }, (_, i) => (i < lv ? '●' : '○')).join('');
    const btn = maxed
      ? h('span', 'text-[11px] text-emerald-300 font-bold', '已满级')
      : h(
          'button',
          {
            className: 'text-[11px] font-bold px-2 py-1 rounded-none border border-amber-400/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/30 cursor-pointer',
            dataset: { buyNode: def.id },
            onClick: () => buyNode(game, def.id),
          },
          `升级 💠 ${cost}`,
        );
    return h(
      'div',
      'rounded-none border border-slate-700/50 bg-slate-900/90 p-2.5 flex items-center justify-between gap-3',
      h(
        'div',
        'min-w-0',
        h(
          'div',
          'text-sm font-bold text-slate-100',
          `${def.name} `,
          h('span', 'text-amber-300 text-[11px] tracking-widest', dots),
        ),
        h('div', 'text-[11px] text-slate-400', def.desc),
      ),
      btn,
    );
  });

  clearAndAppend(
    host,
    h(
      'div',
      null,
      h('div', 'text-xs font-bold text-amber-300 mb-2', '🏔 难度层级（通关上一层即解锁，精华收益随难度提高）'),
      h('div', 'grid grid-cols-2 md:grid-cols-4 gap-3', ...diffCards),
    ),
    h(
      'div',
      null,
      h(
        'div',
        'text-xs font-bold text-purple-300 mb-2',
        `🩸 血脉祝福（开局给对应基因亲和 +${BALANCE.bloodlineBonus}，引导 9 选 3 的进化方向）`,
      ),
      h('div', 'grid grid-cols-3 md:grid-cols-5 gap-2', ...bloodlineCards),
    ),
    h(
      'div',
      null,
      h('div', 'text-xs font-bold text-amber-300 mb-2', '⚔️ 起始器官（开局即拥有的主动器官，改变整局构筑起点）'),
      h('div', 'grid grid-cols-2 md:grid-cols-3 gap-2.5', ...organCards),
    ),
    h(
      'div',
      null,
      h('div', 'text-xs font-bold text-emerald-300 mb-2', '🌱 属性节点（小幅、有上限的永久强化）'),
      h('div', 'grid grid-cols-1 md:grid-cols-2 gap-2.5', ...nodeCards),
    ),
  );
}

function spend(game: Game, cost: number): boolean {
  if (game.meta.essence < cost) {
    showHint('精华不足 · 多吞噬几局再来');
    return false;
  }
  game.meta.essence -= cost;
  return true;
}

function buyNode(game: Game, id: string): void {
  const def = STAT_NODES.find((n) => n.id === id);
  if (!def) return;
  const lv = game.meta.nodes[id] ?? 0;
  if (lv >= def.max) return;
  if (!spend(game, nodeCost(def, lv))) return;
  game.meta.nodes[id] = lv + 1;
  persistMeta(game.meta);
  renderMetaModal(game);
}

function buyOrgan(game: Game, id: string): void {
  if (game.meta.unlockedOrgans.includes(id)) return;
  if (!UNLOCKABLE_ORGANS.includes(id)) return;
  if (!spend(game, ORGAN_UNLOCK_COST)) return;
  game.meta.unlockedOrgans.push(id);
  persistMeta(game.meta);
  renderMetaModal(game);
}

function buyBloodline(game: Game, tag: GeneId): void {
  if (game.meta.unlockedBloodlines.includes(tag)) return;
  if (!spend(game, BLOODLINE_UNLOCK_COST)) return;
  game.meta.unlockedBloodlines.push(tag);
  persistMeta(game.meta);
  renderMetaModal(game);
}

// ---------------------------------------------------------------- 开局准备

let prepOrgan = 'claw';
let prepBloodline: GeneId | null = null;

export function openRunPrep(game: Game, onConfirm: (organId: string, bloodline: GeneId | null) => void): void {
  const unlocked = game.meta.unlockedOrgans;
  prepOrgan = unlocked.includes(prepOrgan) ? prepOrgan : (unlocked[0] ?? 'claw');
  if (prepBloodline && !game.meta.unlockedBloodlines.includes(prepBloodline)) prepBloodline = null;
  renderRunPrep(game, onConfirm);
  byIdOrNull('runPrepModal')?.classList.remove('hidden');
}

export function closeRunPrep(): void {
  byIdOrNull('runPrepModal')?.classList.add('hidden');
}

function renderRunPrep(game: Game, onConfirm: (organId: string, bloodline: GeneId | null) => void): void {
  const m = game.meta;
  const organHost = byIdOpt('prepOrgans');
  const bloodHost = byIdOpt('prepBloodlines');
  const summary = byIdOpt('prepSummary');
  if (!organHost || !bloodHost || !summary) return;

  const mult = BALANCE.difficultyEssenceMult[Math.min(m.selectedDifficulty, BALANCE.maxDifficulty) - 1];
  clearAndAppend(
    summary,
    h(
      'div',
      'flex flex-wrap items-center justify-center gap-2',
      h(
        'span',
        'badge-nowrap px-2.5 py-1 rounded-none bg-slate-900/90 border border-amber-500/35 text-[11px] text-slate-200',
        '难度：',
        h('b', 'text-amber-300', `${difficultyName(m.selectedDifficulty)} · 精华 ×${mult}`),
      ),
      h(
        'span',
        'badge-nowrap px-2.5 py-1 rounded-none bg-slate-900/90 border border-emerald-500/35 text-[11px] text-slate-200',
        `通关：击败 ${BALANCE.victoryBosses} 霸主 或存活 ${Math.round(BALANCE.victoryTime / 60)} 分钟`,
      ),
      h(
        'span',
        'badge-nowrap px-2.5 py-1 rounded-none bg-slate-900/90 border border-purple-400/35 text-[11px] text-purple-200',
        '局外属性节点已生效',
      ),
    ),
  );

  const organsHint = document.getElementById('prepOrgansHint');
  if (organsHint) {
    const totalOrgans = 1 + UNLOCKABLE_ORGANS.length;
    organsHint.textContent = m.unlockedOrgans.length < totalOrgans
      ? `${m.unlockedOrgans.length}/${totalOrgans}（更多可在吞噬祭坛解锁）`
      : `${m.unlockedOrgans.length}/${totalOrgans} 已全解锁`;
  }
  const bloodHint = document.getElementById('prepBloodlinesHint');
  if (bloodHint) {
    const totalBlood = Object.keys(GENE_TAGS).length;
    bloodHint.textContent = m.unlockedBloodlines.length < totalBlood
      ? `${m.unlockedBloodlines.length}/${totalBlood}（更多可在吞噬祭坛解锁）`
      : `${m.unlockedBloodlines.length}/${totalBlood} 已全解锁`;
  }

  const organBtns: HTMLElement[] = [];
  for (const id of m.unlockedOrgans) {
    const def = ACTIVE_ORGANS.find((o) => o.id === id);
    if (!def) continue;
    const active = id === prepOrgan;
    organBtns.push(
      h(
        'button',
        {
          className: `rounded-none border ${active ? 'border-amber-400 bg-amber-500/15' : 'border-slate-700/50 bg-slate-900/80 hover:border-amber-400/60'} p-3 flex items-center gap-2.5 text-left cursor-pointer transition`,
          dataset: { prepOrgan: id },
          onClick: () => {
            prepOrgan = id;
            renderRunPrep(game, onConfirm);
          },
        },
        h(
          'span',
          'w-9 h-9 rounded-none bg-slate-950 border border-amber-500/30 p-1.5 shrink-0',
          createOrganSvg(def.id, def.color),
        ),
        h(
          'span',
          'min-w-0',
          h('span', 'block text-sm font-bold text-amber-100 truncate', def.name),
          h('span', 'block text-[10px] text-slate-400 leading-snug', `${def.desc.slice(0, 18)}…`),
        ),
        active ? h('span', 'badge-nowrap text-[10px] font-bold text-amber-300', '✓ 已选') : null,
      ),
    );
  }
  clearAndAppend(organHost, ...organBtns);

  const noBloodBtn = h(
    'button',
    {
      className: `rounded-none border ${prepBloodline === null ? 'border-slate-400 bg-slate-700/40 text-slate-100' : 'border-slate-700/50 bg-slate-900/80 text-slate-400 hover:border-slate-400/60'} px-3 py-2 text-sm font-bold cursor-pointer transition`,
      dataset: { prepBlood: 'none' },
      onClick: () => {
        prepBloodline = null;
        renderRunPrep(game, onConfirm);
      },
    },
    '无血脉祝福',
  );
  const bloodBtns = m.unlockedBloodlines.map((tag) => {
    const gt = GENE_TAGS[tag];
    const active = prepBloodline === tag;
    return h(
      'button',
      {
        className: 'rounded-none border px-3 py-2 text-sm font-bold cursor-pointer transition',
        dataset: { prepBlood: tag },
        style: {
          background: active ? gt.bg : 'rgba(15,23,42,0.8)',
          color: gt.color,
          borderColor: active ? gt.color : `${gt.color}55`,
        },
        onClick: () => {
          prepBloodline = tag;
          renderRunPrep(game, onConfirm);
        },
      },
      `${gt.name} 血脉 ${active ? '✓' : `+${BALANCE.bloodlineBonus}`}`,
    );
  });
  clearAndAppend(bloodHost, noBloodBtn, ...bloodBtns);

  byId('btnPrepStart').onclick = () => {
    closeRunPrep();
    onConfirm(prepOrgan, prepBloodline);
  };
  byId('btnPrepCancel').onclick = () => closeRunPrep();
}

// ---------------------------------------------------------------- 结算

function statRow(label: string, value: string, valueCls: string): HTMLElement {
  return h('div', 'flex justify-between', h('span', null, label), h('b', valueCls, value));
}

/** 胜负统一结算弹窗 */
export function openSettlement(game: Game, victory: boolean, gained: number, unlockedTier: number | null): void {
  const world = game.world;
  const modal = byId('gameOverModal');
  byId('endTitle').textContent = victory ? '洪荒证道 · 通关！' : '洪荒陨落 · 身死道消';
  byId('endSubtitle').textContent = victory
    ? '你已踏破洪荒之巅，万兽俯首、山海低鸣'
    : '你的血肉重归山海大地，等待下一次轮回破壳';

  drawEndPreview(world.player.form);

  clearAndAppend(
    byId('endStats'),
    statRow('最终山海真身：', `${world.player.form.name} (${world.player.stage}阶 · Lv.${world.player.level})`, 'text-amber-300'),
    statRow('存活洪荒纪元：', fmtTime(world.time), 'text-emerald-300'),
    statRow('吞噬荒兽总数：', `${world.kills} 只`, 'text-rose-300'),
    statRow('击败洪荒霸主：', `${world.bossesKilled} / ${BALANCE.victoryBosses}`, 'text-yellow-300'),
    statRow('难度层级：', difficultyName(world.difficulty), 'text-purple-300'),
  );

  const diffMult = BALANCE.difficultyEssenceMult[Math.min(world.difficulty, BALANCE.maxDifficulty) - 1];
  clearAndAppend(
    byId('endEssence'),
    statRow('本局获得精华：', `💠 ${gained.toLocaleString()}（难度 ×${diffMult}）`, 'text-purple-200'),
    statRow('累计精华：', `💠 ${game.meta.essence.toLocaleString()}`, 'text-purple-200'),
    unlockedTier
      ? h(
          'div',
          'text-center text-amber-300 font-bold',
          `🔓 已解锁新难度：${difficultyName(unlockedTier)}（可在吞噬祭坛切换，不会自动上调）`,
        )
      : null,
  );

  byId('btnEndless').classList.toggle('hidden', !victory);
  modal.classList.remove('hidden');
}
