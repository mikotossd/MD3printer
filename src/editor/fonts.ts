export interface FontOption {
  family: string;
  label: string;
  sample: string;
  stack: string;
}

export const FONT_OPTIONS: readonly FontOption[] = [
  {
    family: 'Noto Sans SC',
    label: '思源黑体',
    sample: '黑体 Sans',
    stack: '"Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif',
  },
  {
    family: 'Roboto Flex',
    label: 'Roboto Flex',
    sample: 'Modern UI',
    stack: '"Roboto Flex", "Noto Sans SC", "Microsoft YaHei", sans-serif',
  },
  {
    family: 'PingFang SC',
    label: '系统无衬线',
    sample: '清晰易读',
    stack: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Noto Sans SC", system-ui, sans-serif',
  },
  {
    family: 'Microsoft YaHei',
    label: '微软雅黑',
    sample: '日常正文',
    stack: '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif',
  },
  {
    family: 'Noto Serif SC',
    label: '思源宋体',
    sample: '宋体衬线',
    stack: '"Noto Serif SC", "Songti SC", "SimSun", Georgia, serif',
  },
  {
    family: 'Georgia',
    label: 'Georgia 衬线',
    sample: 'Editorial',
    stack: 'Georgia, "Noto Serif SC", "Times New Roman", serif',
  },
  {
    family: 'JetBrains Mono',
    label: '等宽代码体',
    sample: 'Mono 123',
    stack: '"JetBrains Mono", "Cascadia Code", "SFMono-Regular", Consolas, "Noto Sans SC", monospace',
  },
  {
    family: 'YouYuan',
    label: '趣味圆体',
    sample: '圆滚滚 Aa',
    stack: '"YouYuan", "Yuanti SC", "Hiragino Maru Gothic ProN", "Noto Sans SC", sans-serif',
  },
];

export const FONT_FAMILIES: readonly string[] = FONT_OPTIONS.map((item) => item.family);

export function resolveFontStack(family: string): string {
  const match = FONT_OPTIONS.find((item) => item.family === family);
  if (match) return match.stack;
  return `"${family}", "Noto Sans SC", "Microsoft YaHei", sans-serif`;
}
