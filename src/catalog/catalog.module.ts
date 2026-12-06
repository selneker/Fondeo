import { Module } from '@nestjs/common';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { GamesService } from './games.service';
import { CatalogService } from './catalog.service';
import { CatalogController } from './catalog.controller';

@Module({
  imports: [SubscriptionsModule],
  providers: [GamesService, CatalogService],
  controllers: [CatalogController],
  exports: [GamesService, CatalogService],
})
export class CatalogModule {}
