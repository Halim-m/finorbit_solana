/** Facts one module announces and others react to. Modules never reach into each other's tables. */
export interface DomainEvents {
  'account.deleted': { userId: number };
  /** One person's two accounts become one: every module moves what it holds from `fromUserId` to `intoUserId`, in one transaction. */
  'account.merged': { fromUserId: number; intoUserId: number };
  'onboarding.completed': { userId: number };
  /** The account let go of a wallet: what was measured over it no longer describes this account. */
  'wallet.unlinked': { userId: number; address: string };
  /** Announced inside the answer's transaction, so a win and its entitlement exist together or not at all. */
  'participant.won': { campaignId: number; userId: number; tierId: number; slotNo: number };
  'participant.disqualified': { campaignId: number; userId: number };
  /** Every reward step of the campaign passed for this winner: the reward may be paid. */
  'social.verified': { campaignId: number; userId: number };
  /** A reward step was added to or removed from the campaign: winners not yet paid must (or need no longer) pass them. */
  'social.requirements_changed': { campaignId: number; required: boolean };
}

export type EventType = keyof DomainEvents;

export interface EventBus {
  emit<T extends EventType>(type: T, payload: DomainEvents[T]): Promise<void>;
  on<T extends EventType>(type: T, handler: (payload: DomainEvents[T]) => Promise<void>): void;
}

export const EVENT_BUS = Symbol('EventBus');
