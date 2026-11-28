import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../common/auth';
import { ActivityQueryDto } from './activity.dto';
import { ActivityService } from './activity.service';

@ApiTags('Activity')
@Controller('activity')
@Roles(Role.SUPER_ADMIN)
export class ActivityController {
  constructor(private service: ActivityService) {}

  /** Platform audit log (Super Admin): logins, failed logins, and every create/update/delete */
  @Get()
  list(@Query() q: ActivityQueryDto) {
    return this.service.list(q);
  }
}
