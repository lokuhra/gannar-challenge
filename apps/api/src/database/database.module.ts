import { Global, Module } from '@nestjs/common';
import { BackofficeDatabaseService, DATABASE_PROBE, DatabaseService } from './database.service';

@Global()
@Module({
  providers: [
    DatabaseService,
    BackofficeDatabaseService,
    { provide: DATABASE_PROBE, useExisting: DatabaseService },
  ],
  exports: [DatabaseService, BackofficeDatabaseService, DATABASE_PROBE],
})
export class DatabaseModule {}
