import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuthUser, CurrentUser, Roles } from '../common/auth';
import { SearchQueryDto } from '../common/pagination';
import { CreateBuyerDto, UpdateBuyerDto } from './buyers.dto';
import { BuyersService } from './buyers.service';
import { ApiTags } from '@nestjs/swagger';

@ApiTags('Buyers')
@Controller('buyers')
@Roles(Role.SUPER_ADMIN, Role.ENTERPRISE)
export class BuyersController {
  constructor(private service: BuyersService) {}

  // Sellers can view buyers relevant to them (those who ordered their products).
  @Get() @Roles(Role.SUPER_ADMIN, Role.ENTERPRISE, Role.SELLER)
  findAll(@CurrentUser() user: AuthUser, @Query() q: SearchQueryDto) {
    return this.service.findAll(user, q);
  }

  @Get(':id') @Roles(Role.SUPER_ADMIN, Role.ENTERPRISE, Role.SELLER)
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.service.findOne(id, user);
  }

  @Post()
  create(@Body() dto: CreateBuyerDto, @CurrentUser() user: AuthUser) {
    return this.service.create(dto, user);
  }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateBuyerDto, @CurrentUser() user: AuthUser) {
    return this.service.update(id, dto, user);
  }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.service.remove(id, user);
  }
}
