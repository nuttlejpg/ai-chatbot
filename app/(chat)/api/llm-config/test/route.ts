import { auth } from '@/app/(auth)/auth';
import { ChatSDKError } from '@/lib/errors';
import type { MathConfigInput } from '@/lib/math/types';
import { testMathConfig } from '@/lib/math/service';
import { ZodError } from 'zod';
import { updateMathConfigSchema } from '../schema';

export async function POST(request: Request) {
  const session = await auth();

  if (!session?.user) {
    return new ChatSDKError('unauthorized:config').toResponse();
  }

  let payload: MathConfigInput;

  try {
    const json = await request.json();
    const candidate = typeof json === 'object' && json?.overrides ? json.overrides : json;
    payload = updateMathConfigSchema.parse(candidate);
  } catch (error) {
    if (error instanceof ZodError) {
      const message = error.issues.map((issue) => issue.message).join(', ');
      return new ChatSDKError('bad_request:config', message).toResponse();
    }

    return new ChatSDKError('bad_request:config').toResponse();
  }

  const result = testMathConfig(session.user.id, payload);

  return Response.json(result, { status: 200 });
}
