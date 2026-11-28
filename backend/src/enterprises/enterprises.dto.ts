import { PartialType, OmitType } from '@nestjs/mapped-types';
import { EnterpriseStatus } from '@prisma/client';
import { IsEmail, IsEnum, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { SearchQueryDto } from '../common/pagination.dto';

export class CreateEnterpriseDto {
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsEmail() email!: string;
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  /** Manual on/off. PENDING/REJECTED only come from sign-up + approve/reject. */
  @IsOptional() @IsIn(['ACTIVE', 'INACTIVE']) status?: 'ACTIVE' | 'INACTIVE';
  // Login account for the enterprise admin, created together with the enterprise.
  @IsString() @MinLength(2) @MaxLength(120) adminName!: string;
  @IsEmail() adminEmail!: string;
  @IsString() @MinLength(6) @MaxLength(200) adminPassword!: string;
}

export class UpdateEnterpriseDto extends PartialType(
  OmitType(CreateEnterpriseDto, ['adminName', 'adminEmail', 'adminPassword'] as const),
) {}

/** Public self sign-up: same fields, but the status is always PENDING. */
export class RegisterEnterpriseDto extends OmitType(CreateEnterpriseDto, ['status'] as const) {}

export class EnterpriseQueryDto extends SearchQueryDto {
  @IsOptional() @IsEnum(EnterpriseStatus) status?: EnterpriseStatus;
}

export class RejectEnterpriseDto {
  /** Shown to the applicant when they try to sign in */
  @IsString() @MinLength(5) @MaxLength(500) reason!: string;
}
