import { CustomerStatus } from '@prisma/client';
import { IsEnum, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { SearchQueryDto } from '../common/pagination.dto';

export class CrmQueryDto extends SearchQueryDto {
  @IsOptional() @IsEnum(CustomerStatus) status?: CustomerStatus;
}

export class CreateNoteDto {
  @IsString() @MinLength(1) @MaxLength(2000) note!: string;
}
