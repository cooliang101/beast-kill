// 全部弹窗与试炼台交互（原 demo 第 13/14/15 节的 UI 逻辑移植）。
// 打开弹窗即暂停模拟（gameState = PAUSED），选择后恢复 PLAYING。

import { BALANCE } from '../config/balance';
import { GENE_TAGS } from '../config/genes';
import { ALL_FORMS } from '../config/forms';
import { ACTIVE_ORGANS } from '../config/organs';
import { PASSIVE_GENES } from '../config/passives';
import { sfx } from '../audio/sfx';
import { clearAndAppend, h } from './dom';
import { createOrganSvg } from './icons';
import { renderBuildPanel } from './buildPanel';
import { drawCodexPreviews, drawEvolutionPreviews } from './previews';
import { generateUpgradeChoices, matchTop3FormsForStage } from '../progression/choices';
import type { UpgradeChoice } from '../progression/choices';
import { handleLevelUp } from '../progression/leveling';
import { recalculateStatsAndGenes } from '../progression/genes';
import { recordFormUse, recordSynergy } from '../meta/save';
import { spawnElites, spawnStressEnemies } from '../game/spawn';
import type { Game } from '../game/game';

function byId(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`缺少 DOM 节点 #${id}`);
  return el;
}

/** 容错查找：节点缺失时返回 null 并留下明确日志（HTML 旧缓存混用时不应让整块功能失效） */
function byIdOpt(id: string): HTMLElement | null {
  const el = document.getElementById(id);
  if (!el) console.warn(`[UI] 缺少 DOM 节点 #${id}（若浏览器缓存了旧页面，请 Ctrl+Shift+R 强制刷新）`);
  return el;
}

/** 绑定点击：节点缺失只告警，不抛错 */
function on(id: string, handler: () => void): void {
  const el = byIdOpt(id);
  if (el) el.onclick = handler;
}

// ---------------------------------------------------------------- 升级三选一

export function openUpgradeModal(game: Game): void {
  game.setState('PAUSED');
  const world = game.world;
  const modal = byId('upgradeModal');
  const container = byId('upgradeCardsContainer');
  container.replaceChildren();

  const choices = generateUpgradeChoices(world);
  choices.forEach((item) => {
    const isSynergy = item.type === 'synergy';
    const def = item.def;

    const tagBadges = (def.tags || []).map((t) => {
      const gt = GENE_TAGS[t];
      return h(
        'span',
        {
          className: 'badge-nowrap px-2.5 py-0.5 rounded-none text-xs font-bold',
          style: {
            background: gt.bg,
            color: gt.color,
            border: `1px solid ${gt.color}66`,
          },
        },
        `[${gt.name}] 基因`,
      );
    });

    const typeLabel = isSynergy
      ? '🔥 超武共鸣'
      : item.type === 'active'
        ? `主动器官 · Lv.${item.nextLv}`
        : item.type === 'passive'
          ? `突变基因 · Lv.${item.nextLv}`
          : '太古精血';

    const typeBadgeCls = isSynergy
      ? 'bg-amber-400 text-slate-950'
      : item.type === 'active'
        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
        : 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30';

    const title = isSynergy ? (def as { synergyName: string }).synergyName : def.name;
    const desc = isSynergy ? (def as { synergyDesc: string }).synergyDesc : def.desc;

    const card = h(
      'div',
      {
        className: `evo-card rounded-none p-5 flex flex-col justify-between cursor-pointer ${isSynergy ? 'synergy-card' : ''}`,
        onClick: () => {
          applyUpgradeChoice(game, item);
          recalculateStatsAndGenes(world);
          modal.classList.add('hidden');
          game.setState('PLAYING');
        },
      },
      h(
        'div',
        null,
        h(
          'div',
          'flex flex-wrap items-center justify-between gap-2 mb-3.5',
          h('span', `badge-nowrap text-xs font-bold px-2.5 py-1 rounded-none ${typeBadgeCls}`, typeLabel),
          h('div', 'flex items-center gap-1.5 flex-wrap', ...tagBadges),
        ),
        h(
          'div',
          'flex items-center gap-3.5 mb-3',
          h(
            'div',
            'w-14 h-14 rounded-none bg-slate-950 border border-amber-500/40 p-2.5 shrink-0 shadow-inner',
            createOrganSvg(def.id, def.color),
          ),
          h(
            'div',
            'min-w-0',
            h('h3', `text-xl font-bold truncate ${isSynergy ? 'text-amber-300' : 'text-amber-100'}`, title),
            isSynergy ? h('div', 'text-[11px] text-amber-300/90 mt-0.5', `由【${def.name} Lv.5】共鸣觉醒`) : null,
          ),
        ),
        h('p', 'text-xs md:text-sm text-slate-300 leading-relaxed', desc),
      ),
      h('div', 'mt-4 pt-2.5 border-t border-amber-500/20 text-center text-xs font-bold text-amber-300', '点击吞噬融合 ➔'),
    );

    container.appendChild(card);
  });

  modal.classList.remove('hidden');
}

function applyUpgradeChoice(game: Game, item: UpgradeChoice): void {
  const player = game.world.player;
  if (item.type === 'synergy') {
    const owned = player.organs.find((o) => o.id === item.organId);
    if (owned) owned.evolved = true;
    recordSynergy(game.meta, item.organId); // 图鉴点亮：超武觉醒记录
  } else if (item.type === 'active') {
    const owned = player.organs.find((o) => o.id === item.def.id);
    if (owned) owned.level++;
    else player.organs.push({ id: item.def.id, level: 1, evolved: false, timer: 0.1 });
  } else if (item.type === 'passive') {
    const owned = player.passives.find((p) => p.id === item.def.id);
    if (owned) owned.level++;
    else player.passives.push({ id: item.def.id, level: 1 });
  } else {
    player.hp = Math.min(player.maxHp, player.hp + player.maxHp * 0.6);
    player.taotieStacks += 25;
  }
}

// ---------------------------------------------------------------- 阶段进化 9 选 3

export function openEvolutionModal(game: Game, targetStage: number): void {
  game.setState('PAUSED');
  const world = game.world;
  const modal = byId('evolutionModal');
  const container = byId('evoCardsContainer');
  container.replaceChildren();

  const stageNames: Record<number, string> = {
    2: '二阶荒古凶兽 · 血脉觉醒',
    3: '三阶太古灵兽 · 化形蜕变',
    4: '四阶洪荒神兽 · 法相降临',
    5: '五阶神话创世 · 大道真身',
  };
  byId('evoStageTitle').textContent = stageNames[targetStage] ?? '';

  const matched3 = matchTop3FormsForStage(world, targetStage);
  const previewForms = matched3.map((m) => m.form);

  matched3.forEach((entry, idx) => {
    const f = entry.form;
    const tagBadges = f.tags.map((t) => {
      const gt = GENE_TAGS[t];
      return h(
        'span',
        {
          className: 'badge-nowrap px-2 py-0.5 rounded-none text-xs font-bold',
          style: {
            background: gt.bg,
            color: gt.color,
            border: `1px solid ${gt.color}66`,
          },
        },
        `[${gt.name}]`,
      );
    });

    const card = h(
      'div',
      {
        className: 'evo-card rounded-none p-5 flex flex-col justify-between cursor-pointer border-2 border-amber-500/40',
        onClick: () => {
          const player = world.player;
          player.stage = targetStage;
          player.form = f;
          recordFormUse(game.meta, f.id); // 图鉴点亮：形态选用记录
          recalculateStatsAndGenes(world);
          player.hp = player.maxHp;
          world.shake = 12;
          sfx.playEvolution();
          modal.classList.add('hidden');
          game.setState('PLAYING');
        },
      },
      h(
        'div',
        null,
        h(
          'div',
          'flex flex-wrap items-center justify-between gap-1.5 mb-2.5',
          h(
            'span',
            'badge-nowrap text-xs font-bold px-2.5 py-0.5 rounded-none bg-emerald-500/20 text-emerald-300 border border-emerald-400/40',
            `基因契合度 ${entry.matchPct}%`,
          ),
          h('div', 'flex gap-1 flex-wrap', ...tagBadges),
        ),
        h(
          'div',
          'w-full h-36 rounded-none bg-slate-950/90 border border-amber-500/30 mb-3 flex items-center justify-center relative overflow-hidden',
          h('canvas', {
            id: `evoPreviewCanvas_${idx}`,
            style: { width: '132px', height: '132px' },
          }),
        ),
        h('div', 'text-xs text-amber-400/80 font-bold', f.title),
        h('h3', 'text-2xl font-calligraphy text-amber-200 mb-2', f.name),
        h(
          'div',
          'bg-slate-900/90 rounded-none p-2.5 border border-amber-500/20 mb-3 text-xs',
          h('div', 'text-amber-300 font-bold mb-0.5', `✨ 本命神通：【${f.skillName}】`),
          h('div', 'text-slate-300 leading-relaxed', f.skillDesc),
        ),
        h(
          'div',
          'grid grid-cols-3 gap-1.5 text-[11px] text-center',
          h('div', 'badge-nowrap bg-slate-900/70 py-1 rounded-none border border-rose-500/20 text-rose-300', `气血 ${f.stats.hp}`),
          h('div', 'badge-nowrap bg-slate-900/70 py-1 rounded-none border border-amber-500/20 text-amber-300', `战力 ×${f.stats.dmgMult}`),
          h('div', 'badge-nowrap bg-slate-900/70 py-1 rounded-none border border-cyan-500/20 text-cyan-300', `护甲 ${f.stats.armor}`),
        ),
      ),
      h(
        'button',
        'mt-4 w-full py-2.5 rounded-none btn-gold text-slate-950 font-black text-sm tracking-wider cursor-pointer',
        `🔥 蜕变进化为【${f.name}】`,
      ),
    );

    container.appendChild(card);
  });

  modal.classList.remove('hidden');
  drawEvolutionPreviews(previewForms);
}

// ---------------------------------------------------------------- 万兽图鉴 / 本局构筑

export type CodexTab = 'build' | 'forms' | 'synergies';

const CODEX_TAB_BTN: Record<CodexTab, string> = {
  build: 'tabBtnBuild',
  forms: 'tabBtnForms',
  synergies: 'tabBtnSynergies',
};
const CODEX_TAB_CONTENT: Record<CodexTab, string> = {
  build: 'codexContentBuild',
  forms: 'codexContentForms',
  synergies: 'codexContentSynergies',
};

let prevStateBeforeCodex: 'START' | 'PLAYING' | 'PAUSED' | 'OVER' = 'START';
/** 图鉴是从暂停菜单进入的：关闭后应回到暂停菜单而不是直接继续游戏 */
let codexReturnToPause = false;

export function openCodex(game: Game, tab: CodexTab = 'forms'): void {
  prevStateBeforeCodex = game.getState();
  codexReturnToPause = false;
  if (game.getState() === 'PLAYING') game.setState('PAUSED');
  renderCodex(game);
  renderBuildPanel(game.world);
  switchCodexTab(tab);
  byIdOpt('codexModal')?.classList.remove('hidden');
}

/** 暂停菜单 → 图鉴：关闭图鉴后回到暂停菜单 */
export function openCodexFromPause(game: Game, tab: CodexTab): void {
  closePauseMenu();
  openCodex(game, tab);
  codexReturnToPause = true;
}

export function closeCodex(game: Game): void {
  byIdOpt('codexModal')?.classList.add('hidden');
  if (codexReturnToPause) {
    codexReturnToPause = false;
    openPauseMenu(game);
  } else if (prevStateBeforeCodex === 'PLAYING') {
    game.setState('PLAYING');
  }
}

export function isCodexOpen(): boolean {
  const el = byIdOpt('codexModal');
  return !!el && !el.classList.contains('hidden');
}

export function switchCodexTab(tab: CodexTab): void {
  const activeCls = 'badge-nowrap px-4 py-1.5 rounded-none bg-amber-500 text-slate-950 font-bold text-xs md:text-sm cursor-pointer';
  const idleCls = 'badge-nowrap px-4 py-1.5 rounded-none bg-slate-800 text-amber-200 border border-amber-500/40 font-bold text-xs md:text-sm cursor-pointer';
  (Object.keys(CODEX_TAB_BTN) as CodexTab[]).forEach((t) => {
    const isActive = t === tab;
    const btn = byIdOpt(CODEX_TAB_BTN[t]);
    if (btn) btn.className = isActive ? activeCls : idleCls;
    byIdOpt(CODEX_TAB_CONTENT[t])?.classList.toggle('hidden', !isActive);
  });
}

// ---------------------------------------------------------------- 提示浮层

let hintTimer = 0;

/** 轻量操作提示（如"需先完成本次选择"），1.8 秒后自动消失 */
export function showHint(text: string): void {
  const el = byIdOpt('hintToast');
  if (!el) return;
  el.textContent = text;
  el.classList.remove('hidden');
  window.clearTimeout(hintTimer);
  hintTimer = window.setTimeout(() => el.classList.add('hidden'), 1800);
}

// ---------------------------------------------------------------- 暂停菜单

export function openPauseMenu(game: Game): void {
  game.setState('PAUSED');
  byIdOpt('pauseModal')?.classList.remove('hidden');
}

export function closePauseMenu(): void {
  byIdOpt('pauseModal')?.classList.add('hidden');
}

export function resumeFromPause(game: Game): void {
  closePauseMenu();
  game.setState('PLAYING');
}

export function isPauseMenuOpen(): boolean {
  return !!(byIdOpt('pauseModal') && !byIdOpt('pauseModal')!.classList.contains('hidden'));
}

export function wirePauseMenu(game: Game): void {
  on('btnPause', () => {
    if (game.getState() === 'PLAYING') openPauseMenu(game);
  });
  on('btnResume', () => resumeFromPause(game));
  on('btnPauseBuild', () => openCodexFromPause(game, 'build'));
  on('btnPauseCodex', () => openCodexFromPause(game, 'forms'));
  on('btnPauseRestart', () => game.startNewGame());
  on('btnPauseTitle', () => game.backToTitle());
}

function renderCodex(game: Game): void {
  const formsContainer = byIdOpt('codexContentForms');
  if (!formsContainer) return;
  formsContainer.replaceChildren();

  // 图鉴点亮统计（P2-2）
  const save = game.meta;
  const usedForms = save.codexForms;
  const awakened = save.codexSynergies;
  const formsLit = ALL_FORMS.stage1.concat(ALL_FORMS.stage2, ALL_FORMS.stage3, ALL_FORMS.stage4, ALL_FORMS.stage5)
    .filter((f) => (usedForms[f.id] ?? 0) > 0).length;
  const synLit = ACTIVE_ORGANS.filter((o) => (awakened[o.id] ?? 0) > 0).length;
  const sub = document.querySelector('#codexModal p.text-xs');
  if (sub) {
    sub.textContent = `收集度：形态 ${formsLit}/37 · 超武 ${synLit}/12 · 5大进化阶级（37种真身）与12组基因联动超武配方`;
  }

  const stageTitles: Record<number, string> = {
    1: '一阶 · 洪荒初始幼兽 (Lv.1)',
    2: '二阶 · 荒古凶兽 (Lv.5 · 根据基因亲和 9 选 3)',
    3: '三阶 · 太古灵兽 (Lv.10 · 根据基因亲和 9 选 3)',
    4: '四阶 · 洪荒神兽 (Lv.15 · 根据基因亲和 9 选 3)',
    5: '五阶 · 神话创世真身 (Lv.20 · 根据基因亲和 9 选 3)',
  };

  const allForms: typeof ALL_FORMS.stage1 = [];
  for (let s = 1; s <= 5; s++) {
    const list = ALL_FORMS[`stage${s}` as keyof typeof ALL_FORMS];
    allForms.push(...list);

    const cards = list.map((f) => {
      const tagEls = f.tags.map((t) =>
        h(
          'span',
          {
            className: 'badge-nowrap px-1.5 py-0.5 rounded-none text-[10px] font-bold',
            style: { background: GENE_TAGS[t].bg, color: GENE_TAGS[t].color },
          },
          `[${GENE_TAGS[t].name}]`,
        ),
      );
      const uses = usedForms[f.id] ?? 0;
      const litBadge = uses > 0
        ? h(
            'span',
            'badge-nowrap px-1.5 py-0.5 rounded-none text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/40',
            `已化身 ×${uses}`,
          )
        : h(
            'span',
            'badge-nowrap px-1.5 py-0.5 rounded-none text-[10px] font-bold bg-slate-800/70 text-slate-500 border border-slate-600/30',
            '未化身',
          );

      return h(
        'div',
        `bg-slate-900/90 border ${uses > 0 ? 'border-emerald-500/30' : 'border-amber-500/25'} rounded-none p-3 flex items-center gap-3`,
        h('canvas', {
          id: `codex_cvs_${f.id}`,
          width: 92,
          height: 92,
          className: 'w-20 h-20 rounded-none bg-slate-950 border border-amber-500/20 shrink-0',
        }),
        h(
          'div',
          'flex-1 min-w-0',
          h(
            'div',
            'flex items-center justify-between gap-1',
            h('span', 'font-bold text-amber-200 text-base truncate', f.name),
            h('div', 'flex gap-1 shrink-0', litBadge),
          ),
          h('div', 'text-[11px] text-amber-400/80 mb-1', f.title),
          h(
            'div',
            'text-[11px] text-slate-300 leading-snug',
            h('b', 'text-emerald-300', `${f.skillName}：`),
            f.skillDesc,
          ),
          h('div', 'flex gap-1 mt-1', ...tagEls),
        ),
      );
    });

    const section = h(
      'div',
      null,
      h('h3', 'text-lg font-bold text-amber-300 border-l-4 border-amber-400 pl-3 mb-3', stageTitles[s]),
      h('div', 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3', ...cards),
    );
    formsContainer.appendChild(section);
  }

  // 联动超武配方
  const synGrid = byIdOpt('synergyListGrid');
  if (!synGrid) {
    drawCodexPreviews(allForms);
    return;
  }
  const synCards = ACTIVE_ORGANS.map((act) => {
    const pas = PASSIVE_GENES.find((p) => p.id === act.pairPassive);
    const times = awakened[act.id] ?? 0;
    const litBadge = times > 0
      ? h(
          'span',
          'badge-nowrap px-1.5 py-0.5 rounded-none text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/40',
          `已觉醒 ×${times}`,
        )
      : h(
          'span',
          'badge-nowrap px-1.5 py-0.5 rounded-none text-[10px] font-bold bg-slate-800/70 text-slate-500 border border-slate-600/30',
          '未觉醒',
        );

    return h(
      'div',
      `bg-slate-900/90 border ${times > 0 ? 'border-emerald-500/35' : 'border-amber-500/35'} rounded-none p-4 flex flex-col justify-between`,
      h(
        'div',
        null,
        h(
          'div',
          'flex items-center justify-between gap-2 mb-2',
          h('div', 'text-xs font-bold text-amber-400', '🔥 基因联动超武配方'),
          litBadge,
        ),
        h(
          'div',
          'flex items-center gap-2 mb-3 bg-slate-950/90 p-2.5 rounded-none border border-amber-500/20 flex-wrap',
          h('span', 'badge-nowrap text-xs font-bold text-amber-200', `${act.name} (Lv.5)`),
          h('span', 'text-amber-400 font-bold', '+'),
          h('span', 'badge-nowrap text-xs font-bold text-cyan-300', `${pas ? pas.name : ''} (Lv.1+)`),
        ),
        h('h4', 'text-lg font-bold text-amber-300 mb-1', `➔ 【${act.synergyName}】`),
        h('p', 'text-xs text-slate-300 leading-relaxed', act.synergyDesc),
      ),
    );
  });
  clearAndAppend(synGrid, ...synCards);

  drawCodexPreviews(allForms);
}

// ---------------------------------------------------------------- 试炼台

export function wireSandbox(game: Game): void {
  if (!import.meta.env.DEV) {
    document.getElementById('btnSandboxToggle')?.remove();
    document.getElementById('sandboxPanel')?.remove();
    return;
  }
  byIdOpt('btnSandboxToggle')?.classList.remove('hidden');

  on('btnSandboxToggle', () => {
    const p = byIdOpt('sandboxPanel');
    if (!p) return;
    if (p.classList.contains('hidden')) {
      p.classList.remove('hidden');
      p.classList.add('flex');
    } else {
      p.classList.add('hidden');
      p.classList.remove('flex');
    }
  });

  on('btnCheatLvUp', () => {
    if (game.getState() !== 'PLAYING') return;
    game.world.player.level++;
    handleLevelUp(game.world);
  });

  on('btnCheatNextStage', () => {
    if (game.getState() !== 'PLAYING') return;
    const player = game.world.player;
    const nextS = Math.min(5, player.stage + 1);
    player.level = Math.max(player.level, (nextS - 1) * 5);
    openEvolutionModal(game, nextS);
  });

  on('btnCheatUnlockSynergy', () => {
    if (game.getState() !== 'PLAYING') return;
    game.world.player.organs.forEach((o) => {
      o.level = 5;
      o.evolved = true;
    });
    recalculateStatsAndGenes(game.world);
  });

  on('btnCheatAllSynergy', () => {
    if (game.getState() !== 'PLAYING') return;
    const player = game.world.player;
    const pick6 = ['claw', 'horn', 'firesac', 'frost_b', 'eye', 'tentacle'];
    player.organs = pick6.map((id) => ({ id, level: 5, evolved: true, timer: 0.1 }));
    player.passives = ['fang', 'nerve', 'core', 'crystal', 'spirit', 'stomach'].map((id) => ({ id, level: 5 }));
    recalculateStatsAndGenes(game.world);
  });

  on('btnCheatStress', () => {
    if (game.getState() !== 'PLAYING') return;
    spawnStressEnemies(game.world, BALANCE.stressSpawnCount);
  });

  // 引 5 只精英：验证精英词缀与视觉
  on('btnCheatElite', () => {
    if (game.getState() !== 'PLAYING') return;
    spawnElites(game.world, 5, 420);
  });

  // 立即通关：验证胜利结算与精华入账
  on('btnCheatWin', () => {
    if (game.getState() !== 'PLAYING') return;
    game.world.bossesKilled = BALANCE.victoryBosses;
    game.world.events.onVictory?.();
  });
}
