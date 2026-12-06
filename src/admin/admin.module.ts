import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { AdminService } from './admin.service';
import { AdminController } from './admin.controller';

@Module({
  imports: [SubscriptionsModule, CatalogModule],
  providers: [AdminService],
  controllers: [AdminController],
})
export class AdminModule {}
