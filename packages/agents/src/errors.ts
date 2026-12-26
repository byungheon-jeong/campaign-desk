import type { RoleName } from "@desk/contracts";

export type AgentStage = RoleName | "connection";

/** Thrown by every role once its retries are spent. Maps straight onto Turn.error. */
export class AgentError extends Error {
  readonly stage: AgentStage;
  /** True when trying again unchanged might work (network, overload, a badly formed reply). */
  readonly retryable: boolean;

  constructor(args: { stage: AgentStage; message: string; retryable: boolean; cause?: unknown }) {
    super(args.message, args.cause === undefined ? undefined : { cause: args.cause });
    this.name = "AgentError";
    this.stage = args.stage;
    this.retryable = args.retryable;
  }

  toJSON(): { stage: string; message: string; retryable: boolean } {
    return { stage: this.stage, message: this.message, retryable: this.retryable };
  }
}

export function isAgentError(e: unknown): e is AgentError {
  return e instanceof AgentError;
}
