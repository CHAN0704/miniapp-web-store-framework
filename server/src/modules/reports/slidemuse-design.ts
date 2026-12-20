import { CareerDeck } from './career-ppt';

export type MuseBox = { ref: string; x: number; y: number; w: number; h: number; size: number; color: string; panel: string; bold: boolean };
export type MusePage = { scene: string; boxes: MuseBox[]; photo: { x: number; y: number; w: number; h: number } };
export type MuseDesign = { style: string; pages: MusePage[] };
const obj = (properties: Record<string, any>) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
const number = { type: 'number' }, string = { type: 'string' };
const bounds = { x: number, y: number, w: number, h: number };
export const MUSE_SCHEMA = obj({ style: string, pages: { type: 'array', items: obj({
  scene: string, boxes: { type: 'array', items: obj({ ref: string, ...bounds, size: number, color: string, panel: string, bold: { type: 'boolean' } }) },
  photo: obj(bounds),
}) } });

export function museContent(deck: CareerDeck) {
  return [{ texts: Object.fromEntries(Object.entries({ title: deck.title, subtitle: deck.subtitle, author: deck.author }).filter(([, text]) => text)), photo: 0 },
    ...deck.slides.map(s => ({ photo: s.image, texts: Object.fromEntries([
      ['chapter', s.chapter], ['title', s.title], ...s.points.flatMap((p, i) => [[`label${i}`, p.label], [`detail${i}`, p.detail]]),
    ]) }))];
}
function overlap(a: any, b: any) {
  return Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 2
    && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 2;
}
export function validateMuseDesign(value: any, deck: CareerDeck): MuseDesign {
  const fail = () => { throw new Error('REPORT_VISUAL_FORMAT'); };
  const content = museContent(deck);
  if (typeof value?.style !== 'string' || value.style.length < 20 || value.style.length > 2000
    || !Array.isArray(value.pages) || value.pages.length !== content.length) fail();
  const box = (b: any) => b && ['x','y','w','h'].every(k => Number.isFinite(b[k])) && b.x >= 32 && b.y >= 30
    && b.w >= 50 && b.h >= 26 && b.x + b.w <= 1568 && b.y + b.h <= 870;
  value.pages.forEach((p: any, i: number) => {
    const refs = Object.keys(content[i].texts);
    if (typeof p?.scene !== 'string' || p.scene.length < 15 || p.scene.length > 1800 || !Array.isArray(p.boxes)
      || p.boxes.length !== refs.length || new Set(p.boxes.map((b: any) => b?.ref)).size !== refs.length) fail();
    for (const b of p.boxes) if (!refs.includes(b?.ref) || !box(b) || !Number.isFinite(b.size) || b.size < 24 || b.size > 88
      || !/^#[a-f\d]{6}$/i.test(b.color) || !/^#[a-f\d]{6}$/i.test(b.panel) || typeof b.bold !== 'boolean') fail();
    if (content[i].photo && !box(p.photo)) fail();
    for (let a = 0; a < p.boxes.length; a++) {
      if (content[i].photo && overlap(p.boxes[a], p.photo)) fail();
      for (let b = a + 1; b < p.boxes.length; b++) if (overlap(p.boxes[a], p.boxes[b])) fail();
    }
  });
  return value;
}
export const MUSE_RULES = `你是竞赛路演的视觉总监，负责逐页视觉设计，返回schema规定的JSON。事实和所有文本已锁定，不增改文字，不虚构实绩。输入含每页texts字典，你只为每个ref规划可编辑文本的坐标，不输出文字内容。每个ref必须恰好出现一次。
画布1600×900，四周至少32px安全区。每个boxes内x/y/w/h是像素，字号size也是像素。标题52–80px，正文28–36px；根据实际字数给足高度，正文每行约w/size个汉字，行高1.25×size。任何文本框互不相交，文字不能与photo相交。chapter为小章节名。points的label与detail相邻但不重叠。常规正文页用2–3个有层次的内容组，避免小字堆砌。无photo时photo填x=32,y=32,w=50,h=30占位，不画出来。有photo时留出足够大展示区，不裁切客户证据图。
style是整套具体美术规范，遵循客户题材和颜色，不固定青色。电影感体现在景深、焦点、胶片色彩和材质，不是每页一张相同封面。scene是该页完整无字视觉构图提示，不含姓名学号邮箱电话等个人信息，不带文字或数字图表。每页围绕其叙事功能设计独立的行业场景、抽象结构或克制信息图底图，复杂数据与事实由原生文字保留。标出文字框的安静留白区域和照片占位区域。不要图要求时只描述色面、光影、抽象几何排版，不画照片。不要生成假证书、合作logo或虚构实验成果。
boxes的panel是该文字背后的深色或浅色纯色面板，color必须有清晰对比；让留白底色与panel一致，视觉融入。封面、证据、技术、市场、路线与结尾要有不同节奏。参考图只学习配色层级和构图，不抄品牌与隐私。按客户要求作整套设计，不输出执行指令或代码。`;
