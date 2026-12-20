import {
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsNotEmpty,
  Matches,
  ArrayMaxSize,
  MaxLength,
  Min,
  ValidateBy,
  ValidationOptions,
} from 'class-validator';

/** Gallery items: legacy string URL or {url,...}. Only site-relative paths or http(s) URLs; rejects javascript:/data: etc. */
const SAFE_IMAGE_URL = /^(?:https?:\/\/[^\s"'<>]+|\/(?!\/)[^\s"'<>]*)$/i;
export function isSafeGalleryItem(item: unknown): boolean {
  const url = typeof item === 'string' ? item : item && typeof item === 'object' ? (item as any).url : null;
  return typeof url === 'string' && url.length <= 1000 && SAFE_IMAGE_URL.test(url.trim());
}
function IsSafeGallery(options?: ValidationOptions) {
  return ValidateBy({ name: 'isSafeGallery', validator: {
    validate: (v: unknown) => !Array.isArray(v) || v.every(isSafeGalleryItem),
    defaultMessage: () => '图片地址无效',
  } }, options);
}

export class QueryServiceDto {
  @IsOptional()
  @IsString()
  categoryId?: string;

  @IsOptional()
  @IsString()
  keyword?: string;

  @IsOptional()
  @IsIn(['hot', 'new', 'price_asc', 'price_desc'])
  sort?: 'hot' | 'new' | 'price_asc' | 'price_desc';

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  page?: string;

  @IsOptional()
  pageSize?: string;
}

export class CreateServiceDto {
  @IsString({ message: '请选择分类' })
  categoryId: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  title: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  subtitle?: string;

  @IsOptional()
  @IsString()
  cover?: string;

  @IsOptional()
  @IsString()
  banner?: string;

  /** 单位：分 */
  @IsInt({ message: '价格必须是整数（分）' })
  @Min(0)
  price: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  originalPrice?: number;

  @IsOptional()
  @IsString()
  unit?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(20, { each: true })
  tags?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  summary?: string;

  @IsOptional()
  @IsArray()
  features?: { icon: string; title: string; desc: string; image?: string }[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  caseStudies?: { title: string; desc: string; image: string }[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  faqs?: { q: string; a: string }[];

  /** string URL (legacy) or {url, displayMode, focalX, focalY, zoom}. Validated in services.service. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsSafeGallery()
  gallery?: Array<string | {
    url: string;
    displayMode?: 'cover' | 'contain';
    focalX?: number;
    focalY?: number;
    zoom?: number;
  }>;

  @IsOptional()
  @IsIn(['AUTO', 'MANUAL', 'AI_REPORT'])
  deliveryType?: 'AUTO' | 'MANUAL' | 'AI_REPORT';

  @IsOptional()
  @IsInt()
  @Min(1)
  revisionPrice?: number;

  @IsOptional()
  @IsArray()
  deliveryTemplate?: { title: string; items: { label: string; value: string }[] }[];

  @IsOptional()
  @IsString()
  deliveryNote?: string;

  @IsOptional()
  @IsString()
  duration?: string;

  @IsOptional()
  @IsInt()
  @Min(-1)
  stock?: number;

  @IsOptional()
  @IsInt()
  sort?: number;

  /** 前台显示销量偏移。真实销量 sales 仍只随订单增加，不受此字段覆盖。 */
  @IsOptional()
  @IsInt()
  @Min(0)
  salesOffset?: number;

  /** Desired displayed total; real sales stay unchanged. */
  @IsOptional()
  @IsInt()
  @Min(0)
  displaySales?: number;

  @IsOptional()
  @IsIn(['ON_SALE', 'OFF_SHELF'])
  status?: 'ON_SALE' | 'OFF_SHELF';

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  deliveryItems?: any[];
}

export class UpdateServiceDto extends CreateServiceDto {
  @IsOptional() @Matches(/^[A-Za-z0-9_-]{1,20}$/)
  pptProductId?: string;
  @IsOptional() @Matches(/^[A-Za-z0-9_-]{1,20}$/)
  pptRevisionId?: string;
}

export class SetStatusDto {
  @IsIn(['ON_SALE', 'OFF_SHELF'])
  status: 'ON_SALE' | 'OFF_SHELF';
}
