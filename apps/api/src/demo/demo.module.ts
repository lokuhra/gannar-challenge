import { Module } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { ProviderKeyGuard } from '../wallet/provider-key.guard';
import { DemoController } from './demo.controller';
import { DemoRepository } from './demo.repository';

@Module({
  controllers: [DemoController],
  providers: [
    ProviderKeyGuard,
    {
      provide: DemoRepository,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) => new DemoRepository(database.pool),
    },
  ],
})
export class DemoModule {}
