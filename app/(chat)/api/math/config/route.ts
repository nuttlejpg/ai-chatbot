import { auth } from '@/app/(auth)/auth';
import { ChatSDKError } from '@/lib/errors';
import {
  DEFAULT_BASE_URL,
  DEFAULT_MODEL,
  DEFAULT_MODE,
  DEFAULT_TEMPERATURE,
  getEnvironmentConfig,
} from '@/lib/math/environment';
import { resolveMathConfig } from '@/lib/math/resolver';
import { toPublicMathConfig } from '@/lib/math/service';

export async function GET() {
  const session = await auth();

  if (!session?.user) {
    return new ChatSDKError('unauthorized:math').toResponse();
  }

  const environment = getEnvironmentConfig();
  const resolved = resolveMathConfig({ env: environment.config });

  return Response.json(
    {
      defaults: {
        baseUrl: DEFAULT_BASE_URL,
        model: DEFAULT_MODEL,
        mode: DEFAULT_MODE,
        temperature: DEFAULT_TEMPERATURE,
      },
      environment: environment.preview,
      resolved: toPublicMathConfig(resolved),
    },
    { status: 200 },
  );
}
