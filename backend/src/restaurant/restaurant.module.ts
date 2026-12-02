import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module';
import { RestaurantController } from './restaurant.controller';
import { RestaurantErrorFilter } from './restaurant-error.filter';
import { RestaurantService } from './restaurant.service';

@Module({
  imports: [IdentityModule],
  controllers: [RestaurantController],
  providers: [RestaurantService, RestaurantErrorFilter],
})
export class RestaurantModule {}
