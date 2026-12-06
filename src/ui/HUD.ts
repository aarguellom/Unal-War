import {
  BUILDING_SPECS,
  BuildingType,
  FACTION_META,
  Faction,
  TIER_SPECS,
  UNIT_SPECS,
  UnitType,
} from '../core/Config';
import { IconRenderer } from '../graphics/IconRenderer';
import { GameSnapshot } from '../net/Protocol';
import { NetRole } from '../net/PeerNetwork';

export interface HUDCallbacks {
  onSelectBuildMode: (type: BuildingType | null) => void;
  onTrainUnit: (buildingId: number, unitType: UnitType) => void;
  onUpgradeBase: (buildingId: number) => void;
  onToggleFog: () => void;
  onToggleMusic: () => void;
  onCenterBase: () => void;
  onRestart: () => void;
}

export class HUD {
  private topBar = document.getElementById('hud-top')!;
  private bottomBar = document.getElementById('hud-bottom')!;
  private factionPill = document.getElementById('hud-faction-pill')!;
  private netPill = document.getElementById('hud-net-pill')!;
  private goldEl = document.getElementById('res-gold')!;
  private stoneEl = document.getElementById('res-stone')!;
  private popEl = document.getElementById('res-pop')!;
  private tierEl = document.getElementById('res-tier')!;
  private timerEl = document.getElementById('hud-timer')!;
  private btnMusic = document.getElementById('btn-toggle-music')!;
  private btnFog = document.getElementById('btn-toggle-fow')!;
  private btnCenter = document.getElementById('btn-center-base')!;

  private portraitImg = document.getElementById('sel-portrait-img') as HTMLImageElement;
  private portraitPlaceholder = document.getElementById('sel-portrait-placeholder')!;
  private selTitle = document.getElementById('sel-title')!;
  private selSub = document.getElementById('sel-subtitle')!;
  private selDetails = document.getElementById('sel-details')!;
  private selQueue = document.getElementById('sel-queue')!;
  private actionsTitle = document.getElementById('actions-title')!;
  private buildHint = document.getElementById('build-hint')!;
  private actionsGrid = document.getElementById('actions-grid')!;
  private upgradeSlot = document.getElementById('upgrade-stamp-slot')!;
  private tooltipEl = document.getElementById('action-tooltip')!;

  private toastEl = document.getElementById('toast-banner')!;
  private toastTimeout: number | null = null;

  private gameOverOverlay = document.getElementById('gameover-overlay')!;
  private gameOverTitle = document.getElementById('gameover-title')!;
  private gameOverDesc = document.getElementById('gameover-desc')!;
  private btnRestart = document.getElementById('btn-restart')!;

  private callbacks: HUDCallbacks;
  private icons: IconRenderer;
  private lastActionKey = '';
  private lastUpgradeKey = '';
  private lastPortraitSrc = '';

  constructor(callbacks: HUDCallbacks, icons: IconRenderer) {
    this.callbacks = callbacks;
    this.icons = icons;
    this.btnMusic.addEventListener('click', () => this.callbacks.onToggleMusic());
    this.btnFog.addEventListener('click', () => this.callbacks.onToggleFog());
    this.btnCenter.addEventListener('click', () => this.callbacks.onCenterBase());
    this.btnRestart.addEventListener('click', () => this.callbacks.onRestart());
  }

  public show(faction: Faction, role: NetRole, roomCode: string): void {
    this.topBar.classList.remove('hidden');
    this.bottomBar.classList.remove('hidden');
    this.gameOverOverlay.classList.add('hidden');
    this.hideTooltip();

    document.body.classList.toggle('faction-police', faction === 'police');
    document.body.classList.toggle('faction-rebels', faction === 'rebels');

    this.factionPill.textContent = FACTION_META[faction].name;
    this.factionPill.classList.toggle('rebels', faction === 'rebels');

    if (role === 'offline') {
      this.netPill.textContent = 'VS IA';
    } else if (role === 'host') {
      this.netPill.textContent = `HOST ${roomCode}`;
    } else {
      this.netPill.textContent = `SALA ${roomCode}`;
    }
    this.lastActionKey = '';
    this.lastUpgradeKey = '';
  }

  public hide(): void {
    this.topBar.classList.add('hidden');
    this.bottomBar.classList.add('hidden');
    this.gameOverOverlay.classList.add('hidden');
    this.hideTooltip();
  }

  public setFogLabel(enabled: boolean): void {
    this.btnFog.textContent = enabled ? 'Niebla: ON' : 'Niebla: OFF';
  }

  public setMusicLabel(enabled: boolean): void {
    this.btnMusic.textContent = enabled ? '♪ ON' : '♪ OFF';
  }

  public showToast(msg: string): void {
    this.toastEl.textContent = msg;
    this.toastEl.classList.remove('hidden');
    if (this.toastTimeout) window.clearTimeout(this.toastTimeout);
    this.toastTimeout = window.setTimeout(() => {
      this.toastEl.classList.add('hidden');
    }, 2800);
  }

  public showGameOver(winner: Faction, myFaction: Faction): void {
    this.gameOverOverlay.classList.remove('hidden');
    this.hideTooltip();
    const won = winner === myFaction;
    this.gameOverTitle.textContent = won ? '¡VICTORIA!' : 'DERROTA';
    this.gameOverTitle.style.color = won ? '#007a3d' : '#a9201a';
    this.gameOverDesc.textContent = won
      ? `¡${FACTION_META[myFaction].name} ha tomado el control total en UNAL WAR!`
      : `Tu base principal fue destruida por ${FACTION_META[winner].name}.`;
  }

  private setPortrait(src: string): void {
    if (src === this.lastPortraitSrc) return;
    this.lastPortraitSrc = src;
    if (src) {
      this.portraitImg.src = src;
      this.portraitImg.style.display = 'block';
      this.portraitPlaceholder.style.display = 'none';
    } else {
      this.portraitImg.style.display = 'none';
      this.portraitPlaceholder.style.display = 'block';
    }
  }

  private showTooltip(anchor: HTMLElement, html: string): void {
    this.tooltipEl.innerHTML = html;
    this.tooltipEl.classList.remove('hidden');
    const rect = anchor.getBoundingClientRect();
    const ttRect = this.tooltipEl.getBoundingClientRect();
    const left = Math.max(
      10,
      Math.min(window.innerWidth - ttRect.width - 10, rect.left + rect.width * 0.5 - ttRect.width * 0.5)
    );
    const top = Math.max(60, rect.top - ttRect.height - 10);
    this.tooltipEl.style.left = `${left}px`;
    this.tooltipEl.style.top = `${top}px`;
  }

  private hideTooltip(): void {
    this.tooltipEl.classList.add('hidden');
  }

  public update(
    snap: GameSnapshot,
    myFaction: Faction,
    selectedUnitIds: number[],
    selectedBuildingId: number | null,
    buildMode: BuildingType | null
  ): void {
    const econ = snap.economies[myFaction];
    this.goldEl.textContent = String(econ.gold);
    this.stoneEl.textContent = String(econ.stone);
    this.popEl.textContent = `${econ.pop} / ${econ.popMax}`;

    // Stamped Tier Badge in Top Bar
    const roman = econ.tier === 3 ? 'NIVEL III ★' : econ.tier === 2 ? 'NIVEL II' : 'NIVEL I';
    this.tierEl.textContent = roman;
    this.tierEl.className = `tier-stamp tier-${econ.tier}`;

    const mins = Math.floor(snap.elapsed / 60);
    const secs = Math.floor(snap.elapsed % 60);
    this.timerEl.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

    const selectedUnits = snap.units.filter(
      (u) => selectedUnitIds.includes(u.id) && u.state !== 'dead'
    );
    const selectedBld =
      selectedBuildingId !== null
        ? snap.buildings.find((b) => b.id === selectedBuildingId) ?? null
        : null;
    const myBase = snap.buildings.find((b) => b.faction === myFaction && b.type === 'base') ?? null;

    // 1. Update Dossier Selection Card + 3D Portrait
    this.selQueue.classList.add('hidden');
    if (selectedBld) {
      const bSpec = BUILDING_SPECS[selectedBld.type];
      const pct = Math.round((selectedBld.hp / selectedBld.maxHp) * 100);
      this.setPortrait(this.icons.getBuildingIcon(selectedBld.faction, selectedBld.type));
      this.selTitle.textContent =
        selectedBld.type === 'base'
          ? `${bSpec.names[selectedBld.faction]} (N.${selectedBld.tier})`
          : bSpec.names[selectedBld.faction];
      this.selSub.textContent = selectedBld.built
        ? FACTION_META[selectedBld.faction].shortName
        : `En obra (${Math.round(selectedBld.buildProgress * 100)}%)`;
      this.selDetails.innerHTML = `
        <div class="hp-bar-outer"><div class="hp-bar-inner" style="width:${pct}%"></div></div>
        <div>HP: <b>${selectedBld.hp}/${selectedBld.maxHp}</b></div>
        <div style="color:#4e473c;font-size:10px;margin-top:2px;">${bSpec.desc[selectedBld.faction]}</div>
      `;
      const queueParts: string[] = [];
      if (selectedBld.upgradingToTier) {
        queueParts.push(
          `ASCENSO TIER ${selectedBld.upgradingToTier}: ${Math.round(selectedBld.upgradeProgress * 100)}%`
        );
      }
      if (selectedBld.trainQueue.length > 0) {
        const curName = UNIT_SPECS[selectedBld.trainQueue[0]].names[selectedBld.faction];
        const prog = Math.round(selectedBld.trainProgress * 100);
        queueParts.push(`${curName} ${prog}% [${selectedBld.trainQueue.length}/5]`);
      }
      if (queueParts.length > 0) {
        this.selQueue.classList.remove('hidden');
        this.selQueue.textContent = queueParts.join(' • ');
      }
    } else if (selectedUnits.length === 1) {
      const u = selectedUnits[0];
      const uSpec = UNIT_SPECS[u.type];
      const pct = Math.round((u.hp / u.maxHp) * 100);
      const dmg = Math.round(
        uSpec.damage * TIER_SPECS[econ.tier].unitDmgMult * (econ.hasTech ? 1.2 : 1)
      );
      this.setPortrait(this.icons.getUnitIcon(u.faction, u.type));
      this.selTitle.textContent = uSpec.names[u.faction];
      this.selSub.textContent = translateState(u.state);
      const carryText =
        u.carryAmount > 0 && u.carryType
          ? ` • +${u.carryAmount} ${u.carryType === 'gold' ? 'Oro' : 'Piedra'}`
          : '';
      this.selDetails.innerHTML = `
        <div class="hp-bar-outer"><div class="hp-bar-inner" style="width:${pct}%"></div></div>
        <div>HP: <b>${u.hp}/${u.maxHp}</b> • Daño: <b>${dmg}</b>${carryText}</div>
        <div style="color:#4e473c;font-size:10px;margin-top:2px;">${uSpec.desc[u.faction]}</div>
      `;
    } else if (selectedUnits.length > 1) {
      const workers = selectedUnits.filter((u) => u.type === 'worker').length;
      const melee = selectedUnits.filter((u) => u.type === 'melee').length;
      const ranged = selectedUnits.filter((u) => u.type === 'ranged').length;
      const siege = selectedUnits.filter((u) => u.type === 'siege').length;
      const lead = selectedUnits[0];
      this.setPortrait(this.icons.getUnitIcon(lead.faction, lead.type));
      this.selTitle.textContent = `ESCUADRÓN (${selectedUnits.length})`;
      this.selSub.textContent = 'Clic derecho: mover / atacar';
      this.selDetails.innerHTML = `
        <div>Recol: <b>${workers}</b> • Melee: <b>${melee}</b></div>
        <div>Rango: <b>${ranged}</b> • Asedio: <b>${siege}</b></div>
      `;
    } else {
      this.setPortrait(this.icons.getBuildingIcon(myFaction, 'base'));
      this.selTitle.textContent = BUILDING_SPECS.base.names[myFaction];
      this.selSub.textContent = TIER_SPECS[econ.tier].names[myFaction];
      this.selDetails.innerHTML = `
        <div style="color:#4e473c;font-size:10.5px;line-height:1.35;">
          Clic en tu Base, CAI/Facultad o aldeanos para dar órdenes.
        </div>
      `;
    }

    // 2. Render Always-Visible Signature ASCENSO TIER Stamp Card (Right column of center panel)
    const upgProgPct = myBase?.upgradingToTier ? Math.round(myBase.upgradeProgress * 100) : 0;
    const upgradeKey = [
      myBase ? myBase.id : 0,
      econ.tier,
      myBase?.upgradingToTier ?? 0,
      Math.floor(upgProgPct / 5),
      Math.floor(econ.gold / 10),
      Math.floor(econ.stone / 10),
    ].join('|');

    if (upgradeKey !== this.lastUpgradeKey) {
      this.lastUpgradeKey = upgradeKey;
      this.renderUpgradeStamp(myBase, myFaction, econ);
    }

    // 3. Render Contextual 3D Thumbnail Grid
    const modeKey = [
      selectedBld
        ? `B:${selectedBld.id}:${selectedBld.built}:${selectedBld.tier}`
        : 'B:none',
      selectedUnits.some((u) => u.type === 'worker') ? 'W:1' : 'W:0',
      `BM:${buildMode ?? 'none'}`,
      `G:${Math.floor(econ.gold / 5)}`,
      `S:${Math.floor(econ.stone / 5)}`,
      `T:${econ.hasTech ? 1 : 0}:${econ.tier}`,
      `P:${econ.pop >= econ.popMax ? 1 : 0}`,
    ].join('|');

    if (modeKey === this.lastActionKey) return;
    this.lastActionKey = modeKey;
    this.actionsGrid.innerHTML = '';
    this.hideTooltip();

    if (buildMode === 'wall') {
      this.buildHint.textContent = 'Arrastra clic izq para vallas pegadas • Clic der cancela';
    } else if (buildMode === 'gate') {
      this.buildHint.textContent = 'Clic izq libre o sobre valla propia • Clic der cancela';
    } else if (buildMode) {
      this.buildHint.textContent = 'Clic izq para construir • Clic der / ESC cancela';
    } else {
      this.buildHint.textContent = '';
    }

    // Case A: Own built building with trainable units
    if (selectedBld && selectedBld.faction === myFaction && selectedBld.built) {
      const bSpec = BUILDING_SPECS[selectedBld.type];
      if (bSpec.trainable.length > 0) {
        this.actionsTitle.textContent = `ENTRENAR — ${bSpec.names[myFaction]}`;
        for (const uType of bSpec.trainable) {
          const uSpec = UNIT_SPECS[uType];
          const lockedByTier = Boolean(uSpec.requiresTier && econ.tier < uSpec.requiresTier);
          const lockedByTech = Boolean(uSpec.requiresTech && !econ.hasTech && econ.tier < 2);
          const locked = lockedByTier || lockedByTech;
          const lockShort = lockedByTier ? `TIER ${uSpec.requiresTier}` : 'TIER 2';
          const lockLong = lockedByTier
            ? `Requiere mejorar la Base a Tier ${uSpec.requiresTier}`
            : `Requiere Base Tier 2 o ${BUILDING_SPECS.tech.names[myFaction]}`;
          const canAfford =
            econ.gold >= uSpec.costGold && econ.stone >= uSpec.costStone && econ.pop < econ.popMax;

          const btn = document.createElement('button');
          btn.className = 'action-card';
          btn.disabled = locked || !canAfford;

          const costHtml = [
            uSpec.costGold > 0 ? `<span class="cost-gold">●${uSpec.costGold}</span>` : '',
            uSpec.costStone > 0 ? `<span class="cost-stone">◆${uSpec.costStone}</span>` : '',
          ]
            .filter(Boolean)
            .join('');

          btn.innerHTML = `
            ${locked ? `<span class="action-lock-tag">${lockShort}</span>` : ''}
            <span class="action-cost-tag">${costHtml}</span>
            <img class="action-thumb" src="${this.icons.getUnitIcon(myFaction, uType)}" alt="${uSpec.names[myFaction]}" />
            <span class="action-label">${uSpec.names[myFaction]}</span>
          `;

          const ttHtml = `
            <strong>${uSpec.names[myFaction]} (${uSpec.trainTime}s)</strong>
            <div>${uSpec.desc[myFaction]}</div>
            <div class="tt-cost">HP: ${Math.round(uSpec.maxHp * TIER_SPECS[econ.tier].unitHpMult)} • Daño: ${Math.round(uSpec.damage * TIER_SPECS[econ.tier].unitDmgMult * (econ.hasTech ? 1.2 : 1))}</div>
            ${locked ? `<div class="tt-lock">🔒 ${lockLong}</div>` : ''}
          `;
          btn.addEventListener('mouseenter', () => this.showTooltip(btn, ttHtml));
          btn.addEventListener('mouseleave', () => this.hideTooltip());
          btn.addEventListener('click', () => this.callbacks.onTrainUnit(selectedBld.id, uType));
          this.actionsGrid.appendChild(btn);
        }
        return;
      }
    }

    // Case B: 3x2 Construction Grid with real 3D building thumbnails!
    this.actionsTitle.textContent = 'PLANO DE CONSTRUCCIÓN';
    const shortBldNames: Record<BuildingType, Record<Faction, string>> = {
      base: { police: 'Estación', rebels: 'Plaza Che' },
      house: { police: 'Casa', rebels: 'Casa' },
      depot: { police: 'Acopio', rebels: 'Acopio' },
      barracks: { police: 'CAI', rebels: 'Facultad' },
      tech: { police: 'Armería', rebels: 'Caleta' },
      wall: { police: 'Valla', rebels: 'Barricada' },
      gate: { police: 'Puerta', rebels: 'Portón' },
    };
    const buildables: BuildingType[] = ['house', 'depot', 'barracks', 'tech', 'wall', 'gate'];
    for (const bType of buildables) {
      const spec = BUILDING_SPECS[bType];
      const canAfford = econ.gold >= spec.costGold && econ.stone >= spec.costStone;
      const btn = document.createElement('button');
      btn.className = `action-card${buildMode === bType ? ' active-build' : ''}`;
      btn.disabled = !canAfford;

      const costHtml = [
        spec.costGold > 0 ? `<span class="cost-gold">●${spec.costGold}</span>` : '',
        spec.costStone > 0 ? `<span class="cost-stone">◆${spec.costStone}</span>` : '',
      ]
        .filter(Boolean)
        .join('');

      btn.innerHTML = `
        <span class="action-cost-tag">${costHtml}</span>
        <img class="action-thumb" src="${this.icons.getBuildingIcon(myFaction, bType)}" alt="${spec.names[myFaction]}" />
        <span class="action-label">${shortBldNames[bType][myFaction]}</span>
      `;

      const ttHtml = `
        <strong>${spec.names[myFaction]}</strong>
        <div>${spec.desc[myFaction]}</div>
        <div class="tt-cost">${spec.costGold > 0 ? `● ${spec.costGold} Oro ` : ''}${spec.costStone > 0 ? `◆ ${spec.costStone} Piedra` : ''}</div>
      `;
      btn.addEventListener('mouseenter', () => this.showTooltip(btn, ttHtml));
      btn.addEventListener('mouseleave', () => this.hideTooltip());
      btn.addEventListener('click', () => {
        this.callbacks.onSelectBuildMode(buildMode === bType ? null : bType);
      });
      this.actionsGrid.appendChild(btn);
    }
  }

  private renderUpgradeStamp(
    myBase: GameSnapshot['buildings'][number] | null,
    myFaction: Faction,
    econ: GameSnapshot['economies'][Faction]
  ): void {
    this.upgradeSlot.innerHTML = '';
    const btn = document.createElement('button');

    if (econ.tier >= 3) {
      btn.className = 'ascenso-card max-tier';
      btn.disabled = true;
      btn.innerHTML = `
        <div class="ascenso-stamp-box">
          <div class="ascenso-title">TIER III<br/>★★★</div>
        </div>
        <div class="ascenso-bonus">3 PISOS<br/>+55% HP/DAÑO</div>
        <div class="ascenso-cost">MÁXIMO</div>
      `;
      this.upgradeSlot.appendChild(btn);
      return;
    }

    const nextTier = (econ.tier + 1) as 2 | 3;
    const tSpec = TIER_SPECS[nextTier];
    const isUpgrading = Boolean(myBase?.upgradingToTier);
    const pct = isUpgrading && myBase ? Math.round(myBase.upgradeProgress * 100) : 0;
    const canAfford = Boolean(myBase) && econ.gold >= tSpec.costGold && econ.stone >= tSpec.costStone;
    const buffPct = Math.round((tSpec.unitHpMult - 1) * 100);

    btn.className = `ascenso-card${canAfford && !isUpgrading ? ' ready-glow' : ''}`;
    btn.disabled = !myBase || isUpgrading || !canAfford;
    btn.innerHTML = `
      <div class="ascenso-stamp-box">
        <div class="ascenso-title">${isUpgrading ? `SUBIENDO<br/>${pct}%` : `ASCENSO<br/>TIER ${nextTier === 2 ? 'II' : 'III'}`}</div>
      </div>
      <div class="ascenso-bonus">+1 PISO BASE<br/>+${buffPct}% HP/DAÑO</div>
      <div class="ascenso-cost">●${tSpec.costGold} ◆${tSpec.costStone}</div>
    `;

    const ttHtml = `
      <strong>${tSpec.names[myFaction]} (${tSpec.researchTime}s)</strong>
      <div>Añade 1 piso nuevo a tu Base (+${tSpec.baseHpBonus} HP) y sube todas tus tropas a +${buffPct}% vida y daño.${nextTier === 3 ? ' ¡Desbloquea Tanqueta ESMAD / Camión Ariete!' : ''}</div>
      <div class="tt-cost">● ${tSpec.costGold} Oro • ◆ ${tSpec.costStone} Piedra</div>
    `;
    btn.addEventListener('mouseenter', () => this.showTooltip(btn, ttHtml));
    btn.addEventListener('mouseleave', () => this.hideTooltip());
    btn.addEventListener('click', () => {
      if (myBase) this.callbacks.onUpgradeBase(myBase.id);
    });
    this.upgradeSlot.appendChild(btn);
  }
}

function translateState(state: string): string {
  switch (state) {
    case 'idle':
      return 'En espera';
    case 'walk':
      return 'Moviéndose';
    case 'gather':
      return 'Minando';
    case 'return':
      return 'Entregando';
    case 'build':
      return 'Construyendo';
    case 'attack':
      return 'En combate';
    default:
      return state;
  }
}
