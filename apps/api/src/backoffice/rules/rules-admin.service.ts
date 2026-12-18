import { HttpStatus } from '@nestjs/common';
import type { RuleChange, RuleSetVersion } from 'contracts';
import { ApiException } from '../../http/api-exception';
import type { PublishCommand, RulesService } from '../../rules/rules.service';
import { assertNever } from '../assert-never';
import type { Page } from '../paging';
import { withCursor } from '../paging';

/** Path `version`: a positive integer without sign, leading zeros or decimals. */
const VERSION_PATTERN = /^[1-9]\d{0,8}$/;

/** The rule set operations of the back office, answering with contract errors (spec 002 CA-6). */
export class RulesAdminService {
  constructor(private readonly rules: RulesService) {}

  active(): Promise<RuleSetVersion> {
    return this.rules.active();
  }

  history(query: { limit: number; cursor?: string | undefined }): Promise<Page<RuleChange>> {
    const { limit, cursor } = query;
    return withCursor(() =>
      this.rules.history(cursor === undefined ? { limit } : { limit, cursor }),
    );
  }

  /** The version in the path, or 404 NOT_FOUND when it is malformed or unknown. */
  async version(version: string): Promise<RuleSetVersion> {
    const found = VERSION_PATTERN.test(version)
      ? await this.rules.version(Number(version))
      : undefined;
    if (!found)
      throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Rule set version not found');
    return found;
  }

  async publish(command: PublishCommand): Promise<RuleSetVersion> {
    const outcome = await this.rules.publish(command);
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
