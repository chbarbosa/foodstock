import {
  Body, Controller, Get, Param, Patch, Req, UseFilters, UseGuards,
} from '@nestjs/common';
import { IdentityJwtGuard, IdentityUserId } from '../identity/identity-authentication';
import { RestaurantErrorFilter } from './restaurant-error.filter';
import { RestaurantService } from './restaurant.service';

@Controller('restaurants/:restaurantId')
@UseFilters(RestaurantErrorFilter)
@UseGuards(IdentityJwtGuard)
export class RestaurantController {
  constructor(private readonly restaurants: RestaurantService) {}

  @Get()
  get(@IdentityUserId() userId: string, @Param('restaurantId') restaurantId: string) {
    return this.restaurants.get(userId, restaurantId);
  }

  @Patch()
  update(
    @IdentityUserId() userId: string,
    @Req() request: { is(type: string): string | false | null },
    @Param('restaurantId') restaurantId: string,
    @Body() body: unknown,
  ) {
    return this.restaurants.update(
      userId, restaurantId, request.is('application/json') ? body : undefined,
    );
  }
}
