/**
 * Focused Track Bus & AUX Send Routing Service extracted from MidiEngine (WEB-ARCH-001).
 * Provides deterministic gain staging across Drum, Bass, Synth subgroups, Master, and AUX 1-4.
 */

export type SubgroupBusId = 'drum_bus' | 'bass_bus' | 'synth_bus' | 'master';
export type AuxBusId = 'aux_1' | 'aux_2' | 'aux_3' | 'aux_4';

export class TrackBusRoutingService {
  private subgroupVolumes: Record<SubgroupBusId, number> = {
    drum_bus: 0.9,
    bass_bus: 0.9,
    synth_bus: 0.85,
    master: 0.95,
  };

  private auxVolumes: Record<AuxBusId, number> = {
    aux_1: 0.8,
    aux_2: 0.75,
    aux_3: 0.7,
    aux_4: 0.85,
  };

  private trackBusRouting = new Map<string, SubgroupBusId>();
  private trackSends = new Map<string, Map<AuxBusId, number>>();

  public static defaultBusForChannel(channel: number): SubgroupBusId {
    if (channel === 10 || channel === 11 || channel === 12) return 'drum_bus';
    if (channel === 1 || channel === 2) return 'bass_bus';
    if (channel === 3 || channel === 4 || channel === 5) return 'synth_bus';
    return 'master';
  }

  public setTrackBus(trackId: string, bus: SubgroupBusId): void {
    this.trackBusRouting.set(trackId, bus);
  }

  public getTrackBus(trackId: string, fallbackChannel = 0): SubgroupBusId {
    return this.trackBusRouting.get(trackId) ?? TrackBusRoutingService.defaultBusForChannel(fallbackChannel);
  }

  public setSubgroupVolume(bus: SubgroupBusId, level: number): number {
    const clamped = Math.max(0, Math.min(1.5, Number.isFinite(level) ? level : 0.9));
    this.subgroupVolumes[bus] = clamped;
    return clamped;
  }

  public getSubgroupVolume(bus: SubgroupBusId): number {
    return this.subgroupVolumes[bus] ?? 0.9;
  }

  public setAuxVolume(aux: AuxBusId, level: number): number {
    const clamped = Math.max(0, Math.min(1.5, Number.isFinite(level) ? level : 0.75));
    this.auxVolumes[aux] = clamped;
    return clamped;
  }

  public getAuxVolume(aux: AuxBusId): number {
    return this.auxVolumes[aux] ?? 0.75;
  }

  public setTrackSend(trackId: string, aux: AuxBusId, amount: number): number {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(amount) ? amount : 0));
    if (!this.trackSends.has(trackId)) {
      this.trackSends.set(trackId, new Map());
    }
    this.trackSends.get(trackId)!.set(aux, clamped);
    return clamped;
  }

  public getTrackSend(trackId: string, aux: AuxBusId): number {
    return this.trackSends.get(trackId)?.get(aux) ?? 0;
  }

  /**
   * Computes effective linear output gain for a track taking mute/solo, subgroup bus, and master into account.
   */
  public computeEffectiveGain(
    trackId: string,
    trackVolume: number,
    muted: boolean,
    solo: boolean,
    anyTrackSoloed: boolean,
    channel = 0
  ): number {
    if (muted) return 0;
    if (anyTrackSoloed && !solo) return 0;
    const bus = this.getTrackBus(trackId, channel);
    const busGain = bus === 'master' ? 1 : this.getSubgroupVolume(bus);
    const masterGain = this.getSubgroupVolume('master');
    return Math.max(0, trackVolume) * busGain * masterGain;
  }
}
