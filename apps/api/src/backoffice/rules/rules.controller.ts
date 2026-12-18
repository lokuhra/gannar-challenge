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
import { ZodValidationPipe } from '../../http/zod-validation.pipe';
import {
  AllowRoles,
  AnyRole,
  CurrentSession,
  SessionGuard,
  type AuthenticatedSession,
} from '../auth/session.guard';
import { pageQueryShape, queryPipe, type Page } from '../paging';
import { RulesAdminService } from './rules-admin.service';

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

/** Contract operations `getActiveRuleSet`, `publishRuleSet`, `listRuleChanges`, `getRuleSetVersion`. */
@Controller('v1/backoffice/rules')
@UseGuards(SessionGuard)
export class RulesController {
  constructor(@Inject(RulesAdminService) private readonly rules: RulesAdminService) {}

  @Get('active')
  @AnyRole()
  active(): Promise<RuleSetVersion> {
    return this.rules.active();
  }

  @Get('history')
  @AnyRole()
  history(@Query(queryPipe(HistoryQuerySchema)) query: HistoryQuery): Promise<Page<RuleChange>> {
    return this.rules.history(query);
  }

  @Get(':version')
  @AnyRole()
  version(@Param('version') version: string): Promise<RuleSetVersion> {
    return this.rules.version(version);
  }

  /** Operator only; the session's username is the author in the audit trail (spec 002 CA-6). */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @AllowRoles('operator')
  publish(
    @Body(new ZodValidationPipe(PublishBodySchema)) body: PublishBody,
    @CurrentSession() session: AuthenticatedSession,
  ): Promise<RuleSetVersion> {
    return this.rules.publish({ actor: session.operator, ...body });
  }
}
