import { IsOptional, IsString } from 'class-validator';

export class QueryAdminOrderDto {
  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  keyword?: string;

  @IsOptional()
  page?: string;

  @IsOptional()
  pageSize?: string;
}
