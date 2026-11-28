import { Role } from '@prisma/client';
import { IsBoolean, IsEmail, IsEnum, IsIn, IsOptional, IsString, IsUUID, MinLength } from 'class-validator';
import { SearchQueryDto } from '../common/pagination';

export class UserQueryDto extends SearchQueryDto {
  @IsOptional() @IsEnum(Role) role?: Role;
}

export class CreateUserDto {
  @IsString() @MinLength(2) name!: string;
  @IsEmail() email!: string;
  @IsString() @MinLength(6) password!: string;
  // Sellers/Buyers are created from their own modules (they need a profile).
  @IsIn(['SUPER_ADMIN', 'ENTERPRISE']) role!: 'SUPER_ADMIN' | 'ENTERPRISE';
  @IsOptional() @IsUUID() enterpriseId?: string;
}

export class UpdateUserDto {
  @IsOptional() @IsString() @MinLength(2) name?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsString() @MinLength(6) password?: string;
}
