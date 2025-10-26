import { LANGGRAPH_ENABLED } from '../../config';
import {
  type MathEngine,
  type MathEngineMode,
  type MathEngineName,
} from './types';
import { NativeMathEngine } from './native';
import { LangGraphMathEngine } from './langgraph/engine';

let nativeEngine: NativeMathEngine | null = null;
let langGraphEngine: LangGraphMathEngine | null = null;

function getNativeEngine(): NativeMathEngine {
  if (!nativeEngine) {
    nativeEngine = new NativeMathEngine();
  }

  return nativeEngine;
}

function getLangGraphEngine(): LangGraphMathEngine {
  if (!langGraphEngine) {
    langGraphEngine = new LangGraphMathEngine();
  }

  return langGraphEngine;
}

export function resolveMathEngine({
  engine,
  mode,
}: {
  engine?: MathEngineName | null;
  mode?: MathEngineMode;
} = {}): MathEngine {
  const requested = engine ?? 'native';

  if (requested === 'langgraph') {
    if (!LANGGRAPH_ENABLED) {
      return getNativeEngine();
    }

    const graphEngine = getLangGraphEngine();

    if (mode && !graphEngine.supportsModes.includes(mode)) {
      return getNativeEngine();
    }

    return graphEngine;
  }

  const selected = getNativeEngine();

  if (mode && !selected.supportsModes.includes(mode)) {
    throw new Error(`Math engine ${selected.name} does not support mode ${mode}`);
  }

  return selected;
}

export function listAvailableMathEngines(): Array<MathEngine> {
  const engines: Array<MathEngine> = [getNativeEngine()];

  if (LANGGRAPH_ENABLED) {
    engines.push(getLangGraphEngine());
  }

  return engines;
}
