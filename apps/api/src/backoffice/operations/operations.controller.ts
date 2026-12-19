import { Controller, Get, Inject, UseGuards } from '@nestjs/common';
import type { OperationsView } from 'contracts';
import { AnyRole, SessionGuard } from '../auth/session.guard';
import { OperationsService } from './operations.service';

/** Contract operation `getOperations` (both roles): the live operations view, read only. */
@Controller('v1/backoffice')
@UseGuards(SessionGuard)
@AnyRole()
export class OperationsController {
  constructor(@Inject(OperationsService) private readonly operations: OperationsService) {}

  @Get('operations')
  view(): Promise<OperationsView> {
    return this.operations.view();
  }
}
