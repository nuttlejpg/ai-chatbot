import type { z } from 'zod';
import type { MathMode } from '@/lib/math/types';
import {
  algebraReasoningStepSchema,
  calculusReasoningStepSchema,
  logicReasoningStepSchema,
  mathReasoningStepSchema,
  variableConstraintSchema,
} from './schema';

export type VariableConstraint = z.infer<typeof variableConstraintSchema>;
export type AlgebraReasoningStep = z.infer<typeof algebraReasoningStepSchema>;
export type CalculusReasoningStep = z.infer<typeof calculusReasoningStepSchema>;
export type LogicReasoningStep = z.infer<typeof logicReasoningStepSchema>;
export type MathReasoningStep = z.infer<typeof mathReasoningStepSchema>;

export type StepVerificationStatus = 'passed' | 'failed' | 'uncertain';
export type EscalationLevel = 'none' | 'info' | 'warning' | 'critical';

export interface StepAttemptLog {
  adapter: string;
  outcome: 'success' | 'error';
  error?: string;
}

export interface StepSampleDiagnostic {
  index: number;
  variables: Record<string, number | boolean>;
  expected: number | boolean;
  actual: number | boolean;
  delta?: number;
}

export interface StepVerificationDiagnostics {
  adapter: string;
  attempts: StepAttemptLog[];
  samples: StepSampleDiagnostic[];
  tolerance: number;
  message?: string;
}

export interface StepVerificationResult {
  id: string;
  description: string;
  type: MathReasoningStep['type'];
  status: StepVerificationStatus;
  escalation: EscalationLevel;
  diagnostics: StepVerificationDiagnostics;
  suggestions: string[];
}

export interface MathVerificationSummary {
  id: string;
  status: StepVerificationStatus;
  escalation: EscalationLevel;
  blocked: boolean;
  mode: MathMode;
  contextId?: string | null;
  source?: string | null;
  summary: string;
  steps: StepVerificationResult[];
}

export interface MathVerificationDiagnosticsSummary {
  total: number;
  passed: number;
  failed: number;
  uncertain: number;
}

export interface MathVerificationRequest {
  steps: MathReasoningStep[];
  mode: MathMode;
  userId?: string;
  contextId?: string;
  source?: string;
  random?: () => number;
  persist?: boolean;
  runId?: string;
  spotChecks?: number;
}

export interface MathVerificationResponse extends MathVerificationSummary {
  diagnostics: MathVerificationDiagnosticsSummary;
}

export interface CasAdapter {
  name: string;
  evaluate: (
    expression: string,
    scope: Record<string, number | boolean>,
  ) => number | boolean;
}
