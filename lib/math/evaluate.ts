export function evaluateMathExpression(expression: string) {
  if (!/^[0-9+\-*/().\s]+$/.test(expression)) {
    return null;
  }

  try {
    // eslint-disable-next-line no-new-func
    const evaluate = Function(`return (${expression})`);
    const result = evaluate();
    return typeof result === 'number' && Number.isFinite(result)
      ? result
      : null;
  } catch (error) {
    return null;
  }
}
