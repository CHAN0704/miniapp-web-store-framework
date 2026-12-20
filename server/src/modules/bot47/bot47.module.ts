import { Module } from '@nestjs/common';
import { Bot47BuyerController } from './account.controller';
import { AccountDeletionService } from './account-deletion.service';
import { FavoritesModule } from './favorites.module';

@Module({
  // FavoritesModule 仅在此挂载，移除会导致收藏路由消失
  imports: [FavoritesModule],
  controllers: [Bot47BuyerController],
  providers: [AccountDeletionService],
})
export class Bot47Module {}
