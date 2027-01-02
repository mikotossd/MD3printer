import { MaterialShapes } from 'material-shapes-ts';

const BASIC_SHAPE_LABELS: Record<string, string> = {
  'basic-rect': '矩形',
  'basic-roundrect': '圆角矩形',
  'basic-ellipse': '圆形 / 椭圆',
  'basic-diamond': '菱形',
  'basic-triangle': '三角形',
  'basic-pentagon': '五边形',
  'basic-hexagon': '六边形',
  'basic-star': '五角星',
  'basic-line': '直线',
  'basic-arrow': '箭头',
  'basic-curve': '曲线',
};

const MATERIAL_SHAPE_LABELS: Record<string, string> = {
  Circle: '正圆',
  Square: '圆角方',
  Slanted: '斜切块',
  Arch: '拱形',
  Fan: '扇形',
  Arrow: '粗箭头',
  SemiCircle: '半圆',
  Oval: '鹅蛋圆',
  Pill: '胶囊',
  Triangle: '柔角三角',
  Diamond: '柔角菱形',
  ClamShell: '贝壳',
  Pentagon: '柔角五边形',
  Gem: '宝石',
  Sunny: '小太阳',
  VerySunny: '太阳花',
  Cookie4Sided: '四瓣饼干',
  Cookie6Sided: '六瓣饼干',
  Cookie7Sided: '七瓣饼干',
  Cookie9Sided: '九瓣饼干',
  Cookie12Sided: '十二瓣饼干',
  Ghostish: '小幽灵',
  Clover4Leaf: '四叶草',
  Clover8Leaf: '八叶草',
  Burst: '爆炸贴',
  SoftBurst: '柔角爆炸贴',
  Boom: '漫画爆点',
  SoftBoom: '柔角爆点',
  Flower: '小花朵',
  Puffy: '云朵',
  PuffyDiamond: '云朵菱形',
  PixelCircle: '像素圆',
  PixelTriangle: '像素三角',
  Bun: '面包卷',
  Heart: '爱心',
};

export function shapeDisplayName(name: string | undefined): string {
  if (!name) return '形状';
  return BASIC_SHAPE_LABELS[name] ?? MATERIAL_SHAPE_LABELS[name] ?? name;
}

export interface MaskShapeOption {
  value: string;
  label: string;
  group: 'basic' | 'material';
}

const FEATURED_BASIC_MASKS: MaskShapeOption[] = [
  { value: 'basic-ellipse', label: '圆形', group: 'basic' },
  { value: 'basic-roundrect', label: '圆角矩形', group: 'basic' },
  { value: 'basic-diamond', label: '菱形', group: 'basic' },
  { value: 'basic-triangle', label: '三角形', group: 'basic' },
  { value: 'basic-pentagon', label: '五边形', group: 'basic' },
  { value: 'basic-hexagon', label: '六边形', group: 'basic' },
  { value: 'basic-star', label: '五角星', group: 'basic' },
];

export const MASK_SHAPE_OPTIONS: readonly MaskShapeOption[] = [
  ...FEATURED_BASIC_MASKS,
  ...MaterialShapes.names
    .filter((name) => name !== 'Circle')
    .map((name) => ({
      value: name,
      label: shapeDisplayName(name),
      group: 'material' as const,
    })),
];
