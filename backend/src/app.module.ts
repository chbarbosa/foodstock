import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { IdentityModule } from './identity/identity.module';
import { InventoryModule } from './inventory/inventory.module';
import { NotificationModule } from './notification/notification.module';
import { RestaurantModule } from './restaurant/restaurant.module';

@Module({
  imports: [IdentityModule, RestaurantModule, InventoryModule, NotificationModule],
  controllers: [HealthController],
})
export class AppModule {}
