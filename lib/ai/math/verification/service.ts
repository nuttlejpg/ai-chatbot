import 'server-only';

import { defaultCasAdapters } from './cas-adapters';
import {
  type AlgebraReasoningStep,
  type CalculusReasoningStep,
  type CasAdapter,
  type LogicReasoningStep,
  type MathReasoningStep,
  type MathVerificationDiagnosticsSummary,
  type MathVerificationRequest,
  type MathVerificationResponse,
  type StepAttemptLog,
  type StepSampleDiagnostic,
  type StepVerificationDiagnostics,
  type StepVerificationResult,
  type StepVerificationStatus,
} from './types';
import { saveMathVerificationResults } from '@/lib/db/queries';
import { generateUUID } from '@/lib/utils';
import type { MathMode } from '@/lib/math/types';

const DEFAULT_SPOT_CHECKS = 5;
const DEFAULT_ALGEBRA_TOLERANCE = 1e-6;
const DEFAULT_CALCULUS_TOLERANCE = 1e-4;
const MIN_NUMERIC_RANGE = -10;
const MAX_NUMERIC_RANGE = 10;

interface InternalStepResult {
  result: StepVerificationResult;
  rawStatus: StepVerificationStatus;
}

interface EvaluationOutcome {
  value: number | boolean;
  adapter: CasAdapter;
}

function normalizeRange(min?: number, max?: number) {
  const lower = min ?? MIN_NUMERIC_RANGE;
  const upper = max ?? MAX_NUMERIC_RANGE;
  if (lower === upper) {
    return { min: lower, max: upper + 1 };
  }
  if (lower > upper) {
    return { min: upper, max: lower };
  }
  return { min: lower, max: upper };
}

function defaultRandom() {
  return Math.random();
}

function generateAssignment(
  constraints: MathReasoningStep['constraints'],
  random: () => number,
): Record<string, number | boolean> {
  const assignment: Record<string, number | boolean> = {};

  for (const constraint of constraints ?? []) {
    const { name, type, min, max } = constraint;

    if (type === 'boolean') {
      assignment[name] = random() >= 0.5;
      continue;
    }

    const { min: normalizedMin, max: normalizedMax } = normalizeRange(min, max);

    if (type === 'integer') {
      const low = Math.floor(normalizedMin);
      const high = Math.floor(normalizedMax);
      const range = high - low + 1;
      assignment[name] = low + Math.floor(random() * range);
    } else {
      assignment[name] =
        normalizedMin + (normalizedMax - normalizedMin) * random();
    }
  }

  return assignment;
}

function ensureAssignments(
  step: MathReasoningStep,
  count: number,
  random: () => number,
) {
  const assignments: Array<Record<string, number | boolean>> = [];
  for (let index = 0; index < count; index += 1) {
    assignments.push(generateAssignment(step.constraints ?? [], random));
  }
  if (assignments.length === 0) {
    assignments.push({});
  }
  return assignments;
}

function tryEvaluate(
  expression: string,
  variables: Record<string, number | boolean>,
  adapters: ReadonlyArray<CasAdapter>,
  attempts: StepAttemptLog[],
  preferredAdapter?: CasAdapter,
): EvaluationOutcome {
  const orderedAdapters = preferredAdapter
    ? [
        preferredAdapter,
        ...adapters.filter((adapter) => adapter !== preferredAdapter),
      ]
    : adapters;

  let lastError: unknown;

  for (const adapter of orderedAdapters) {
    try {
      const value = adapter.evaluate(expression, variables);
      attempts.push({ adapter: adapter.name, outcome: 'success' });
      return { value, adapter };
    } catch (error) {
      attempts.push({
        adapter: adapter.name,
        outcome: 'error',
        error: error instanceof Error ? error.message : String(error),
      });
      lastError = error;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('All CAS adapters failed to evaluate expression');
}

function coerceBoolean(value: number | boolean) {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return false;
    }
    return Math.abs(value) > Number.EPSILON;
  }
  return false;
}

function suggestionsForType(type: MathReasoningStep['type']) {
  if (type === 'algebra') {
    return [
      'Revisit the algebraic manipulation to confirm each equality.',
      'Test additional numeric inputs to locate where the equivalence diverges.',
    ];
  }

  if (type === 'calculus') {
    return [
      'Re-derive the derivative symbolically and compare it against the numeric approximation.',
      'Ensure the variable of differentiation matches the declared constraints.',
    ];
  }

  return [
    'Construct a truth table to confirm the logical equivalence across all inputs.',
    'Double-check the placement of negations and conjunctions within the logical expression.',
  ];
}

function verifyAlgebraStep(
  step: AlgebraReasoningStep,
  adapters: ReadonlyArray<CasAdapter>,
  random: () => number,
  spotChecks: number,
): InternalStepResult {
  const tolerance = step.tolerance ?? DEFAULT_ALGEBRA_TOLERANCE;
  const assignments = ensureAssignments(step, spotChecks, random);
  const attempts: StepAttemptLog[] = [];
  const samples: StepSampleDiagnostic[] = [];
  let maxDelta = 0;
  let adapterUsed: CasAdapter | null = null;
  let failures = 0;

  for (let index = 0; index < assignments.length; index += 1) {
    const variables = assignments[index];
    try {
      const evaluated = tryEvaluate(step.expression, variables, adapters, attempts);
      const expected = tryEvaluate(
        step.expected,
        variables,
        adapters,
        attempts,
        evaluated.adapter,
      );

      adapterUsed = evaluated.adapter;

      if (
        typeof evaluated.value !== 'number' ||
        typeof expected.value !== 'number' ||
        Number.isNaN(evaluated.value) ||
        Number.isNaN(expected.value)
      ) {
        failures += 1;
        samples.push({
          index,
          variables,
          expected: expected.value,
          actual: evaluated.value,
        });
        continue;
      }

      const delta = Math.abs(evaluated.value - expected.value);
      maxDelta = Math.max(maxDelta, delta);
      if (delta > tolerance) {
        failures += 1;
      }

      samples.push({
        index,
        variables,
        expected: expected.value,
        actual: evaluated.value,
        delta,
      });
    } catch (error) {
      failures += 1;
      samples.push({
        index,
        variables,
        expected: Number.NaN,
        actual: Number.NaN,
      });
      if (!adapterUsed && adapters.length > 0) {
        adapterUsed = adapters[0];
      }
      attempts.push({
        adapter: adapterUsed ? adapterUsed.name : 'unknown',
        outcome: 'error',
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const rawStatus: StepVerificationStatus = failures > 0 ? 'failed' : 'passed';
  const diagnostics: StepVerificationDiagnostics = {
    adapter: adapterUsed ? adapterUsed.name : adapters[0]?.name ?? 'unknown',
    attempts,
    samples,
    tolerance,
    message:
      failures === 0
        ? 'All algebraic samples satisfied the expected equivalence.'
        : `Detected ${failures} failing sample${failures === 1 ? '' : 's'} with maximum delta ${maxDelta}.`,
  };

  const result: StepVerificationResult = {
    id: step.id,
    description: step.description,
    type: step.type,
    status: rawStatus,
    escalation: rawStatus === 'failed' ? 'critical' : 'none',
    diagnostics,
    suggestions: rawStatus === 'passed' ? [] : suggestionsForType(step.type),
  };

  return { result, rawStatus };
}

function verifyCalculusStep(
  step: CalculusReasoningStep,
  adapters: ReadonlyArray<CasAdapter>,
  random: () => number,
  spotChecks: number,
): InternalStepResult {
  const tolerance = step.tolerance ?? DEFAULT_CALCULUS_TOLERANCE;
  const assignments = ensureAssignments(step, spotChecks, random);
  const attempts: StepAttemptLog[] = [];
  const samples: StepSampleDiagnostic[] = [];
  let adapterUsed: CasAdapter | null = null;
  let failures = 0;
  let maxDelta = 0;

  for (let index = 0; index < assignments.length; index += 1) {
    const variables = assignments[index];
    const rawValue = variables[step.variable];

    if (typeof rawValue !== 'number' || Number.isNaN(rawValue)) {
      failures += 1;
      samples.push({
        index,
        variables,
        expected: Number.NaN,
        actual: Number.NaN,
      });
      continue;
    }

    const h = Math.max(tolerance / 10, 1e-5);

    const forwardScope = {
      ...variables,
      [step.variable]: rawValue + h,
    };
    const backwardScope = {
      ...variables,
      [step.variable]: rawValue - h,
    };

    try {
      const forwardEval = tryEvaluate(
        step.expression,
        forwardScope,
        adapters,
        attempts,
        adapterUsed ?? undefined,
      );
      adapterUsed = forwardEval.adapter;
      const backwardEval = tryEvaluate(
        step.expression,
        backwardScope,
        adapters,
        attempts,
        adapterUsed,
      );

      if (
        typeof forwardEval.value !== 'number' ||
        typeof backwardEval.value !== 'number'
      ) {
        failures += 1;
        samples.push({
          index,
          variables,
          expected: Number.NaN,
          actual: Number.NaN,
        });
        continue;
      }

      const derivative = (forwardEval.value - backwardEval.value) / (2 * h);
      const expectedEval = tryEvaluate(
        step.expected,
        variables,
        adapters,
        attempts,
        adapterUsed,
      );

      if (typeof expectedEval.value !== 'number') {
        failures += 1;
        samples.push({
          index,
          variables,
          expected: expectedEval.value,
          actual: derivative,
        });
        continue;
      }

      const delta = Math.abs(derivative - expectedEval.value);
      maxDelta = Math.max(maxDelta, delta);
      if (delta > tolerance) {
        failures += 1;
      }

      samples.push({
        index,
        variables,
        expected: expectedEval.value,
        actual: derivative,
        delta,
      });
    } catch (error) {
      failures += 1;
      samples.push({
        index,
        variables,
        expected: Number.NaN,
        actual: Number.NaN,
      });
      attempts.push({
        adapter: adapterUsed ? adapterUsed.name : 'unknown',
        outcome: 'error',
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const rawStatus: StepVerificationStatus = failures > 0 ? 'failed' : 'passed';
  const diagnostics: StepVerificationDiagnostics = {
    adapter: adapterUsed ? adapterUsed.name : adapters[0]?.name ?? 'unknown',
    attempts,
    samples,
    tolerance,
    message:
      failures === 0
        ? 'Derivative checks matched the expected expression within tolerance.'
        : `Detected ${failures} derivative discrepancy${failures === 1 ? '' : 'ies'} with maximum delta ${maxDelta}.`,
  };

  const result: StepVerificationResult = {
    id: step.id,
    description: step.description,
    type: step.type,
    status: rawStatus,
    escalation: rawStatus === 'failed' ? 'critical' : 'none',
    diagnostics,
    suggestions: rawStatus === 'passed' ? [] : suggestionsForType(step.type),
  };

  return { result, rawStatus };
}

function verifyLogicStep(
  step: LogicReasoningStep,
  adapters: ReadonlyArray<CasAdapter>,
  random: () => number,
  spotChecks: number,
): InternalStepResult {
  const assignments = ensureAssignments(step, spotChecks, random);
  const attempts: StepAttemptLog[] = [];
  const samples: StepSampleDiagnostic[] = [];
  let adapterUsed: CasAdapter | null = null;
  let failures = 0;

  for (let index = 0; index < assignments.length; index += 1) {
    const variables = assignments[index];

    try {
      const evaluated = tryEvaluate(step.expression, variables, adapters, attempts);
      adapterUsed = adapterUsed ?? evaluated.adapter;
      const actualBoolean = coerceBoolean(evaluated.value);

      let expectedBoolean = true;
      if (step.expected) {
        const expectedEval = tryEvaluate(
          step.expected,
          variables,
          adapters,
          attempts,
          evaluated.adapter,
        );
        expectedBoolean = coerceBoolean(expectedEval.value);
      }

      if (actualBoolean !== expectedBoolean) {
        failures += 1;
      }

      samples.push({
        index,
        variables,
        expected: expectedBoolean,
        actual: actualBoolean,
      });
    } catch (error) {
      failures += 1;
      samples.push({
        index,
        variables,
        expected: false,
        actual: false,
      });
      attempts.push({
        adapter: adapterUsed ? adapterUsed.name : 'unknown',
        outcome: 'error',
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const rawStatus: StepVerificationStatus = failures > 0 ? 'failed' : 'passed';
  const diagnostics: StepVerificationDiagnostics = {
    adapter: adapterUsed ? adapterUsed.name : adapters[0]?.name ?? 'unknown',
    attempts,
    samples,
    tolerance: 0,
    message:
      failures === 0
        ? 'Logical equivalence held for all sampled assignments.'
        : `Detected ${failures} logical contradiction${failures === 1 ? '' : 's'} in sampled inputs.`,
  };

  const result: StepVerificationResult = {
    id: step.id,
    description: step.description,
    type: step.type,
    status: rawStatus,
    escalation: rawStatus === 'failed' ? 'critical' : 'none',
    diagnostics,
    suggestions: rawStatus === 'passed' ? [] : suggestionsForType(step.type),
  };

  return { result, rawStatus };
}

function verifyStep(
  step: MathReasoningStep,
  adapters: ReadonlyArray<CasAdapter>,
  random: () => number,
  spotChecks: number,
): InternalStepResult {
  if (step.type === 'algebra') {
    return verifyAlgebraStep(step, adapters, random, spotChecks);
  }

  if (step.type === 'calculus') {
    return verifyCalculusStep(step, adapters, random, spotChecks);
  }

  return verifyLogicStep(step, adapters, random, spotChecks);
}

function applyModePolicy(
  result: StepVerificationResult,
  rawStatus: StepVerificationStatus,
  mode: MathMode,
): StepVerificationResult {
  if (mode === 'analytical' || rawStatus !== 'failed') {
    return result;
  }

  const adjustedDiagnostics: StepVerificationDiagnostics = {
    ...result.diagnostics,
    message: result.diagnostics.message
      ? `${result.diagnostics.message} Marked as uncertain in exploratory mode.`
      : 'Marked as uncertain in exploratory mode.',
  };

  return {
    ...result,
    status: 'uncertain',
    escalation: result.escalation === 'critical' ? 'warning' : result.escalation,
    diagnostics: adjustedDiagnostics,
  };
}

function aggregateDiagnostics(
  stepResults: StepVerificationResult[],
): MathVerificationDiagnosticsSummary {
  let passed = 0;
  let failed = 0;
  let uncertain = 0;

  for (const step of stepResults) {
    if (step.status === 'failed') {
      failed += 1;
    } else if (step.status === 'uncertain') {
      uncertain += 1;
    } else {
      passed += 1;
    }
  }

  return {
    total: stepResults.length,
    passed,
    failed,
    uncertain,
  };
}

function statusFromSteps(stepResults: StepVerificationResult[]): StepVerificationStatus {
  if (stepResults.some((step) => step.status === 'failed')) {
    return 'failed';
  }
  if (stepResults.some((step) => step.status === 'uncertain')) {
    return 'uncertain';
  }
  return 'passed';
}

function buildSummaryText(
  status: StepVerificationStatus,
  diagnostics: MathVerificationDiagnosticsSummary,
) {
  if (diagnostics.total === 0) {
    return 'No reasoning steps were provided for verification.';
  }

  if (status === 'passed') {
    return 'All reasoning steps were verified successfully.';
  }

  if (status === 'failed') {
    return `${diagnostics.failed} step${diagnostics.failed === 1 ? '' : 's'} failed verification.`;
  }

  return `${diagnostics.uncertain} step${diagnostics.uncertain === 1 ? '' : 's'} were marked as uncertain.`;
}

function serializeSteps(steps: MathReasoningStep[]) {
  return steps.map((step) => JSON.parse(JSON.stringify(step)));
}

export async function runMathVerification(
  request: MathVerificationRequest,
): Promise<MathVerificationResponse> {
  const adapters = defaultCasAdapters;
  const random = request.random ?? defaultRandom;
  const spotChecksFallback = request.spotChecks ?? DEFAULT_SPOT_CHECKS;

  const stepResults: StepVerificationResult[] = [];
  const rawStatuses: StepVerificationStatus[] = [];

  for (const step of request.steps) {
    const spotChecks = step.spotChecks ?? spotChecksFallback;
    const verified = verifyStep(step, adapters, random, spotChecks);
    const adjusted = applyModePolicy(verified.result, verified.rawStatus, request.mode);
    stepResults.push(adjusted);
    rawStatuses.push(verified.rawStatus);
  }

  const diagnosticsSummary = aggregateDiagnostics(stepResults);
  const overallStatus = statusFromSteps(stepResults);
  const escalation = overallStatus === 'failed'
    ? 'critical'
    : overallStatus === 'uncertain'
      ? 'warning'
      : 'none';
  const blocked = request.mode === 'analytical' && overallStatus === 'failed';
  const summary = buildSummaryText(overallStatus, diagnosticsSummary);

  const generatedRunId = generateUUID();
  const now = new Date();

  const runRecord = {
    id: generatedRunId,
    userId: request.userId ?? null,
    mode: request.mode,
    status: overallStatus,
    blocked,
    contextId: request.contextId ?? null,
    source: request.source ?? null,
    summary,
    diagnostics: diagnosticsSummary,
    metadata: {
      rawStatuses,
      spotChecks: spotChecksFallback,
    },
    stepsDefinition: serializeSteps(request.steps),
    createdAt: now,
    updatedAt: now,
  };

  const stepRecords = stepResults.map((step) => ({
    id: generateUUID(),
    runId: generatedRunId,
    stepId: step.id,
    type: step.type,
    status: step.status,
    escalation: step.escalation,
    adapter: step.diagnostics.adapter,
    diagnostics: step.diagnostics,
    suggestions: step.suggestions,
    createdAt: now,
    updatedAt: now,
  }));

  let finalRunId = generatedRunId;

  if (request.persist !== false) {
    const persistedRun = await saveMathVerificationResults({
      run: runRecord,
      steps: stepRecords,
    });
    finalRunId = persistedRun.id;
  }

  return {
    id: finalRunId,
    status: overallStatus,
    escalation,
    blocked,
    mode: request.mode,
    contextId: request.contextId ?? null,
    source: request.source ?? null,
    summary,
    steps: stepResults,
    diagnostics: diagnosticsSummary,
  };
}
