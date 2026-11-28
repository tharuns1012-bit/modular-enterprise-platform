import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuthUser, CurrentUser, Roles } from '../common/auth';
import { CreateNoteDto, CrmQueryDto } from './crm.dto';
import { CrmService } from './crm.service';
import { ApiTags } from '@nestjs/swagger';

@ApiTags('CRM')
@Controller('crm')
@Roles(Role.SUPER_ADMIN, Role.ENTERPRISE)
export class CrmController {
  constructor(private service: CrmService) {}

  @Get('customers')
  customers(@CurrentUser() user: AuthUser, @Query() q: CrmQueryDto) {
    return this.service.customers(user, q);
  }

  @Get('customers/:id')
  customer(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.service.customer(id, user);
  }

  @Post('customers/:id/notes')
  addNote(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateNoteDto, @CurrentUser() user: AuthUser) {
    return this.service.addNote(id, dto.note, user);
  }
}
