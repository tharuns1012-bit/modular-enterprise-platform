import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuthUser, CurrentUser, Roles } from '../common/auth';
import { CreateEnterpriseDto, EnterpriseQueryDto, RejectEnterpriseDto, UpdateEnterpriseDto } from './enterprises.dto';
import { EnterprisesService } from './enterprises.service';
import { ApiTags } from '@nestjs/swagger';

@ApiTags('Enterprises')
@Controller('enterprises')
@Roles(Role.SUPER_ADMIN)
export class EnterprisesController {
  constructor(private service: EnterprisesService) {}

  @Get()
  findAll(@Query() q: EnterpriseQueryDto) {
    return this.service.findAll(q);
  }

  @Get(':id') @Roles(Role.SUPER_ADMIN, Role.ENTERPRISE)
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.service.findOne(id, user);
  }

  @Post()
  create(@Body() dto: CreateEnterpriseDto) {
    return this.service.create(dto);
  }

  /** Approve a pending sign-up: the enterprise becomes ACTIVE and its admin can sign in */
  @Post(':id/approve') @HttpCode(200)
  approve(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.review(id, true);
  }

  /** Reject a pending sign-up with a reason (shown to the applicant when they try to sign in) */
  @Post(':id/reject') @HttpCode(200)
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RejectEnterpriseDto) {
    return this.service.review(id, false, dto.reason.trim());
  }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateEnterpriseDto) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id);
  }
}
