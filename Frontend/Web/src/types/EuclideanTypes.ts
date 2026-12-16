import { GrooveDNA } from '../core/DnbEngine';

export type { GrooveDNA };

export interface EuclideanConfig {
  hits: number;
  steps: number;
  rotation?: number;
}

export interface EuclideanStep {
  stepIndex: number;
  active: boolean;
  /** Time offset in fraction of a 16th note (or beats), incorporating Groove DNA swing */
  timeOffset16ths: number;
  /** Time in beats from bar start (stepIndex * 0.25 + timeOffset16ths * 0.25) */
  timeBeats: number;
  /** Velocity scaled by Groove DNA velocityWeights (1..127) */
  velocity: number;
}

