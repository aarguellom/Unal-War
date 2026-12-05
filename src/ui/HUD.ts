import {
  BUILDING_SPECS,
  BuildingType,
  FACTION_META,
  Faction,
  TIER_SPECS,
  UNIT_SPECS,
  UnitType,
} from '../core/Config';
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

  private selTitle = document.getElementById('sel-title')!;
  private selSub = document.getElementById('sel-subtitle')!;
  private selDetails = document.getElementById('sel-details')!;
  private selQueue = document.getElementById('sel-queue')!;
  private actionsTitle = document.getElementById('actions-title')!;
  private buildHint = document.getElementById('build-hint')!;
  private actionsGrid = document.getElementById('actions-grid')!;

  private toastEl = document.getElementById('toast-banner')!;
  private toastTimeout: number | null = null;

  private gameOverOverlay = document.getElementById('gameover-overlay')!;
  private gameOverTitle = document.getElementById('gameover-title')!;
  private gameOverDesc = document.getElementById('gameover-desc')!;
  private btnRestart = document.getElementById('btn-restart')!;

  private callbacks: HUDCallbacks;
  private lastActionKey = '';

  constructor(callbacks: HUDCallbacks) {
    this.callbacks = callbacks;
    this.btnMusic.addEventListener('click', () => this.callbacks.onToggleMusic());
    this.btnFog.addEventListener('click', () => this.callbacks.onToggleFog());
    this.btnCenter.addEventListener('click', () => this.callbacks.onCenterBase());
    this.btnRestart.addEventListener('click', () => this.callbacks.onRestart());
  }

  public show(faction: Faction, role: NetRole, roomCode: string): void {
    this.topBar.classList.remove('hidden');
    this.bottomBar.classList.remove('hidden');
    this.gameOverOverlay.classList.add('hidden');

    this.factionPill.textContent = FACTION_META[faction].name;
    this.factionPill.classList.toggle('rebels', faction === 'rebels');

    if (role === 'offline') {
      this.netPill.textContent = 'PRÁCTICA VS IA';
    } else if (role === 'host') {
      this.netPill.textContent = `ONLINE 1v1 • HOST (${roomCode})`;
    } else {
      this.netPill.textContent = `ONLINE 1v1 • SALA ${roomCode}`;
    }
    this.lastActionKey = '';
  }

  public hide(): void {
    this.topBar.classList.add('hidden');
    this.bottomBar.classList.add('hidden');
    this.gameOverOverlay.classList.add('hidden');
  }

  public setFogLabel(enabled: boolean): void {
    this.btnFog.textContent = enabled ? 'Niebla: ON' : 'Niebla: OFF';
  }

  public setMusicLabel(enabled: boolean): void {
    this.btnMusic.textContent = enabled ? 'Música: ON' : 'Música: OFF';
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
    const won = winner === myFaction;
    this.gameOverTitle.textContent = won ? '¡VICTORIA!' : 'DERROTA';
    this.gameOverTitle.style.color = won ? '#4ef28a' : '#ff5a45';
    this.gameOverDesc.textContent = won
      ? `¡${FACTION_META[myFaction].name} ha tomado el control total de Ciudad Blanca!`
      : `Tu base principal fue destruida por ${FACTION_META[winner].name}.`;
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
    this.tierEl.textContent =
      econ.tier === 3 ? 'Tier 3 ★★★' : econ.tier === 2 ? 'Tier 2 ★' : 'Tier 1';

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

    // 1. Update Selection Details Panel
    this.selQueue.classList.add('hidden');
    if (selectedBld) {
      const bSpec = BUILDING_SPECS[selectedBld.type];
      const pct = Math.round((selectedBld.hp / selectedBld.maxHp) * 100);
      this.selTitle.textContent =
        selectedBld.type === 'base'
          ? `${bSpec.names[selectedBld.faction]} (Nivel ${selectedBld.tier})`
          : bSpec.names[selectedBld.faction];
      this.selSub.textContent = selectedBld.built
        ? FACTION_META[selectedBld.faction].shortName
        : `En construcción (${Math.round(selectedBld.buildProgress * 100)}%)`;
      this.selDetails.innerHTML = `
        <div class="hp-bar-outer"><div class="hp-bar-inner" style="width:${pct}%"></div></div>
        <div>HP: <b>${selectedBld.hp} / ${selectedBld.maxHp}</b></div>
        <div style="color:#9aa6b6;font-size:11px;margin-top:4px;">${bSpec.desc[selectedBld.faction]}</div>
      `;
      const queueParts: string[] = [];
      if (selectedBld.upgradingToTier) {
        queueParts.push(
          `Mejorando a Tier ${selectedBld.upgradingToTier} (${Math.round(selectedBld.upgradeProgress * 100)}%)`
        );
      }
      if (selectedBld.trainQueue.length > 0) {
        const curName = UNIT_SPECS[selectedBld.trainQueue[0]].names[selectedBld.faction];
        const prog = Math.round(selectedBld.trainProgress * 100);
        queueParts.push(`Entrenando: ${curName} (${prog}%) [${selectedBld.trainQueue.length}/5]`);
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
      this.selTitle.textContent = uSpec.names[u.faction];
      this.selSub.textContent = `Estado: ${translateState(u.state)}`;
      const carryText =
        u.carryAmount > 0 && u.carryType
          ? ` • Cargando ${u.carryAmount} ${u.carryType === 'gold' ? 'Oro' : 'Piedra'}`
          : '';
      this.selDetails.innerHTML = `
        <div class="hp-bar-outer"><div class="hp-bar-inner" style="width:${pct}%"></div></div>
        <div>HP: <b>${u.hp}/${u.maxHp}</b> • Daño: <b>${dmg}</b>${carryText}</div>
        <div style="color:#9aa6b6;font-size:11px;margin-top:4px;">${uSpec.desc[u.faction]}</div>
      `;
    } else if (selectedUnits.length > 1) {
      const workers = selectedUnits.filter((u) => u.type === 'worker').length;
      const melee = selectedUnits.filter((u) => u.type === 'melee').length;
      const ranged = selectedUnits.filter((u) => u.type === 'ranged').length;
      this.selTitle.textContent = `Escuadrón (${selectedUnits.length} unidades)`;
      this.selSub.textContent = 'Clic derecho para mover / atacar';
      this.selDetails.innerHTML = `
        <div>Recolectores: <b>${workers}</b> • Melee: <b>${melee}</b> • Rango: <b>${ranged}</b></div>
        <div style="color:#9aa6b6;font-size:11px;margin-top:6px;">
          Haz clic derecho en una Mina para recolectar o sobre enemigos para atacar en grupo.
        </div>
      `;
    } else {
      this.selTitle.textContent = 'Sin selección';
      this.selSub.textContent = 'Selecciona unidades o edificios';
      this.selDetails.innerHTML = `
        <div style="color:#9aa6b6;font-size:11.5px;line-height:1.55;">
          • Selecciona tus <b>Recolectores</b> y haz clic derecho en las minas de <b>Oro</b> o <b>Piedra</b>.<br/>
          • Construye un <b>${BUILDING_SPECS.barracks.names[myFaction]}</b> para entrenar tropas de combate.
        </div>
      `;
    }

    // 2. Render Contextual Action Buttons (rebuild DOM only when state key changes!)
    const modeKey = [
      selectedBld
        ? `B:${selectedBld.id}:${selectedBld.built}:${selectedBld.tier}:${selectedBld.upgradingToTier ?? 0}`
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

    if (buildMode === 'wall') {
      this.buildHint.textContent = 'Mantén Clic Izq y arrastra para trazar varias vallas • Clic Der / ESC cancela';
    } else if (buildMode === 'gate') {
      this.buildHint.textContent = 'Clic Izq en espacio libre o sobre una valla propia para poner Puerta';
    } else if (buildMode) {
      this.buildHint.textContent = 'Clic Izq en terreno verde para construir • Clic Der o ESC cancela';
    } else {
      this.buildHint.textContent = '';
    }

    // Case A: Own built building with trainable units (or Base upgrade)
    if (selectedBld && selectedBld.faction === myFaction && selectedBld.built) {
      const bSpec = BUILDING_SPECS[selectedBld.type];
      if (bSpec.trainable.length > 0) {
        this.actionsTitle.textContent =
          selectedBld.type === 'base'
            ? `${bSpec.names[myFaction]} — Entrenar y Mejorar Base`
            : `Entrenar en ${bSpec.names[myFaction]}`;
        for (const uType of bSpec.trainable) {
          const uSpec = UNIT_SPECS[uType];
          const locked = Boolean(uSpec.requiresTech && !econ.hasTech && econ.tier < 2);
          const canAfford =
            econ.gold >= uSpec.costGold && econ.stone >= uSpec.costStone && econ.pop < econ.popMax;
          const btn = document.createElement('button');
          btn.className = 'action-card';
          btn.disabled = locked || !canAfford;
          btn.innerHTML = `
            <div class="action-title"><span>${uSpec.names[myFaction]}</span><span>${uSpec.trainTime}s</span></div>
            <div class="action-desc">${uSpec.desc[myFaction]}</div>
            <div class="action-cost">
              ${uSpec.costGold > 0 ? `<span class="cost-gold">● ${uSpec.costGold} Oro</span>` : ''}
              ${uSpec.costStone > 0 ? `<span class="cost-stone">■ ${uSpec.costStone} Piedra</span>` : ''}
              ${locked ? `<span class="cost-lock">Requiere Tier 2 o ${BUILDING_SPECS.tech.names[myFaction]}</span>` : ''}
            </div>
          `;
          btn.addEventListener('click', () => this.callbacks.onTrainUnit(selectedBld.id, uType));
          this.actionsGrid.appendChild(btn);
        }

        // Base Tier Upgrade Button (AoE2 Age Up!)
        if (selectedBld.type === 'base') {
          const upBtn = document.createElement('button');
          upBtn.className = 'action-card';
          if (econ.tier >= 3) {
            upBtn.disabled = true;
            upBtn.innerHTML = `
              <div class="action-title"><span>Base Nivel Máximo</span><span>★★★</span></div>
              <div class="action-desc">3 pisos completos • Tropas +55% HP y Daño</div>
              <div class="action-cost"><span class="cost-gold">Tier 3 Alcanzado</span></div>
            `;
          } else {
            const nextTier = (econ.tier + 1) as 2 | 3;
            const tSpec = TIER_SPECS[nextTier];
            const isUpgrading = selectedBld.upgradingToTier !== null;
            const canAfford = econ.gold >= tSpec.costGold && econ.stone >= tSpec.costStone;
            const pct = Math.round((tSpec.unitHpMult - 1) * 100);
            upBtn.disabled = isUpgrading || !canAfford;
            upBtn.style.borderColor = canAfford && !isUpgrading ? 'rgba(245, 197, 66, 0.7)' : '';
            upBtn.innerHTML = `
              <div class="action-title">
                <span>${isUpgrading ? `Mejorando a Tier ${nextTier}...` : `⬆ Mejorar a Tier ${nextTier}`}</span>
                <span>${tSpec.researchTime}s</span>
              </div>
              <div class="action-desc">+1 Piso, +${tSpec.baseHpBonus} HP Base y Tropas +${pct}% HP/Daño</div>
              <div class="action-cost">
                <span class="cost-gold">● ${tSpec.costGold} Oro</span>
                <span class="cost-stone">■ ${tSpec.costStone} Piedra</span>
              </div>
            `;
            upBtn.addEventListener('click', () => this.callbacks.onUpgradeBase(selectedBld.id));
          }
          this.actionsGrid.appendChild(upBtn);
        }
        return;
      }
    }

    // Case B: Show Construction Menu (always available for workers or quick-build)
    this.actionsTitle.textContent = 'Construir Edificios (Asigna Recolector)';
    const buildables: BuildingType[] = ['depot', 'barracks', 'tech', 'wall', 'gate'];
    for (const bType of buildables) {
      const spec = BUILDING_SPECS[bType];
      const canAfford = econ.gold >= spec.costGold && econ.stone >= spec.costStone;
      const btn = document.createElement('button');
      btn.className = `action-card${buildMode === bType ? ' active-build' : ''}`;
      btn.disabled = !canAfford;
      btn.innerHTML = `
        <div class="action-title"><span>${spec.names[myFaction]}</span></div>
        <div class="action-desc">${spec.desc[myFaction]}</div>
        <div class="action-cost">
          ${spec.costGold > 0 ? `<span class="cost-gold">● ${spec.costGold} Oro</span>` : ''}
          ${spec.costStone > 0 ? `<span class="cost-stone">■ ${spec.costStone} Piedra</span>` : ''}
        </div>
      `;
      btn.addEventListener('click', () => {
        this.callbacks.onSelectBuildMode(buildMode === bType ? null : bType);
      });
      this.actionsGrid.appendChild(btn);
    }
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
      return 'Entregando recurso';
    case 'build':
      return 'Construyendo';
    case 'attack':
      return 'En combate';
    default:
      return state;
  }
}
