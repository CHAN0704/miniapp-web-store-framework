import { IsOptional, ArrayMaxSize, IsArray, IsString, MaxLength, MinLength } from 'class-validator';

export class SubmitReportDto {
  @IsString() @MinLength(10) @MaxLength(6000)
  requirements: string;

  @IsArray() @ArrayMaxSize(7) @IsString({ each: true }) @MaxLength(40, { each: true })
  attachmentIds: string[] = [];

  @IsOptional() @IsArray() @ArrayMaxSize(7) @IsString({ each: true }) @MaxLength(40, { each: true })
  slideImageIds?: string[];

}

export class CreateReportDto extends SubmitReportDto {
  @IsString() @MaxLength(80)
  serviceId: string;
}
