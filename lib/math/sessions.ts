import 'server-only';

import { generateUUID } from '@/lib/utils';
import { evaluateMathExpression } from './evaluate';
import type { MathMode, ResolvedMathConfigPublic } from './types';

export type MathSessionStatus = 'active' | 'verified' | 'needs_attention';

export type MathStepRole = 'reasoning' | 'verification';

export interface MathSessionMetadata {
  id: string;
  userId: string;
  createdAt: Date;
  updatedAt: Date;
  mode: MathMode;
  status: MathSessionStatus;
  initialInput: string;
  config: ResolvedMathConfigPublic;
}

export interface MathStepResult {
  value: number | null;
  explanation: string;
  valid?: boolean;
}

export interface MathStep {
  id: string;
  sessionId: string;
  role: MathStepRole;
  input: string;
  createdAt: Date;
  updatedAt: Date;
  result: MathStepResult;
  traceId: string;
  sourceStepId?: string;
}

export type MathTraceEventType = 'input' | 'output' | 'status';

export interface MathTraceEvent {
  id: string;
  type: MathTraceEventType;
  message: string;
  timestamp: Date;
}

export interface MathTrace {
  id: string;
  sessionId: string;
  stepId: string;
  events: Array<MathTraceEvent>;
  createdAt: Date;
}

interface CreateSessionArgs {
  userId: string;
  input: string;
  config: ResolvedMathConfigPublic;
}

interface AppendStepArgs {
  sessionId: string;
  userId: string;
  input: string;
  role?: MathStepRole;
}

const sessionStore = new Map<string, MathSessionMetadata>();
const stepsStore = new Map<string, Array<MathStep>>();
const traceStore = new Map<string, MathTrace>();

function cloneConfig(config: ResolvedMathConfigPublic): ResolvedMathConfigPublic {
  return {
    baseUrl: config.baseUrl,
    model: config.model,
    mode: config.mode,
    temperature: config.temperature,
    hasKey: config.hasKey,
    keySource: config.keySource,
    sources: {
      baseUrl: config.sources.baseUrl,
      model: config.sources.model,
      mode: config.sources.mode,
      temperature: config.sources.temperature,
    },
  };
}

function cloneSession(session: MathSessionMetadata): MathSessionMetadata {
  return {
    id: session.id,
    userId: session.userId,
    createdAt: new Date(session.createdAt),
    updatedAt: new Date(session.updatedAt),
    mode: session.mode,
    status: session.status,
    initialInput: session.initialInput,
    config: cloneConfig(session.config),
  };
}

function cloneStep(step: MathStep): MathStep {
  return {
    id: step.id,
    sessionId: step.sessionId,
    role: step.role,
    input: step.input,
    createdAt: new Date(step.createdAt),
    updatedAt: new Date(step.updatedAt),
    result: { ...step.result },
    traceId: step.traceId,
    sourceStepId: step.sourceStepId,
  };
}

function cloneTrace(trace: MathTrace): MathTrace {
  return {
    id: trace.id,
    sessionId: trace.sessionId,
    stepId: trace.stepId,
    createdAt: new Date(trace.createdAt),
    events: trace.events.map((event) => ({
      id: event.id,
      type: event.type,
      message: event.message,
      timestamp: new Date(event.timestamp),
    })),
  };
}

function createTrace({
  sessionId,
  stepId,
  input,
  result,
  role,
}: {
  sessionId: string;
  stepId: string;
  input: string;
  result: MathStepResult;
  role: MathStepRole;
}): MathTrace {
  const createdAt = new Date();

  const events: Array<MathTraceEvent> = [
    {
      id: generateUUID(),
      type: 'input',
      message: input,
      timestamp: createdAt,
    },
  ];

  events.push({
    id: generateUUID(),
    type: 'output',
    message: result.explanation,
    timestamp: createdAt,
  });

  if (role === 'verification' && result.valid !== undefined) {
    events.push({
      id: generateUUID(),
      type: 'status',
      message: result.valid
        ? 'Verification passed'
        : 'Verification failed',
      timestamp: createdAt,
    });
  }

  return {
    id: generateUUID(),
    sessionId,
    stepId,
    createdAt,
    events,
  };
}

function getReasoningReference(sessionId: string): MathStep | null {
  const steps = stepsStore.get(sessionId) ?? [];

  for (let index = steps.length - 1; index >= 0; index -= 1) {
    const step = steps[index];

    if (step.role === 'reasoning') {
      return step;
    }
  }

  return null;
}

function buildStep({
  session,
  input,
  role,
  referenceStep,
}: {
  session: MathSessionMetadata;
  input: string;
  role: MathStepRole;
  referenceStep?: MathStep | null;
}): { step: MathStep; trace: MathTrace } {
  const now = new Date();
  const stepId = generateUUID();

  const value = evaluateMathExpression(input);
  const explanation =
    value === null
      ? 'Unable to evaluate expression with the provided input.'
      : `${input} = ${value}`;

  let valid: boolean | undefined;
  let sourceStepId: string | undefined;

  if (role === 'verification' && referenceStep) {
    sourceStepId = referenceStep.id;

    if (referenceStep.result.value === null || value === null) {
      valid = false;
    } else {
      valid = referenceStep.result.value === value;
    }
  }

  const result: MathStepResult = {
    value,
    explanation,
    valid,
  };

  const step: MathStep = {
    id: stepId,
    sessionId: session.id,
    role,
    input,
    createdAt: now,
    updatedAt: now,
    result,
    traceId,
    sourceStepId,
  };

  const trace = createTrace({
    sessionId: session.id,
    stepId: step.id,
    input,
    result,
    role,
  });

  // Ensure trace ID matches the step's traceId
  step.traceId = trace.id;

  return { step, trace };
}

export function createMathSession({
  userId,
  input,
  config,
}: CreateSessionArgs): {
  session: MathSessionMetadata;
  step: MathStep;
  trace: MathTrace;
} {
  const now = new Date();
  const sessionId = generateUUID();
  const session: MathSessionMetadata = {
    id: sessionId,
    userId,
    createdAt: now,
    updatedAt: now,
    mode: config.mode,
    status: 'active',
    initialInput: input,
    config: cloneConfig(config),
  };

  const { step, trace } = buildStep({
    session,
    input,
    role: 'reasoning',
  });

  session.updatedAt = step.createdAt;

  sessionStore.set(sessionId, session);
  stepsStore.set(sessionId, [step]);
  traceStore.set(trace.id, trace);

  return {
    session: cloneSession(session),
    step: cloneStep(step),
    trace: cloneTrace(trace),
  };
}

export function getMathSession(sessionId: string): MathSessionMetadata | null {
  const session = sessionStore.get(sessionId);

  if (!session) {
    return null;
  }

  return cloneSession(session);
}

export function getMathSessionForUser({
  sessionId,
  userId,
}: {
  sessionId: string;
  userId: string;
}): MathSessionMetadata | null {
  const session = sessionStore.get(sessionId);

  if (!session || session.userId !== userId) {
    return null;
  }

  return cloneSession(session);
}

export function listMathStepsForUser({
  sessionId,
  userId,
}: {
  sessionId: string;
  userId: string;
}): Array<MathStep> | null {
  const session = sessionStore.get(sessionId);

  if (!session || session.userId !== userId) {
    return null;
  }

  const steps = stepsStore.get(sessionId) ?? [];
  return steps.map((step) => cloneStep(step));
}

export function appendMathStep({
  sessionId,
  userId,
  input,
  role = 'reasoning',
}: AppendStepArgs): { step: MathStep; trace: MathTrace } | null {
  const session = sessionStore.get(sessionId);

  if (!session || session.userId !== userId) {
    return null;
  }

  const referenceStep =
    role === 'verification' ? getReasoningReference(sessionId) : null;

  if (role === 'verification' && !referenceStep) {
    return null;
  }

  const { step, trace } = buildStep({
    session,
    input,
    role,
    referenceStep,
  });

  const steps = stepsStore.get(sessionId) ?? [];
  steps.push(step);
  stepsStore.set(sessionId, steps);
  traceStore.set(trace.id, trace);

  session.updatedAt = step.createdAt;

  if (role === 'verification') {
    if (step.result.valid) {
      session.status = 'verified';
    } else {
      session.status = 'needs_attention';
    }
  } else {
    session.status = 'active';
  }

  return {
    step: cloneStep(step),
    trace: cloneTrace(trace),
  };
}

export function rerunVerification({
  sessionId,
  userId,
}: {
  sessionId: string;
  userId: string;
}): { step: MathStep; trace: MathTrace } | null {
  const referenceStep = getReasoningReference(sessionId);

  if (!referenceStep) {
    return null;
  }

  return appendMathStep({
    sessionId,
    userId,
    input: referenceStep.input,
    role: 'verification',
  });
}

export function getMathTrace({
  traceId,
  userId,
}: {
  traceId: string;
  userId: string;
}): MathTrace | null {
  const trace = traceStore.get(traceId);

  if (!trace) {
    return null;
  }

  const session = sessionStore.get(trace.sessionId);

  if (!session || session.userId !== userId) {
    return null;
  }

  return cloneTrace(trace);
}

export function resetMathSessions() {
  sessionStore.clear();
  stepsStore.clear();
  traceStore.clear();
}
