import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { RuleChange, RuleSetVersion } from 'contracts';
import { z } from 'zod';
import { ApiException } from '../../http/api-exception';
import { ZodValidationPipe } from '../../http/zod-validation.pipe';
import { RulesService } from '../../rules/rules.service';
import { assertNever } from '../assert-never';
import {
  AllowRoles,
  AnyRole,
  CurrentSession,
  SessionGuard,
  type AuthenticatedSession,
} from '../auth/session.guard';
import { pageQueryShape, queryPipe, withCursor, type Page } from '../paging';

/**
 * Envelope of `publishRuleSet`. The rule set itself (and the reason's length after trimming) is
 * validated by `RulesService`, which reports every problem as 400 RULESET_INVALID with its path.
 */
const PublishBodySchema = z.strictObject({
  baseVersion: z.int().min(1),
  rules: z.unknown(),
  reason: z.string().max(500),
});
type PublishBody = z.output<typeof PublishBodySchema>;

const HistoryQuerySchema = z.strictObject(pageQueryShape);
type HistoryQuery = z.output<typeof HistoryQuerySchema>;

/** Path `version`: a positive integer without sign, leading zeros or decimals. */
const VERSION_PATTERN = /^[1-9]\d{0,8}$/;

/** Contract operations `getActiveRuleSet`, `publishRuleSet`, `listRuleChanges`, `getRuleSetVersion`. */
@Controller('v1/backoffice/rules')
@UseGuards(SessionGuard)
export class RulesController {
  constructor(@Inject(RulesService) private readonly rules: RulesService) {}

  @Get('active')
  @AnyRole()
  active(): Promise<RuleSetVersion> {
    return this.rules.active();
  }

  @Get('history')
  @AnyRole()
  history(@Query(queryPipe(HistoryQuerySchema)) query: HistoryQuery): Promise<Page<RuleChange>> {
    const { limit, cursor } = query;
    return withCursor(() =>
      this.rules.history(cursor === undefined ? { limit } : { limit, cursor }),
    );
  }

  @Get(':version')
  @AnyRole()
  async version(@Param('version') version: string): Promise<RuleSetVersion> {
    const found = VERSION_PATTERN.test(version)
      ? await this.rules.version(Number(version))
      : undefined;
    if (!found)
      throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Rule set version not found');
    return found;
  }

  /** Operator only; the session's username is the author in the audit trail (spec 002 CA-6). */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @AllowRoles('operator')
  async publish(
    @Body(new ZodValidationPipe(PublishBodySchema)) body: PublishBody,
    @CurrentSession() session: AuthenticatedSession,
  ): Promise<RuleSetVersion> {
    const outcome = await this.rules.publish({ actor: session.operator, ...body });
    switch (outcome.kind) {
      case 'PUBLISHED':
        return outcome.ruleSet;
      case 'INVALID':
        throw new ApiException(
          HttpStatus.BAD_REQUEST,
          'RULESET_INVALID',
          'Rule set is invalid',
          outcome.issues,
        );
      case 'STALE':
        throw new ApiException(
          HttpStatus.CONFLICT,
          'RULESET_STALE',
          `Version ${String(outcome.activeVersion)} is active; reload and edit it`,
        );
      case 'FORBIDDEN':
        throw new ApiException(HttpStatus.FORBIDDEN, 'FORBIDDEN', 'Role not allowed');
      default:
        return assertNever(outcome);
    }
  }
}
