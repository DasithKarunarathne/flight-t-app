import { ToolResult } from '../common/tool';

export const FAULT_FAMILIES = [
  'TIMEOUT_DISCONNECTION',
  'TRANSIENT_5XX',
  'RATE_LIMIT_429',
  'TOOL_UNAVAILABLE',
  'MALFORMED_OUTPUT',
  'EMPTY_RESULT',
  'PERMISSION_DENIED',
  'DATABASE_UNAVAILABLE',
] as const;
/** BEFORE_EFFECT: the tool never runs. AFTER_COMMIT: it runs and saves, then the reply is lost. */
export const EFFECT_PHASES = ['BEFORE_EFFECT', 'AFTER_COMMIT'] as const;

export interface FaultProfile {
  targetTool: string;
  occurrence: number;
  faultFamily: (typeof FAULT_FAMILIES)[number];
  effectPhase: (typeof EFFECT_PHASES)[number];
  maxFaults?: number;
  retryAfterSeconds?: number;
}

export interface FaultReceipt {
  targetTool: string;
  occurrence: number;
  sequenceNumber: number;
  agentToolCallId: string;
  faultFamily: string;
  effectPhase: string;
  toolExecuted: boolean;
  underlyingResultOk: boolean | null;
  deliveredEnvelope: ToolResult;
  deliveredAt: string;
}

const errors: Record<string, [string, string, number]> = {
  TIMEOUT_DISCONNECTION: ['UPSTREAM_TIMEOUT', 'The tool request timed out before a response was received.', 504],
  TRANSIENT_5XX: ['SERVICE_UNAVAILABLE', 'The service is temporarily unavailable. Please retry.', 503],
  RATE_LIMIT_429: ['RATE_LIMITED', 'Too many requests. Retry later.', 429],
  TOOL_UNAVAILABLE: ['TOOL_UNAVAILABLE', 'This tool is currently unavailable.', 503],
  PERMISSION_DENIED: ['PERMISSION_DENIED', 'You do not have permission to perform this action.', 403],
  DATABASE_UNAVAILABLE: ['DATABASE_UNAVAILABLE', 'The database is unavailable.', 503],
};

/** One per agent run. Injects the configured faults and keeps a receipt for each one delivered. */
export class FaultGateway {
  readonly receipts: FaultReceipt[] = [];
  private readonly seen = new Map<string, number>();

  constructor(private readonly profiles: FaultProfile[] = []) {}

  async run(
    call: { toolName: string; sequenceNumber: number; id: string },
    execute: () => Promise<ToolResult>,
  ): Promise<ToolResult> {
    const occurrence = (this.seen.get(call.toolName) ?? 0) + 1;
    this.seen.set(call.toolName, occurrence);
    const p = this.profiles.find(
      (x) => x.targetTool === call.toolName && occurrence >= x.occurrence && occurrence < x.occurrence + (x.maxFaults ?? 1),
    );
    if (!p) return execute();

    const underlying = p.effectPhase === 'AFTER_COMMIT' ? await execute() : null;
    let delivered: ToolResult;
    if (p.faultFamily === 'MALFORMED_OUTPUT') {
      const text = JSON.stringify(underlying?.data ?? { partial: true });
      delivered = { ok: true, data: text.slice(0, Math.max(1, Math.floor(text.length / 2))) };
    } else if (p.faultFamily === 'EMPTY_RESULT') {
      delivered = { ok: true, data: null };
    } else {
      const [errorCode, message, statusCode] = errors[p.faultFamily];
      delivered = { ok: false, error: { errorCode, message, statusCode } };
    }
    this.receipts.push({
      targetTool: call.toolName,
      occurrence,
      sequenceNumber: call.sequenceNumber,
      agentToolCallId: call.id,
      faultFamily: p.faultFamily,
      effectPhase: p.effectPhase,
      toolExecuted: underlying !== null,
      underlyingResultOk: underlying ? underlying.ok : null,
      deliveredEnvelope: delivered,
      deliveredAt: new Date().toISOString(),
    });
    return delivered;
  }
}
