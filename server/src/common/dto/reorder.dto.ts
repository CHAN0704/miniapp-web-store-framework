import { ArrayMaxSize, ArrayUnique, IsArray, IsString, MaxLength } from 'class-validator';

export class ReorderDto {
  @IsArray()
  @ArrayMaxSize(5000)
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  ids: string[];

  @IsString()
  @MaxLength(100)
  revision: string;
}
