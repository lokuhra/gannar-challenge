import { Global, Module } from '@nestjs/common';
import { DATABASE_PROBE, DatabaseService } from './database.service';

@Global()
@Module({
  providers: [DatabaseService, { provide: DATABASE_PROBE, useExisting: DatabaseService }],
  exports: [DatabaseService, DATABASE_PROBE],
})
export class DatabaseModule {}
