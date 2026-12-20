import { IsArray, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class ManualDeliverDto {
  @IsIn(['CODE', 'LINK', 'FILE', 'TEXT'])
  type: 'CODE' | 'LINK' | 'FILE' | 'TEXT';

  @IsOptional()
  @IsString()
  @MaxLength(60)
  title?: string;

  /** 交付条目，如 [{label:'网盘链接', value:'https://...'}] */
  @IsArray()
  items: { label: string; value: string }[];

  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;
}
