export type MathEngineName = 'native' | 'langgraph';

export type MathEngineMode = 'analytical' | 'exploratory';

export type MathStepVerificationStatus = 'verified' | 'failed' | 'uncertain';

export interface MathStep {
  id: string;
  sessionId: string;
  index: number;
  input: string;
  rule: string;
  result: string;
  confidence: number;
  justification: string;
  tool?: string | null;
  verificationStatus: MathStepVerificationStatus;
  latex?: string | null;
  metadata?: Record<string, unknown> | null;
}

export type MathGraphState = Record<string, unknown>;

export interface MathCheckpointPayload {
  stepIndex: number;
  state: MathGraphState;
  extras?: Record<string, unknown>;
}

export type MathEngineEvent =
  | {
      type: 'step';
      step: MathStep;
      checkpoint: MathCheckpointPayload;
    }
  | {
      type: 'complete';
      summary?: string;
      checkpoint: MathCheckpointPayload;
    }
  | {
      type: 'interrupt';
      reason: string;
      checkpoint: MathCheckpointPayload;
    }
  | {
      type: 'error';
      error: Error;
      checkpoint?: MathCheckpointPayload;
    };

export interface MathEngineCallbacks {
  onCheckpoint?: (checkpoint: MathCheckpointPayload) => Promise<void> | void;
}

export interface MathSessionContext {
  sessionId: string;
  userId: string;
  input: string;
  mode: MathEngineMode;
  maxSteps: number;
  seed?: number;
  metadata?: Record<string, unknown>;
  resumeFromStep?: number;
  state?: MathGraphState;
}

export type MathEngineStartParams = MathSessionContext;

export interface MathEngineContinueParams extends MathSessionContext {
  checkpoint: MathCheckpointPayload;
}

export interface MathEngine {
  readonly name: MathEngineName;
  readonly supportsModes: ReadonlyArray<MathEngineMode>;
  readonly deterministic: boolean;
  startSession(
    params: MathEngineStartParams,
    callbacks?: MathEngineCallbacks,
  ): AsyncGenerator<MathEngineEvent>;
  continueSession(
    params: MathEngineContinueParams,
    callbacks?: MathEngineCallbacks,
  ): AsyncGenerator<MathEngineEvent>;
}
