import type { UserType } from '@/app/(auth)/auth';
import type { ChatModel } from './models';

export interface MathEntitlements {
  requestsPerMinute: number;
  sessionRequestsPerMinute: number;
  backoffMs: number;
}

interface Entitlements {
  maxMessagesPerDay: number;
  availableChatModelIds: Array<ChatModel['id']>;
  math: MathEntitlements;
}

const guestMathEntitlements: MathEntitlements = {
  requestsPerMinute: 12,
  sessionRequestsPerMinute: 6,
  backoffMs: 15_000,
};

const regularMathEntitlements: MathEntitlements = {
  requestsPerMinute: 30,
  sessionRequestsPerMinute: 15,
  backoffMs: 10_000,
};

export const entitlementsByUserType: Record<UserType, Entitlements> = {
  /*
   * For users without an account
   */
  guest: {
    maxMessagesPerDay: 20,
    availableChatModelIds: ['chat-model', 'chat-model-reasoning'],
    math: guestMathEntitlements,
  },

  /*
   * For users with an account
   */
  regular: {
    maxMessagesPerDay: 100,
    availableChatModelIds: ['chat-model', 'chat-model-reasoning'],
    math: regularMathEntitlements,
  },

  /*
   * TODO: For users with an account and a paid membership
   */
};
