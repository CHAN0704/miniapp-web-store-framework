import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';

export class ReportUpstreamSlotDto {
  @IsBoolean() enabled: boolean;
  @IsString() @MaxLength(300) baseUrl: string;
  @IsOptional() @IsString() @MaxLength(500) apiKey?: string;
  @IsString() @MaxLength(100) model: string;
  @IsString() @MaxLength(100) imageModel: string;
  @IsInt() @Min(30) @Max(300) timeoutSeconds: number;
}
export class ReportUpstreamsDto {
  @IsBoolean() autoFailover: boolean;
  @IsInt() @Min(15) @Max(180) failoverAfterSeconds: number;
  @ValidateNested() @Type(() => ReportUpstreamSlotDto) primary: ReportUpstreamSlotDto;
  @ValidateNested() @Type(() => ReportUpstreamSlotDto) backup: ReportUpstreamSlotDto;
}
export class ReportUpstreamTestDto {
  @IsIn(['primary', 'backup']) slot: 'primary' | 'backup';
  @ValidateNested() @Type(() => ReportUpstreamSlotDto) settings: ReportUpstreamSlotDto;
}
