import Peer, { DataConnection } from 'peerjs';
import { Faction } from '../core/Config';
import { GameCommand, GameSnapshot, NetPacket } from './Protocol';

const PEER_PREFIX = 'cb-unal-rts-v1-';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};

export type NetRole = 'offline' | 'host' | 'client';

export interface PeerCallbacks {
  onStatus: (msg: string, roomCode?: string) => void;
  onStartMatch: (role: NetRole, myFaction: Faction) => void;
  onRemoteCommand: (cmd: GameCommand) => void;
  onSnapshot: (snap: GameSnapshot) => void;
  onDisconnect: (reason: string) => void;
}

export class PeerNetwork {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  public role: NetRole = 'offline';
  public roomCode = '';
  private callbacks: PeerCallbacks;

  constructor(callbacks: PeerCallbacks) {
    this.callbacks = callbacks;
  }

  private generateShortCode(): string {
    const num = Math.floor(1000 + Math.random() * 9000);
    return `UN-${num}`;
  }

  public hostGame(hostFaction: Faction): void {
    this.destroy();
    this.role = 'host';
    this.roomCode = this.generateShortCode();
    const peerId = `${PEER_PREFIX}${this.roomCode}`;

    this.callbacks.onStatus('Creando sala P2P en WebRTC...');

    this.peer = new Peer(peerId, {
      debug: 0,
      config: RTC_CONFIG,
    });

    this.peer.on('open', () => {
      this.callbacks.onStatus(
        'Sala abierta. Comparte este código con tu oponente para iniciar el 1v1:',
        this.roomCode
      );
    });

    this.peer.on('connection', (connection) => {
      if (this.conn) {
        connection.close();
        return;
      }
      this.conn = connection;
      this.setupConnectionEvents(hostFaction);
    });

    this.peer.on('error', (err) => {
      this.callbacks.onStatus(`Error P2P (${err.type}): intenta nuevamente o juega vs IA.`);
    });
  }

  public joinGame(rawCode: string): void {
    const code = rawCode.trim().toUpperCase();
    if (!code) {
      this.callbacks.onStatus('Escribe el código de sala del anfitrión (ej. UN-4821).');
      return;
    }

    this.destroy();
    this.role = 'client';
    this.roomCode = code;
    this.callbacks.onStatus(`Conectando a sala ${code}...`);

    this.peer = new Peer({ debug: 0, config: RTC_CONFIG });

    this.peer.on('open', () => {
      const targetId = `${PEER_PREFIX}${code}`;
      this.conn = this.peer!.connect(targetId, { reliable: true });
      this.setupConnectionEvents();
    });

    this.peer.on('error', (err) => {
      this.callbacks.onStatus(`No se pudo conectar (${err.type}). Verifica el código ${code}.`);
    });
  }

  private setupConnectionEvents(hostFaction?: Faction): void {
    if (!this.conn) return;

    this.conn.on('open', () => {
      if (this.role === 'host' && hostFaction) {
        const guestFaction: Faction = hostFaction === 'police' ? 'rebels' : 'police';
        this.send({ kind: 'START', hostFaction, guestFaction });
        this.callbacks.onStartMatch('host', hostFaction);
      } else if (this.role === 'client') {
        this.send({ kind: 'HELLO' });
      }
    });

    this.conn.on('data', (raw) => {
      const pkt = raw as NetPacket;
      if (!pkt || !pkt.kind) return;

      if (pkt.kind === 'START' && this.role === 'client') {
        this.callbacks.onStartMatch('client', pkt.guestFaction);
      } else if (pkt.kind === 'CMD' && this.role === 'host') {
        this.callbacks.onRemoteCommand(pkt.command);
      } else if (pkt.kind === 'SNAPSHOT' && this.role === 'client') {
        this.callbacks.onSnapshot(pkt.snapshot);
      }
    });

    this.conn.on('close', () => {
      this.callbacks.onDisconnect('El otro jugador se desconectó de la partida P2P.');
    });

    this.conn.on('error', () => {
      this.callbacks.onDisconnect('Se perdió la conexión WebRTC.');
    });
  }

  public sendCommand(command: GameCommand): void {
    if (this.role === 'client') {
      this.send({ kind: 'CMD', command });
    }
  }

  public sendSnapshot(snapshot: GameSnapshot): void {
    if (this.role === 'host') {
      this.send({ kind: 'SNAPSHOT', snapshot });
    }
  }

  private send(packet: NetPacket): void {
    if (this.conn && this.conn.open) {
      this.conn.send(packet);
    }
  }

  public destroy(): void {
    if (this.conn) {
      try {
        this.conn.close();
      } catch {
        // ignore
      }
      this.conn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
    this.role = 'offline';
  }
}
