import {
  Body, Controller, Get, Param, Patch, Req, UnauthorizedException, UseFilters,
} from '@nestjs/common';
import { RestaurantErrorFilter } from './restaurant-error.filter';
import { RestaurantService } from './restaurant.service';

interface AuthenticatedRequest {
  // Set exclusively by the application's verified authentication boundary.
  user?: { userId: string };
  is(type: string): string | false | null;
}

@Controller('restaurants/:restaurantId')
@UseFilters(RestaurantErrorFilter)
export class RestaurantController {
  constructor(private readonly restaurants: RestaurantService) {}

  @Get()
  get(@Req() request: AuthenticatedRequest, @Param('restaurantId') restaurantId: string) {
    return this.restaurants.get(this.userId(request), restaurantId);
  }

  @Patch()
  update(
    @Req() request: AuthenticatedRequest,
    @Param('restaurantId') restaurantId: string,
    @Body() body: unknown,
  ) {
    return this.restaurants.update(
      this.userId(request), restaurantId, request.is('application/json') ? body : undefined,
    );
  }

  private userId(request: AuthenticatedRequest): string {
    const userId = request.user?.userId;
    if (typeof userId !== 'string' || !userId) {
      throw new UnauthorizedException();
    }
    return userId;
  }
}
