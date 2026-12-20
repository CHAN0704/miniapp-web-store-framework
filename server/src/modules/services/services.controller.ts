import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ServicesService } from './services.service';
import { CreateServiceDto, QueryServiceDto, SetStatusDto, UpdateServiceDto } from './dto/service.dto';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { CopywritingService } from './copywriting.service';
import { CopywritingDto } from './dto/copywriting.dto';
import { ReorderDto } from '../../common/dto/reorder.dto';

@Controller()
export class ServicesController {
  constructor(private readonly services: ServicesService, private readonly copywriting: CopywritingService) {}

  @Public()
  @Get('services')
  listPublic(@Query() q: QueryServiceDto) {
    return this.services.listPublic(q);
  }

  @Public()
  @Get('services/:id')
  detail(@Param('id') id: string) {
    return this.services.detailPublic(id);
  }

  @Public()
  @Get('services/:id/related')
  related(@Param('id') id: string) {
    return this.services.related(id);
  }

  // ---------------------------------------------------------------- 后台

  @Roles('ADMIN')
  @Get('admin/copywriting/status')
  copywritingStatus() { return this.copywriting.status(); }

  @Roles('ADMIN')
  @Post('admin/copywriting/optimize')
  optimize(@CurrentUser('id') id: string, @Body() dto: CopywritingDto) {
    return this.copywriting.optimize(id, dto);
  }

  @Roles('ADMIN')
  @Get('admin/service-order')
  sortList() { return this.services.sortList(); }

  @Roles('ADMIN')
  @Patch('admin/service-order')
  reorder(@Body() dto: ReorderDto) { return this.services.reorder(dto); }

  @Roles('ADMIN')
  @Get('admin/services')
  listAdmin(@Query() q: QueryServiceDto) {
    return this.services.listAdmin(q);
  }

  @Roles('ADMIN')
  @Get('admin/services/:id')
  detailAdmin(@Param('id') id: string) {
    return this.services.detailAdmin(id);
  }

  @Roles('ADMIN')
  @Post('admin/services')
  create(@Body() dto: CreateServiceDto) {
    return this.services.create(dto);
  }

  @Roles('ADMIN')
  @Patch('admin/services/:id')
  update(@Param('id') id: string, @Body() dto: UpdateServiceDto) {
    return this.services.update(id, dto);
  }

  @Roles('ADMIN')
  @Patch('admin/services/:id/status')
  setStatus(@Param('id') id: string, @Body() dto: SetStatusDto) {
    return this.services.setStatus(id, dto.status);
  }

  @Roles('ADMIN')
  @Delete('admin/services/:id')
  remove(@Param('id') id: string) {
    return this.services.remove(id);
  }
}
