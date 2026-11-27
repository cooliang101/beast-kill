// 本局基因器官图鉴面板：渲染"当前真身 / 派生属性 / 九大基因亲和 / 12 器官（含超武觉醒状态）/ 12 被动"。
// 纯渲染层——所有数值来自 progression/summary.ts。

import { GENE_TAGS } from '../config/genes';
import { REACTION_DEFS } from '../combat/synergy';
import { clearAndAppend, h } from './dom';
import { createOrganSvg } from './icons';
import { drawBuildFormPreview } from './previews';
import { summarizeBuild, SYNERGY_STATUS_TEXT } from '../progression/summary';
import type { BuildOrganEntry, BuildPassiveEntry, SynergyStatus } from '../progression/summary';
import type { World } from '../game/types';

function byIdOpt(id: string): HTMLElement | null {
  const el = document.getElementById(id);
  if (!el) console.warn(`[UI] 缺少 DOM 节点 #${id}（若浏览器缓存了旧页面，请 Ctrl+Shift+R 强制刷新）`);
  return el;
}

function pct(v: number): string {
  return `${Math.round(v * 100)}%`;
}

function tagBadgeEls(tags: string[]): HTMLElement[] {
  const els: HTMLElement[] = [];
  for (const t of tags) {
    const gt = GENE_TAGS[t as keyof typeof GENE_TAGS];
    if (!gt) continue;
    els.push(
      h(
        'span',
        {
          className: 'badge-nowrap px-1.5 py-0.5 rounded-none text-[10px] font-bold',
          style: {
            background: gt.bg,
            color: gt.color,
            border: `1px solid ${gt.color}66`,
          },
        },
        `[${gt.name}]`,
      ),
    );
  }
  return els;
}

const STATUS_CLASS: Record<SynergyStatus, string> = {
  awakened: 'bg-amber-400 text-slate-950',
  ready: 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/50',
  needsPassive: 'bg-slate-700/50 text-slate-300 border border-slate-500/40',
  leveling: 'bg-slate-700/50 text-slate-300 border border-slate-500/40',
  locked: 'bg-slate-800/60 text-slate-500 border border-slate-600/30',
};

function organCard(entry: BuildOrganEntry): HTMLElement {
  const { def, owned, level, evolved, passiveDef, passiveOwned, passiveLevel, status } = entry;
  const displayName = evolved ? def.synergyName : def.name;
  const desc = evolved ? def.synergyDesc : def.desc;
  const dim = owned ? '' : 'opacity-50';
  const border = evolved ? 'border-amber-400' : owned ? 'border-amber-500/35' : 'border-slate-700/40';
  const nameCls = evolved ? 'text-amber-300' : 'text-amber-100';

  const levelBadge = owned
    ? h(
        'span',
        'badge-nowrap text-[10px] px-1.5 py-0.5 rounded-none bg-slate-950 text-amber-300 border border-amber-500/30',
        `Lv.${level}${evolved ? ' ★' : ''}`,
      )
    : h(
        'span',
        'badge-nowrap text-[10px] px-1.5 py-0.5 rounded-none bg-slate-950 text-slate-500 border border-slate-700/50',
        '未获得',
      );

  return h(
    'div',
    `bg-slate-900/90 border ${border} rounded-none p-3 flex flex-col ${dim}`,
    h(
      'div',
      'flex items-center gap-2.5 mb-2',
      h(
        'div',
        `w-10 h-10 rounded-none bg-slate-950 border ${owned ? 'border-amber-500/40' : 'border-slate-700/50'} p-1.5 shrink-0`,
        createOrganSvg(def.id, def.color),
      ),
      h(
        'div',
        'min-w-0 flex-1',
        h(
          'div',
          'flex items-center gap-1.5',
          h('span', `font-bold truncate ${nameCls}`, displayName),
          levelBadge,
        ),
        h(
          'div',
          'text-[10px] text-slate-400 truncate',
          evolved ? `超武觉醒 · 源自【${def.name}】` : '主动攻击器官',
        ),
      ),
      h(
        'span',
        `badge-nowrap text-[10px] px-1.5 py-0.5 rounded-none font-bold ${STATUS_CLASS[status]}`,
        SYNERGY_STATUS_TEXT[status],
      ),
    ),
    h('div', 'flex gap-1 flex-wrap mb-1.5', ...tagBadgeEls(def.tags)),
    h('p', 'text-[11px] text-slate-300 leading-snug flex-1', desc),
    h(
      'div',
      `mt-2 pt-1.5 border-t border-amber-500/15 text-[10px] ${passiveOwned ? 'text-emerald-300' : 'text-slate-500'}`,
      `配对被动基因：${passiveDef ? passiveDef.name : '—'} ${passiveOwned ? `✓ Lv.${passiveLevel}` : '✗ 未获得'}`,
    ),
  );
}

function passiveCard(entry: BuildPassiveEntry): HTMLElement {
  const { def, owned, level } = entry;
  const levelBadge = owned
    ? h(
        'span',
        'badge-nowrap text-[10px] px-1.5 py-0.5 rounded-none bg-slate-950 text-cyan-300 border border-cyan-500/30',
        `Lv.${level}`,
      )
    : h(
        'span',
        'badge-nowrap text-[10px] px-1.5 py-0.5 rounded-none bg-slate-950 text-slate-500 border border-slate-700/50',
        '未获得',
      );

  return h(
    'div',
    `bg-slate-900/90 border ${owned ? 'border-cyan-500/35' : 'border-slate-700/40'} rounded-none p-3 flex flex-col ${owned ? '' : 'opacity-50'}`,
    h(
      'div',
      'flex items-center gap-2.5 mb-2',
      h(
        'div',
        `w-10 h-10 rounded-none bg-slate-950 border ${owned ? 'border-cyan-500/40' : 'border-slate-700/50'} p-1.5 shrink-0`,
        createOrganSvg(def.id, def.color),
      ),
      h(
        'div',
        'min-w-0 flex-1',
        h(
          'div',
          'flex items-center gap-1.5',
          h('span', 'font-bold truncate text-cyan-100', def.name),
          levelBadge,
        ),
        h('div', 'text-[10px] text-slate-400', '突变基因'),
      ),
    ),
    h('div', 'flex gap-1 flex-wrap mb-1.5', ...tagBadgeEls(def.tags)),
    h('p', 'text-[11px] text-slate-300 leading-snug', def.desc),
  );
}

function statCell(label: string, value: string, tone = 'text-amber-200'): HTMLElement {
  return h(
    'div',
    'bg-slate-950/70 rounded-none px-2 py-1.5 border border-amber-500/15',
    h('div', 'text-[10px] text-slate-400', label),
    h('div', `text-sm font-bold ${tone}`, value),
  );
}

export function renderBuildPanel(world: World): void {
  const host = byIdOpt('codexContentBuild');
  if (!host) return;

  const player = world.player;
  const s = summarizeBuild(player);
  const d = s.derived;
  const form = player.form;

  const mins = String(Math.floor(world.time / 60)).padStart(2, '0');
  const secs = String(Math.floor(world.time % 60)).padStart(2, '0');

  const maxGene = Math.max(1, ...Object.values(player.geneCounts));
  const geneRows = s.bonds.map((b) => {
    const w = Math.round((b.count / maxGene) * 100);
    const stars = b.tier > 0 ? '★'.repeat(b.tier) : '—';
    return h(
      'div',
      'bg-slate-950/60 border border-slate-700/40 rounded-none p-2 flex flex-col gap-1',
      h(
        'div',
        'flex items-center gap-2',
        h(
          'span',
          {
            className: 'badge-nowrap text-[11px] font-bold w-10 shrink-0',
            style: { color: b.color },
          },
          b.name,
        ),
        h(
          'div',
          'flex-1 h-2 bg-slate-950 rounded-none overflow-hidden border border-slate-700/40',
          h('div', {
            className: 'h-full rounded-none',
            style: { width: `${w}%`, background: b.color },
          }),
        ),
        h(
          'span',
          'badge-nowrap text-[11px] font-mono font-bold text-slate-200 w-7 text-right shrink-0',
          b.count,
        ),
        h(
          'span',
          `badge-nowrap text-[10px] font-bold ${b.tier > 0 ? 'text-amber-300' : 'text-slate-500'}`,
          `${b.title} ${stars}`,
        ),
      ),
      h(
        'div',
        `text-[10px] leading-snug ${b.tier > 0 ? 'text-emerald-300/90' : 'text-slate-500'}`,
        b.activeDesc + (b.nextThreshold ? `（下一阶 ${b.nextThreshold} 点）` : '（已满阶）'),
      ),
    );
  });

  const reactionCards = REACTION_DEFS.map((r) =>
    h(
      'div',
      'bg-slate-950/75 border border-amber-500/25 rounded-none p-2.5 flex flex-col gap-1',
      h(
        'div',
        'flex items-center justify-between gap-2',
        h('span', { className: 'text-xs font-bold', style: { color: r.color } }, r.name),
        h('span', 'badge-nowrap text-[10px] px-1.5 py-0.5 rounded-none bg-slate-900 border border-slate-700 text-slate-300 font-bold', r.formula),
      ),
      h('p', 'text-[10px] text-slate-300 leading-snug', r.desc),
    ),
  );

  const root = h(
    'div',
    'space-y-5',
    // 当前真身 / 本局统计 / 派生属性
    h(
      'div',
      'grid grid-cols-1 lg:grid-cols-12 gap-4',
      h(
        'div',
        'lg:col-span-4 bg-slate-900/90 border border-amber-500/30 rounded-none p-4 flex gap-4',
        h('canvas', {
          id: 'buildFormPreview',
          width: 120,
          height: 120,
          className: 'w-28 h-28 rounded-none bg-slate-950 border border-amber-500/20 shrink-0',
        }),
        h(
          'div',
          'min-w-0 flex-1',
          h('div', 'text-[11px] text-amber-400/80', form.title),
          h('div', 'text-xl font-calligraphy text-amber-200 mb-1', form.name),
          h('div', 'flex gap-1 flex-wrap mb-1.5', ...tagBadgeEls(form.tags)),
          h(
            'div',
            'text-[11px] text-slate-300 leading-snug',
            h('b', 'text-emerald-300', form.skillName),
            `：${form.skillDesc}`,
          ),
        ),
      ),
      h(
        'div',
        'lg:col-span-3 bg-slate-900/90 border border-amber-500/30 rounded-none p-4',
        h('div', 'text-xs font-bold text-amber-400 mb-2', '📊 本局统计'),
        h(
          'div',
          'grid grid-cols-2 gap-1.5',
          statCell('阶级', `${player.stage} 阶`),
          statCell('等级', `Lv.${player.level}`, 'text-emerald-300'),
          statCell('存活', `${mins}:${secs}`, 'text-amber-100'),
          statCell('吞噬', `${world.kills}`, 'text-rose-300'),
          statCell('已觉醒超武', `${s.awakenedCount} / 12`, 'text-yellow-300'),
          statCell('可觉醒', `${s.readyCount}`, 'text-emerald-300'),
        ),
      ),
      h(
        'div',
        'lg:col-span-5 bg-slate-900/90 border border-amber-500/30 rounded-none p-4',
        h('div', 'text-xs font-bold text-amber-400 mb-2', '⚡ 派生属性（来自被动基因与器官）'),
        h(
          'div',
          'grid grid-cols-3 sm:grid-cols-4 gap-1.5',
          statCell('气血上限', `${player.maxHp}`, 'text-rose-300'),
          statCell('攻击倍率', `×${player.dmgMult.toFixed(2)}`, 'text-amber-300'),
          statCell('护甲', `${player.armor}`, 'text-cyan-300'),
          statCell('移速', `${player.speed.toFixed(1)}`, 'text-emerald-300'),
          statCell('暴击率', pct(d.critChance), 'text-yellow-300'),
          statCell('冷却缩减', pct(d.cdrReduction), 'text-teal-300'),
          statCell('技能范围', `×${d.areaMult.toFixed(2)}`, 'text-orange-300'),
          statCell('每秒回血', d.regenPerSec > 0 ? `${d.regenPerSec}/s` : '—', 'text-rose-300'),
          statCell('生命汲取', d.lifestealChance > 0 ? `${pct(d.lifestealChance)} +${d.lifestealAmount}` : '—', 'text-rose-300'),
          statCell('吞噬引力', `${Math.round(d.pullRange)}`, 'text-purple-300'),
          statCell('经验加成', `+${pct(d.expBonusPct)}`, 'text-emerald-300'),
          statCell('弹射穿透', `+${d.pierceBonus}`, 'text-sky-300'),
          statCell('气血加成', `+${pct(d.hpBonusPct)}`, 'text-rose-300'),
          statCell('攻击加成', `+${pct(d.dmgBonusPct)}`, 'text-amber-300'),
          statCell('近战/击退', `+${pct(d.meleeBonusPct)}`, 'text-amber-200'),
          statCell('持续毒伤', `+${pct(d.dotDmgBonusPct)}`, 'text-lime-300'),
        ),
      ),
    ),
    // 九大基因亲和度与羁绊法则
    h(
      'div',
      'bg-slate-900/90 border border-amber-500/25 rounded-none p-4',
      h(
        'div',
        'flex items-center justify-between mb-3',
        h('div', 'text-xs font-bold text-amber-400', '🧬 九大基因亲和度与羁绊法则（4 / 8 / 12 激活 1~3 阶法则）'),
        h('div', 'text-[11px] text-slate-400', `总权重 ${s.geneTotal}`),
      ),
      h('div', 'grid grid-cols-1 md:grid-cols-3 gap-2.5', ...geneRows),
    ),
    // 元素共鸣反应
    h(
      'div',
      'bg-slate-900/90 border border-amber-500/25 rounded-none p-4',
      h(
        'div',
        'flex items-center justify-between mb-2.5',
        h('div', 'text-xs font-bold text-amber-300', '⚡ 跨属性元素共鸣（混搭器官或真身即可自动触发）'),
        h('span', 'text-[11px] text-slate-400', '对应基因与被动可放大反应伤害'),
      ),
      h('div', 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5', ...reactionCards),
    ),
    // 攻击器官
    h(
      'div',
      null,
      h(
        'div',
        'flex items-center justify-between mb-3',
        h(
          'h3',
          'text-lg font-bold text-amber-300 border-l-4 border-amber-400 pl-3',
          `⚔️ 攻击器官（${s.ownedOrganCount} / 6）`,
        ),
        h('span', 'text-[11px] text-slate-400', '器官满级 Lv.5 + 配对被动 → 可觉醒超武共鸣'),
      ),
      h('div', 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3', ...s.organs.map(organCard)),
    ),
    // 突变基因
    h(
      'div',
      null,
      h(
        'div',
        'flex items-center justify-between mb-3',
        h(
          'h3',
          'text-lg font-bold text-cyan-300 border-l-4 border-cyan-400 pl-3',
          `🧪 突变基因（${s.ownedPassiveCount} / 6）`,
        ),
        h('span', 'text-[11px] text-slate-400', '每个器官都有唯一配对被动，二者齐备即可觉醒'),
      ),
      h('div', 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3', ...s.passives.map(passiveCard)),
    ),
  );

  clearAndAppend(host, root);
  drawBuildFormPreview(form);
}
