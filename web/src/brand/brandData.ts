export interface BrandQuote {
  id: number;
  text: string;
  source: string;
}

export const BRAND_NAME = 'Parallax';
export const BRAND_CN = '视差';
export const BRAND_MOTTO = '深度不存在于任何一副单独的图景——它存在于二者无法重合的间隙之中。';

export const BRAND_QUOTES: BrandQuote[] = [
  { id: 1, text: '画固然在我眼里，可我也在画里。', source: '拉康《精神分析的四个基本概念》' },
  { id: 2, text: '熟悉的东西，恰恰因为熟悉，反而未被认识。', source: '黑格尔《精神现象学》序言' },
  { id: 3, text: '错的不只有答案。问题也会错。', source: '齐泽克 · Big Think 访谈' },
  { id: 4, text: '一步实际运动比一打纲领更重要。', source: '马克思《致威廉·白拉克》1875 年 5 月 5 日' },
  { id: 5, text: '我的语言的界限，意味着我的世界的界限。', source: '维特根斯坦《逻辑哲学论》5.6' },
  { id: 6, text: '要有勇气运用你自己的理智！', source: '康德《答复这个问题：什么是启蒙？》' },
  { id: 7, text: '我不知道的，我也不以为自己知道。', source: '柏拉图《申辩篇》21d · 苏格拉底' },
  { id: 8, text: '密涅瓦的猫头鹰，要到暮色降临时才起飞。', source: '黑格尔《法哲学原理》序言' },
  { id: 9, text: '追问是思的虔诚。', source: '海德格尔《技术的追问》' },
  { id: 10, text: '我自己也包含在我所构成的图景之中。', source: '齐泽克《视差之见》' },
  { id: 11, text: '我总是说出真相，却不是全部。', source: '拉康《电视》开篇' },
  { id: 12, text: '别想，去看！', source: '维特根斯坦《哲学研究》§66' },
  { id: 13, text: '具体之所以具体，是因为它是许多规定的集中，因而是多样性的统一。', source: '马克思《〈政治经济学批判〉导言》第三节' },
  { id: 14, text: '真理是全体。', source: '黑格尔《精神现象学》序言' },
  { id: 15, text: '未经省察的人生不值得过。', source: '柏拉图《申辩篇》38a · 苏格拉底' },
  { id: 16, text: '没有内容的思想是空的，没有概念的直观是盲的。', source: '康德《纯粹理性批判》A51/B75' },
  { id: 17, text: '哲学家们只是用不同的方式解释世界，问题在于改变世界。', source: '马克思《关于费尔巴哈的提纲》第十一条' },
  { id: 18, text: '现在，是重新解释、开始思考的时候了。', source: '齐泽克《行动之前，先思考》访谈' },
  { id: 19, text: '我在我不在之处思，故我在我不思之处。', source: '拉康《无意识中文字的作用，或自弗洛伊德以来的理性》' },
  { id: 20, text: '生活问题的解决，见于这个问题的消失。', source: '维特根斯坦《逻辑哲学论》6.521' },
  { id: 21, text: '语言是存在之家。', source: '海德格尔《关于人道主义的书信》' },
];

export function pickStaticQuote(seed?: number): BrandQuote {
  const index =
    typeof seed === 'number' && Number.isFinite(seed)
      ? Math.abs(Math.floor(seed)) % BRAND_QUOTES.length
      : Math.floor(Math.random() * BRAND_QUOTES.length);
  return BRAND_QUOTES[index];
}
