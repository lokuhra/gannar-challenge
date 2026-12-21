import { readFileSync } from 'node:fs';
import { Controller, Get, Header } from '@nestjs/common';
import { Public } from '../http/public.decorator';
import { contractPath } from './contract-path';

/** The raw contract, for a reviewer. Swagger UI is registered by the module. */
@Controller()
export class OpenApiController {
  // Read once: a public route must not do disk I/O on the event loop for every request.
  private readonly contract = readFileSync(contractPath(), 'utf8');

  @Get('openapi.yaml')
  @Public()
  @Header('content-type', 'application/yaml; charset=utf-8')
  @Header('cache-control', 'no-store')
  getContract(): string {
    return this.contract;
  }
}
