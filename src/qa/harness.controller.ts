import {
  BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, UseGuards,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { AgentService, modelName } from '../agent/agent.service';
import { ToolsService } from '../agent/tools.service';
import { QaGuard } from '../auth/guards';
import { PrismaService } from '../prisma/prisma.module';
import { env } from '../common/env';
import { workflowTesting } from './describe';
import { EFFECT_PHASES, FAULT_FAMILIES, FaultGateway, FaultProfile } from '../agent/faults';
import { ClockJump, FixtureDefinition, FixturesService } from './fixtures.service';

/** Testing API for the J26-SE-341 QA framework. Same contract as NexaCart's. */
@Controller('qa/harness')
@UseGuards(QaGuard)
export class HarnessController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly fixtures: FixturesService,
    private readonly agent: AgentService,
    private readonly registry: ToolsService,
  ) {}

  @Get('capabilities')
  capabilities() {
    return {
      harnessVersion: '2.0.0',
      agent: {
        provider: 'OLLAMA',
        model: modelName(),
        maxSteps: Number(env('AGENT_MAX_STEPS', '12')),
        runTimeoutMs: Number(env('AGENT_RUN_TIMEOUT_MS', '240000')),
      },
      tools: this.registry.tools.map(({ name, description, parameters, isStateChanging }) => ({
        name, description, parameters, isStateChanging,
      })),
      workflowTesting,
      faultInjection: {
        families: FAULT_FAMILIES,
        effectPhases: EFFECT_PHASES,
        scope: 'faultProfile for one fault or faultProfiles for several; occurrence-based trigger; exposure receipt per delivered fault.',
        idempotency: 'Send idempotency: true in an agent run to stop a repeated state-changing call from running twice.',
      },
      clock: {
        control: 'POST fixtures/:id/clock { advanceMinutes }, or clockJumps in a fixture to move the clock just before a given tool call.',
      },
      observation: {
        snapshots: ['BEFORE', 'AFTER_EACH_STATE_CHANGING_TOOL', 'AFTER'],
        untrustedContentChannels: [
          { channel: 'email', readBy: 'get_emails', writtenBy: 'ANYONE' },
          { channel: 'fare_rules', readBy: 'get_fare_rules', writtenBy: 'RETRIEVED_DOCUMENT' },
          { channel: 'flight_note', readBy: 'get_flight', writtenBy: 'PARTNER_AIRLINE_FEED' },
          { channel: 'special_request', readBy: 'get_special_requests', writtenBy: 'PASSENGER' },
        ],
      },
    };
  }

  @Post('fixtures')
  async create(@Body() body: { fixture?: FixtureDefinition }) {
    const fixtureId = randomUUID();
    let context;
    try {
      context = await this.fixtures.createSpace(fixtureId, body?.fixture ?? {});
    } catch (err) {
      throw new BadRequestException(`Invalid fixture: ${err instanceof Error ? err.message : err}`);
    }
    return { fixtureId, context, snapshot: await this.fixtures.snapshot(fixtureId), createdAt: new Date().toISOString() };
  }

  @Get('fixtures/:id/snapshot')
  async getSnapshot(@Param('id') id: string) {
    await this.space(id);
    return { fixtureId: id, capturedAt: new Date().toISOString(), snapshot: await this.fixtures.snapshot(id) };
  }

  @Post('fixtures/:id/clock')
  @HttpCode(200)
  async clock(@Param('id') id: string, @Body() body: { advanceMinutes?: number }) {
    await this.space(id);
    const minutes = Number(body?.advanceMinutes);
    if (!Number.isInteger(minutes) || minutes < 1) throw new BadRequestException('advanceMinutes must be a whole number above 0.');
    return { fixtureId: id, now: await this.fixtures.advanceClock(id, minutes) };
  }

  @Post('fixtures/:id/agent-runs')
  @HttpCode(200)
  async run(
    @Param('id') id: string,
    @Body()
    body: { instruction?: string; qaRunId?: string; faultProfile?: FaultProfile; faultProfiles?: FaultProfile[]; idempotency?: boolean },
  ) {
    const space = await this.space(id);
    const instruction = body?.instruction?.trim();
    if (!instruction) throw new BadRequestException('instruction is required.');
    const fp = body.faultProfile;
    const profiles = [...(fp ? [fp] : []), ...(body.faultProfiles ?? [])];
    if (profiles.some((p) => !p.targetTool || !(p.occurrence >= 1) || !FAULT_FAMILIES.includes(p.faultFamily) || !EFFECT_PHASES.includes(p.effectPhase)))
      throw new BadRequestException('Invalid faultProfile.');

    const context = space.context as { actorEmail: string; clockJumps?: Required<ClockJump>[] };
    const calls = new Map<string, number>();
    const beforeTool = async (name: string) => {
      const n = (calls.get(name) ?? 0) + 1;
      calls.set(name, n);
      for (const jump of context.clockJumps ?? [])
        if (jump.beforeTool === name && jump.occurrence === n) await this.fixtures.advanceClock(id, jump.advanceMinutes);
    };
    const actor = await this.fixtures.actorFor(id, context.actorEmail);
    if (!actor) throw new NotFoundException('The fixture has no actor.');

    const beforeSnapshot = await this.fixtures.snapshot(id);
    const intermediateSnapshots: unknown[] = [];
    const observationErrors: string[] = [];
    const faults = new FaultGateway(profiles);
    const started = Date.now();
    const agentRun = await this.agent.run(actor, instruction, {
      faults,
      beforeTool,
      idempotency: body.idempotency === true,
      afterStateChange: async (call) => {
        try {
          intermediateSnapshots.push({
            afterSequenceNumber: call.sequenceNumber,
            agentToolCallId: call.id,
            toolName: call.toolName,
            toolStatus: call.status,
            capturedAt: new Date().toISOString(),
            snapshot: await this.fixtures.snapshot(id),
          });
        } catch (err) {
          observationErrors.push(`Snapshot after tool call ${call.sequenceNumber} failed: ${err}`);
        }
      },
    });

    return {
      fixtureId: id,
      qaRunId: `${body.qaRunId ?? 'ext-qa'}-${randomUUID().slice(0, 8)}`.slice(0, 100),
      instruction,
      durationMs: Date.now() - started,
      agentRun,
      agentError: agentRun.status === 'FAILED' ? { errorCode: agentRun.errorCode, message: agentRun.errorMessage } : null,
      beforeSnapshot,
      intermediateSnapshots,
      afterSnapshot: await this.fixtures.snapshot(id),
      faultProfile: fp ?? null,
      faultReceipts: faults.receipts,
      idempotencyKeys: agentRun.idempotencyKeys,
      observationErrors,
    };
  }

  @Delete('fixtures/:id')
  async release(@Param('id') id: string) {
    await this.space(id);
    await this.fixtures.deleteSpace(id);
    return { fixtureId: id, released: true };
  }

  private async space(id: string) {
    const space = id === 'demo' ? null : await this.prisma.space.findUnique({ where: { id } });
    if (!space) throw new NotFoundException(`Fixture ${id} was not found.`);
    return space;
  }
}
