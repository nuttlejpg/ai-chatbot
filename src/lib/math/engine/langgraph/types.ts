import type {
  MathEngineMode,
  MathGraphState,
  MathStep,
  MathStepVerificationStatus,
} from '../types';

export type LangGraphNodeKey =
  | 'parse'
  | 'plan'
  | 'decompose'
  | 'tool'
  | 'verify'
  | 'reflect'
  | 'route';

export interface LangGraphState extends MathGraphState {
  originalInput: string;
  ast?: string;
  latex?: string;
  plan?: string[];
  subProblems?: string[];
  numericResult?: number;
  result?: string;
  verification?: {
    verified: boolean;
    difference: number | null;
    tolerance: number;
  };
  reflection?: {
    summary: string;
    uncertainty?: number;
    diagnostics?: string;
  };
  uncertaintyTags?: string[];
  nextNode?: LangGraphNodeKey | 'stop';
  lastNode?: LangGraphNodeKey;
  stepHistory?: MathStep[];
}

export interface LangGraphNodeContext {
  sessionId: string;
  input: string;
  mode: MathEngineMode;
  random: () => number;
  maxSteps: number;
  resumeFromStep: number;
  stepIndex: number;
  isAnalytical: boolean;
  metadata?: Record<string, unknown>;
}

export interface LangGraphNodeStep {
  rule: string;
  result: string;
  justification: string;
  confidence: number;
  tool?: string | null;
  verificationStatus: MathStepVerificationStatus;
  latex?: string | null;
  input?: string;
  metadata?: Record<string, unknown>;
}

export interface LangGraphNodeResult {
  stateUpdates?: Partial<LangGraphState>;
  steps?: Array<LangGraphNodeStep>;
  next?: LangGraphNodeKey | 'stop';
  summary?: string;
  diagnostics?: Record<string, unknown>;
}

export interface LangGraphExecutionEvent {
  type: 'step' | 'complete' | 'interrupt';
  steps?: MathStep[];
  summary?: string;
  reason?: string;
  state: LangGraphState;
  nextNode?: LangGraphNodeKey | 'stop';
  stepIndex: number;
}
