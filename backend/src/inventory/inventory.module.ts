import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module';
import { IngredientsController, InventoryHttpErrors } from './ingredients.controller';
import { IngredientsService } from './ingredients.service';

@Module({
  imports: [IdentityModule],
  controllers: [IngredientsController],
  providers: [IngredientsService, InventoryHttpErrors],
})
export class InventoryModule {}
