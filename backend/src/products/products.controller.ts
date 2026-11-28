import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuthUser, CurrentUser, Roles } from '../common/auth';
import { CreateProductDto, ProductQueryDto, RestockDto, UpdateProductDto } from './products.dto';
import { ProductsService } from './products.service';
import { ApiTags } from '@nestjs/swagger';

@ApiTags('Products')
@Controller('products')
@Roles(Role.SUPER_ADMIN, Role.ENTERPRISE, Role.SELLER)
export class ProductsController {
  constructor(private service: ProductsService) {}

  @Get() @Roles(Role.SUPER_ADMIN, Role.ENTERPRISE, Role.SELLER, Role.BUYER)
  findAll(@CurrentUser() user: AuthUser, @Query() q: ProductQueryDto) {
    return this.service.findAll(user, q);
  }

  @Get('categories') @Roles(Role.SUPER_ADMIN, Role.ENTERPRISE, Role.SELLER, Role.BUYER)
  categories(@CurrentUser() user: AuthUser) {
    return this.service.categories(user);
  }

  @Get(':id') @Roles(Role.SUPER_ADMIN, Role.ENTERPRISE, Role.SELLER, Role.BUYER)
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.service.findOne(id, user);
  }

  @Post()
  create(@Body() dto: CreateProductDto, @CurrentUser() user: AuthUser) {
    return this.service.create(dto, user);
  }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateProductDto, @CurrentUser() user: AuthUser) {
    return this.service.update(id, dto, user);
  }

  /** Add stock (atomic). Sellers restock their own products; enterprises any of theirs */
  @Patch(':id/restock')
  restock(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RestockDto, @CurrentUser() user: AuthUser) {
    return this.service.restock(id, dto.add, user);
  }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.service.remove(id, user);
  }
}
