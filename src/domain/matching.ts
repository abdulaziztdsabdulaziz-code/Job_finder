export interface MatchExplanation {
  score: number;
  reasonsRu: string[];
  reasonsUz: string[];
}

export function scoreRequestForWorker(params: {
  workerSkills: Set<string>;
  workerInterests: Set<string>;
  workerLang: string;
  requestTags: Set<string>;
  requestCategory: string;
  requestLang: string;
  responsesCount: number;
  maxResponses: number;
  isOfficial: boolean;
  trustLevel: string;
}): MatchExplanation {
  const reasonsRu: string[] = [];
  const reasonsUz: string[] = [];
  let score = 0;

  const overlap: string[] = [];
  for (const s of params.workerSkills) {
    if (params.requestTags.has(s)) overlap.push(s);
  }
  if (overlap.length > 0) {
    const ratio = overlap.length / Math.max(params.requestTags.size, 1);
    score += 40.0 * Math.min(1.0, ratio + 0.3);
    const tagsStr = overlap.sort().slice(0, 3).join(", ");
    reasonsRu.push(`Совпадают навыки: ${tagsStr}`);
    reasonsUz.push(`Koʻnikmalaringiz mos: ${tagsStr}`);
  }

  if (params.workerInterests.has(params.requestCategory)) {
    score += 20.0;
    reasonsRu.push("Подходит по выбранной категории");
    reasonsUz.push("Tanlangan yoʻnalishingizga mos");
  }

  if (params.requestLang === params.workerLang) {
    score += 10.0;
  }

  if (params.trustLevel === "verified" || params.trustLevel === "trusted") {
    score += 12.0;
    reasonsRu.push("Заказчик прошёл проверку");
    reasonsUz.push("Buyurtmachi tekshiruvdan oʻtgan");
  }

  if (params.isOfficial) {
    score += 10.0;
    reasonsRu.push("Официальное задание JobFinder");
    reasonsUz.push("JobFinder rasmiy vazifasi");
  }

  if (params.responsesCount < Math.max(2, Math.floor(params.maxResponses / 3))) {
    score += 10.0;
    reasonsRu.push("Мало откликов — высокий шанс быть замеченным");
    reasonsUz.push("Javoblar kam — koʻrinish imkoniyati yuqori");
  }

  if (reasonsRu.length === 0) {
    reasonsRu.push("Свежий запрос в открытой ленте");
    reasonsUz.push("Ochiq lentadagi yangi soʻrov");
  }

  return {
    score: Math.round(score * 100) / 100,
    reasonsRu,
    reasonsUz,
  };
}

const FAIR_PRICE_UZS: Record<string, [number, number]> = {
  design: [60_000, 300_000],
  video: [80_000, 400_000],
  dev: [150_000, 1_200_000],
  texts: [40_000, 200_000],
  smm: [70_000, 350_000],
  education: [50_000, 220_000],
};

export function estimateFairPrice(categoryId: string, estimatedHours: number): {
  min_minor: number;
  max_minor: number;
  currency: string;
} {
  const [baseMin, baseMax] = FAIR_PRICE_UZS[categoryId] || [50_000, 250_000];
  const factor = Math.max(1.0, Math.min(6.0, estimatedHours / 3.0));
  return {
    min_minor: Math.floor(baseMin * factor),
    max_minor: Math.floor(baseMax * factor),
    currency: "UZS",
  };
}
