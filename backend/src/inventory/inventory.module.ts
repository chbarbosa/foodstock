import { Module } from '@nestjs/common';
import { IngredientsController, InventoryHttpErrors } from './ingredients.controller';
import { IngredientsService } from './ingredients.service';

@Module({
  controllers: [IngredientsController],
  providers: [IngredientsService, InventoryHttpErrors],
})
export class InventoryModule {}
