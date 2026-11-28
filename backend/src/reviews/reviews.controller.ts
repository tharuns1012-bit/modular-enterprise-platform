import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { AuthUser, CurrentUser, Roles } from '../common/auth';
import { PageQueryDto } from '../common/pagination';
import { CreateReviewDto, UpdateReviewDto } from './reviews.dto';
import { ReviewsService } from './reviews.service';

@ApiTags('Reviews')
@Controller()
export class ReviewsController {
  constructor(private service: ReviewsService) {}

  /** Buyer rates an item from a completed order (1-5 stars, optional comment). One per item */
  @Post('reviews') @Roles(Role.BUYER)
  create(@Body() dto: CreateReviewDto, @CurrentUser() user: AuthUser) {
    return this.service.create(dto, user);
  }

  /** Buyer edits their own review */
  @Patch('reviews/:id') @Roles(Role.BUYER)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateReviewDto, @CurrentUser() user: AuthUser) {
    return this.service.update(id, dto, user);
  }

  /** Reviews of a product with the average and star breakdown (anyone who can see the product) */
  @Get('products/:productId/reviews')
  forProduct(@Param('productId', ParseUUIDPipe) productId: string, @CurrentUser() user: AuthUser, @Query() q: PageQueryDto) {
    return this.service.forProduct(productId, user, q);
  }
}
