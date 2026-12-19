import { Actor } from './actor';

export interface ToolResult {
  ok: boolean;
  data?: unknown;
  error?: { errorCode: string; message: string; statusCode: number };
}

export type Args = Record<string, any>;

export interface Tool {
  name: string;
  description: string;
  isStateChanging: boolean;
  parameters: Record<string, unknown>;
  execute(args: Args, actor: Actor): Promise<ToolResult>;
}
