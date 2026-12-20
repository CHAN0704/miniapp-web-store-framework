export type BlockType = 'search' | 'categories' | 'products' | 'banner' | 'promo';
export interface HomeBlock {
  id: string;
  type: BlockType;
  title: string;
  subtitle?: string;
  image?: string;
  enabled: boolean;
  showTitle?: boolean;
  buttonText?: string;
  targetType?: 'none' | 'service' | 'category' | 'contact' | 'search';
  targetId?: string;
  products?: { id: string; enabled: boolean }[];
}
export interface HomeLayout { revision: string; blocks: HomeBlock[] }
