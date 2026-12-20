import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { CategoriesService } from './categories.service';
import { CreateCategoryDto, UpdateCategoryDto } from './dto/category.dto';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ReorderDto } from '../../common/dto/reorder.dto';

@Controller()
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Public()
  @Get('categories')
  listPublic() {
    return this.categories.listPublic();
  }

  // ---------------------------------------------------------------- 后台

  @Roles('ADMIN')
  @Get('admin/category-order')
  sortList() { return this.categories.sortList(); }

  @Roles('ADMIN')
  @Patch('admin/category-order')
  reorder(@Body() dto: ReorderDto) { return this.categories.reorder(dto); }

  @Roles('ADMIN')
  @Get('admin/categories')
  listAdmin() {
    return this.categories.listAdmin();
  }

  @Roles('ADMIN')
  @Post('admin/categories')
  create(@Body() dto: CreateCategoryDto) {
    return this.categories.create(dto);
  }

  @Roles('ADMIN')
  @Patch('admin/categories/:id')
  update(@Param('id') id: string, @Body() dto: UpdateCategoryDto) {
    return this.categories.update(id, dto);
  }

  @Roles('ADMIN')
  @Delete('admin/categories/:id')
  remove(@Param('id') id: string) {
    return this.categories.remove(id);
  }
}
