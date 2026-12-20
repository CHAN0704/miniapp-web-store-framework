import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength, ValidateNested } from 'class-validator';

export class HomeProductDto {
  @IsString() @MaxLength(100) id: string;
  @IsBoolean() enabled: boolean;
}

export class HomeBlockDto {
  @IsString() @Matches(/^[a-zA-Z0-9_-]{1,80}$/) id: string;
  @IsIn(['search', 'categories', 'products', 'banner', 'promo']) type: string;
  @IsString() @Matches(/\S/, { message: '请填写组件名称' }) @MaxLength(60) title: string;
  @IsBoolean() enabled: boolean;
  @IsOptional() @IsBoolean() showTitle?: boolean;
  @IsOptional() @IsString() @MaxLength(200) subtitle?: string;
  @IsOptional() @IsString() @MaxLength(2000)
  @Matches(/^(|https?:\/\/[^\s]+|\/(?:uploads|assets)\/[^\s]+)$/) image?: string;
  @IsOptional() @IsString() @MaxLength(30) buttonText?: string;
  @IsOptional() @IsIn(['none', 'service', 'category', 'contact', 'search']) targetType?: string;
  @IsOptional() @IsString() @MaxLength(100) targetId?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => HomeProductDto)
  products?: HomeProductDto[];
}

export class HomeLayoutDto {
  @IsString() @MaxLength(100) revision: string;
  @IsArray() @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => HomeBlockDto)
  blocks: HomeBlockDto[];
}
