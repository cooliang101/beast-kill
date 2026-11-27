// 顶部 HUD 与左下角器官槽（原 updateHudUI / updateHudNumbers 的移植）。
// 刷新策略：结构类（基因徽章/槽位）由 onStatsChanged 事件驱动；
// 数值类每帧调用但带变更守卫，避免无谓的 DOM 写入。

import { BALANCE } from '../config/balance';
import { ACTIVE_ORGANS } from '../config/organs';
import { PASSIVE_GENES } from '../config/passives';
import { GENE_TAGS } from '../config/genes';
import { BOND_DEFS, getGeneBondTier } from '../combat/synergy';
import { clearAndAppend, h } from './dom';
import { createOrganSvg } from './icons';
import type { World } from '../game/types';

function byId(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`缺少 DOM 节点 #${id}`);
  return el;
}

export class Hud {
  private readonly hud = byId('hud');
  private readonly stageBadge = byId('hudStageBadge');
  private readonly formName = byId('hudFormName');
  private readonly levelText = byId('hudLevel');
  private readonly geneBar = byId('geneAffinityBar');
  private readonly activeSlots = byId('activeSlots');
  private readonly passiveSlots = byId('passiveSlots');
  private readonly hpBar = byId('hpBar');
  private readonly hpText = byId('hpText');
  private readonly expBar = byId('expBar');
  private readonly expText = byId('expText');
  private readonly timerText = byId('hudTimer');
  private readonly killsText = byId('hudKills');
  private readonly bossesText = document.getElementById('hudBosses');
  private readonly dashBtn = document.getElementById('btnDash');
  private readonly dashCdBar = document.getElementById('dashCdBar');
  private readonly dashCdText = document.getElementById('dashCdText');
  private readonly bossWarning = byId('bossWarning');
  private readonly bossNameText = byId('bossNameText');

  private lastHpPct = -1;
  private lastHpText = '';
  private lastExpPct = -1;
  private lastExpText = '';
  private lastTimer = '';
  private lastKills = -1;
  private lastBosses = -1;
  private lastDashPct = -1;
  private lastDashText = '';

  constructor(private readonly world: World) {}

  show(): void {
    this.hud.classList.remove('hidden');
  }

  hide(): void {
    this.hud.classList.add('hidden');
  }

  /** 结构刷新：形态/等级徽章、基因亲和徽章、器官与被动槽位 */
  refreshStats(): void {
    const player = this.world.player;
    const stageLabels: Record<number, string> = { 1: '一阶幼兽', 2: '二阶凶兽', 3: '三阶灵兽', 4: '四阶神兽', 5: '五阶创世' };
    this.stageBadge.textContent = stageLabels[player.stage];
    this.formName.textContent = player.form.name;
    this.levelText.textContent = `Lv.${player.level}`;

    const geneBadges = Object.values(GENE_TAGS).map((gt) => {
      const val = player.geneCounts[gt.id] || 0;
      const tier = getGeneBondTier(player, gt.id);
      const bond = BOND_DEFS[gt.id];
      const stars = tier > 0 ? '★'.repeat(tier) : '';
      const tip = tier > 0
        ? `${bond.title}（${tier}阶）：${bond.tiers[tier - 1]}`
        : `${bond.title}：4/8/12 点亲和激活 1/2/3 阶法则`;
      return h(
        'span',
        {
          className: `badge-nowrap px-1.5 py-0.5 rounded-none text-[11px] font-bold flex items-center gap-0.5 ${val > 0 ? '' : 'opacity-45'}`,
          title: tip,
          style: {
            background: val > 0 ? gt.bg : 'rgba(30,41,59,0.5)',
            color: val > 0 ? gt.color : '#64748b',
            border: `1px solid ${tier > 0 ? gt.color : val > 0 ? gt.color + '66' : 'rgba(100,116,139,0.2)'}`,
          },
        },
        gt.name,
        h('b', null, val),
        stars ? h('span', 'text-[9px] text-amber-300', stars) : null,
      );
    });
    clearAndAppend(
      this.geneBar,
      h('span', 'text-[11px] text-amber-300/80 mr-1 font-bold badge-nowrap', '基因亲和:'),
      ...geneBadges,
    );

    const activeEls: HTMLElement[] = [];
    player.organs.slice(0, BALANCE.maxOrgans).forEach((o) => {
      const def = ACTIVE_ORGANS.find((a) => a.id === o.id);
      if (!def) return;
      activeEls.push(
        h(
          'div',
          {
            className: `w-8 h-8 rounded-none bg-slate-950 p-1 relative border ${o.evolved ? 'border-amber-400 shadow-[0_0_8px_#fbbf24]' : 'border-amber-500/40'}`,
            title: `${o.evolved ? def.synergyName : def.name} (Lv.${o.level})`,
          },
          createOrganSvg(def.id, def.color),
          h(
            'span',
            'absolute -bottom-1 -right-1 text-[9px] bg-slate-900 px-1 rounded-none font-bold text-amber-300',
            o.evolved ? '★' : o.level,
          ),
        ),
      );
    });
    while (activeEls.length < BALANCE.maxOrgans) {
      activeEls.push(
        h('div', {
          className: 'w-8 h-8 rounded-none bg-slate-950/60 border border-amber-500/20',
          title: '空器官槽位',
        }),
      );
    }
    clearAndAppend(this.activeSlots, ...activeEls);

    const passiveEls: HTMLElement[] = [];
    player.passives.slice(0, BALANCE.maxPassives).forEach((p) => {
      const def = PASSIVE_GENES.find((g) => g.id === p.id);
      if (!def) return;
      passiveEls.push(
        h(
          'div',
          {
            className: 'w-8 h-8 rounded-none bg-slate-950 p-1 relative border border-cyan-500/40',
            title: `${def.name} (Lv.${p.level})`,
          },
          createOrganSvg(def.id, def.color),
          h(
            'span',
            'absolute -bottom-1 -right-1 text-[9px] bg-slate-900 px-1 rounded-none font-bold text-cyan-300',
            p.level,
          ),
        ),
      );
    });
    while (passiveEls.length < BALANCE.maxPassives) {
      passiveEls.push(
        h('div', {
          className: 'w-8 h-8 rounded-none bg-slate-950/60 border border-cyan-500/20',
          title: '空基因槽位',
        }),
      );
    }
    clearAndAppend(this.passiveSlots, ...passiveEls);
  }

  /** 数值刷新：气血/经验/计时/击杀/霸主进度（带变更守卫） */
  updateNumbers(): void {
    const player = this.world.player;

    const hpPct = Math.max(0, Math.min(100, (player.hp / player.maxHp) * 100));
    const hpRounded = Math.round(hpPct * 10) / 10;
    if (hpRounded !== this.lastHpPct) {
      this.lastHpPct = hpRounded;
      this.hpBar.style.width = `${hpPct}%`;
    }
    const hpText = `${Math.ceil(player.hp)} / ${player.maxHp}`;
    if (hpText !== this.lastHpText) {
      this.lastHpText = hpText;
      this.hpText.textContent = hpText;
    }

    const expPct = Math.max(0, Math.min(100, (player.exp / player.expNext) * 100));
    const expRounded = Math.round(expPct * 10) / 10;
    if (expRounded !== this.lastExpPct) {
      this.lastExpPct = expRounded;
      this.expBar.style.width = `${expPct}%`;
    }
    const nextEvoLv = player.level < 5 ? 5 : player.level < 10 ? 10 : player.level < 15 ? 15 : player.level < 20 ? 20 : null;
    const expText = nextEvoLv !== null
      ? `吞噬基因 ${player.exp} / ${player.expNext} · 下阶蜕变 Lv.${nextEvoLv}`
      : `吞噬基因 ${player.exp} / ${player.expNext} · 已登顶`;
    if (expText !== this.lastExpText) {
      this.lastExpText = expText;
      this.expText.textContent = expText;
    }

    const mins = String(Math.floor(this.world.time / 60)).padStart(2, '0');
    const secs = String(Math.floor(this.world.time % 60)).padStart(2, '0');
    const timer = `${mins}:${secs}`;
    if (timer !== this.lastTimer) {
      this.lastTimer = timer;
      this.timerText.textContent = timer;
    }

    if (this.world.kills !== this.lastKills) {
      this.lastKills = this.world.kills;
      this.killsText.textContent = String(this.world.kills);
    }

    if (this.bossesText && this.world.bossesKilled !== this.lastBosses) {
      this.lastBosses = this.world.bossesKilled;
      this.bossesText.textContent = `${this.world.bossesKilled}/${BALANCE.victoryBosses}`;
    }

    if (this.dashCdText && this.dashCdBar && this.dashBtn) {
      const maxCd = Math.max(0.1, player.dashMaxCooldown || BALANCE.dashCooldown);
      const ready = player.dashCooldown <= 0;
      const pct = ready ? 100 : Math.max(0, Math.min(100, Math.round(((maxCd - player.dashCooldown) / maxCd) * 100)));
      const text = ready ? '就绪' : `${player.dashCooldown.toFixed(1)}s`;
      if (pct !== this.lastDashPct) {
        this.lastDashPct = pct;
        this.dashCdBar.style.width = `${pct}%`;
        this.dashCdBar.classList.toggle('bg-amber-400', ready);
        this.dashCdBar.classList.toggle('bg-slate-500', !ready);
        this.dashBtn.classList.toggle('opacity-70', !ready);
      }
      if (text !== this.lastDashText) {
        this.lastDashText = text;
        this.dashCdText.textContent = text;
        this.dashCdText.classList.toggle('text-emerald-300', ready);
        this.dashCdText.classList.toggle('text-slate-400', !ready);
      }
    }
  }

  showBossBanner(name: string): void {
    this.bossNameText.textContent = name;
    this.bossWarning.classList.remove('hidden');
    setTimeout(() => this.bossWarning.classList.add('hidden'), 4000);
  }
}
