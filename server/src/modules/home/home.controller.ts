import { Body, Controller, Get, Put } from '@nestjs/common';
import { HomeService } from './home.service';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { HomeLayoutDto } from './dto/home-layout.dto';

@Controller()
export class HomeController {
  constructor(private readonly home: HomeService) {}

  @Public()
  @Get('home')
  getHome() {
    return this.home.getHome();
  }

  @Roles('ADMIN')
  @Get('admin/home-layout')
  getLayout() { return this.home.getLayoutAdmin(); }

  @Roles('ADMIN')
  @Put('admin/home-layout')
  saveLayout(@Body() dto: HomeLayoutDto) { return this.home.saveLayout(dto); }

  @Public()
  @Get('settings/public')
  publicSettings() {
    return this.home.publicSettings();
  }
}
