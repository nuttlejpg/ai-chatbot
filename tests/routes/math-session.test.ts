import { expect, test } from '../fixtures';

const MATH_SESSION_ENDPOINT = '/api/math/session';

test.describe.serial('math sessions API', () => {
  test.afterEach(() => {
    process.env.MATH_SESSIONS_ENABLED = '1';
  });

  test('creates a math session and returns initial reasoning step', async ({
    adaContext,
  }) => {
    const response = await adaContext.request.post(MATH_SESSION_ENDPOINT, {
      data: {
        problem: '6 / 3 + 4',
        mode: 'default',
      },
    });

    expect(response.status()).toBe(200);

    const body = await response.json();

    expect(body.ok).toBe(true);
    expect(body.session).toBeDefined();
    expect(body.step.result.value).toBe(6);
    expect(body.traceId).toBeTruthy();

    const sessionId: string = body.session.id;

    const detailsResponse = await adaContext.request.get(
      `${MATH_SESSION_ENDPOINT}/${sessionId}`,
    );

    expect(detailsResponse.status()).toBe(200);
    const sessionDetails = await detailsResponse.json();
    expect(sessionDetails.session.status).toBe('active');
    expect(sessionDetails.session.config.hasKey).toBeDefined();

    const stepsResponse = await adaContext.request.get(
      `${MATH_SESSION_ENDPOINT}/${sessionId}/steps`,
    );

    expect(stepsResponse.status()).toBe(200);
    const stepsBody = await stepsResponse.json();
    expect(Array.isArray(stepsBody.steps)).toBe(true);
    expect(stepsBody.steps).toHaveLength(1);
    expect(stepsBody.steps[0].result.value).toBe(6);

    const traceResponse = await adaContext.request.get(
      `/api/math/traces/${body.traceId}`,
    );

    expect(traceResponse.status()).toBe(200);
    const traceBody = await traceResponse.json();
    expect(traceBody.trace.events[0].type).toBe('input');
    expect(traceBody.trace.events[1].type).toBe('output');

    const configResponse = await adaContext.request.get('/api/math/config');
    expect(configResponse.status()).toBe(200);
    const configBody = await configResponse.json();
    expect(configBody.defaults.mode).toBe('default');
    expect(configBody.resolved.hasKey).toBeDefined();
  });

  test('continues a session with reasoning and verification steps', async ({
    babbageContext,
  }) => {
    const createResponse = await babbageContext.request.post(
      MATH_SESSION_ENDPOINT,
      {
        data: {
          problem: '2 + 2',
          mode: 'analytical',
        },
      },
    );

    expect(createResponse.status()).toBe(200);
    const createBody = await createResponse.json();
    const sessionId: string = createBody.session.id;

    const reasoningResponse = await babbageContext.request.post(
      `${MATH_SESSION_ENDPOINT}/${sessionId}/step`,
      {
        data: {
          input: '10 / 2',
        },
      },
    );

    expect(reasoningResponse.status()).toBe(200);
    const reasoningBody = await reasoningResponse.json();
    expect(reasoningBody.step.result.value).toBe(5);

    const verificationResponse = await babbageContext.request.post(
      `${MATH_SESSION_ENDPOINT}/${sessionId}/verify`,
      {},
    );

    expect(verificationResponse.status()).toBe(200);
    const verificationBody = await verificationResponse.json();
    expect(verificationBody.step.result.valid).toBe(true);

    const sessionResponse = await babbageContext.request.get(
      `${MATH_SESSION_ENDPOINT}/${sessionId}`,
    );

    expect(sessionResponse.status()).toBe(200);
    const sessionBody = await sessionResponse.json();
    expect(sessionBody.session.status).toBe('verified');

    const stepsResponse = await babbageContext.request.get(
      `${MATH_SESSION_ENDPOINT}/${sessionId}/steps`,
    );

    expect(stepsResponse.status()).toBe(200);
    const stepsBody = await stepsResponse.json();
    expect(stepsBody.steps).toHaveLength(3);
    expect(stepsBody.steps[2].role).toBe('verification');
    expect(stepsBody.steps[2].result.valid).toBe(true);
  });

  test('respects feature flag gating for math sessions', async ({ adaContext }) => {
    process.env.MATH_SESSIONS_ENABLED = '0';

    const response = await adaContext.request.post(MATH_SESSION_ENDPOINT, {
      data: {
        problem: '1 + 1',
      },
    });

    expect(response.status()).toBe(403);
    const body = await response.json();
    expect(body.code).toBe('forbidden:math');
  });
});
