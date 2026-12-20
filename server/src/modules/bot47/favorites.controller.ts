import { Body, Controller, Delete, Get, Param, Post, Query, Req } from '@nestjs/common';
import { FavoritesService } from './favorites.service';
// Authenticated by the global JWT guard (no @Public). userId always comes from the token, never from input.
@Controller('favorites')
export class FavoritesController {
  constructor(private readonly favorites: FavoritesService) {}
  @Get() list(@Req() req: any) { return this.favorites.list(req.user.id ?? req.user.sub); }
  @Get('status') status(@Req() req: any, @Query('serviceIds') ids: string) { return this.favorites.status(req.user.id ?? req.user.sub, ids); }
  @Post() add(@Req() req: any, @Body() body: { serviceId: string }) { return this.favorites.add(req.user.id ?? req.user.sub, String(body?.serviceId || '')); }
  @Delete(':serviceId') remove(@Req() req: any, @Param('serviceId') serviceId: string) { return this.favorites.remove(req.user.id ?? req.user.sub, serviceId); }
}
