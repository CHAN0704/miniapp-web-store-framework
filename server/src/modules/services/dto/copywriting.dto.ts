import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class CopywritingDto {
  @IsString() @MaxLength(60) title: string;
  @IsOptional() @IsString() @MaxLength(120) subtitle?: string;
  @IsString() @MaxLength(5000) summary: string;
  @IsOptional() @IsString() @MaxLength(60) categoryName?: string;
  @IsInt() @Min(0) price: number;
  @IsOptional() @IsString() @MaxLength(12) unit?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) @MaxLength(20, { each: true }) tags?: string[];
  @IsOptional() @IsString() @MaxLength(80) duration?: string;
  @IsIn(['concise', 'professional', 'friendly']) tone: string;
}
