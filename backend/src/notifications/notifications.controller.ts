import { Controller, Get, HttpCode, MessageEvent, Param, ParseUUIDPipe, Patch, Post, Query, Sse } from '@nestjs/common';
import { ApiProduces, ApiTags } from '@nestjs/swagger';
import { Observable } from 'rxjs';
import { SkipActivity } from '../activity/activity.interceptor';
import { AuthUser, CurrentUser } from '../common/auth';
import { NotificationQueryDto } from './notifications.dto';
import { NotificationsService } from './notifications.service';

// Every role gets notifications; each user only ever sees their own.
@ApiTags('Notifications')
@Controller('notifications')
@SkipActivity() // reading/marking notifications is not platform activity worth auditing
export class NotificationsController {
  constructor(private service: NotificationsService) {}

  /** Your notifications, newest first, plus the unread count */
  @Get()
  list(@CurrentUser() user: AuthUser, @Query() q: NotificationQueryDto) {
    return this.service.list(user, q);
  }

  /**
   * Live stream (Server-Sent Events). Events: `ready` (subscribed), `notification`, `ping` (heartbeat),
   * `end` (session logged out). Send the usual Bearer token; browsers read it with fetch().
   */
  @Sse('stream') @ApiProduces('text/event-stream')
  stream(@CurrentUser() user: AuthUser): Observable<MessageEvent> {
    return this.service.stream(user);
  }

  /** Mark one notification as read */
  @Patch(':id/read')
  markRead(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.service.markRead(id, user);
  }

  /** Mark all your notifications as read */
  @Post('read-all') @HttpCode(200)
  markAllRead(@CurrentUser() user: AuthUser) {
    return this.service.markAllRead(user);
  }
}
