import { Router, type NextFunction, type Request, type Response } from "express";
import type { Settings } from "../config.js";
import type { InMemoryRepo } from "../repositories/memory.js";

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

export function createPublicRouter(repo: InMemoryRepo, settings?: Settings): Router {
  const router = Router();

  router.get(
    "/api/v1/public-showcase",
    asyncHandler(async (_req, res) => {
      const requests = await repo.listRequests({ statuses: ["published"], limit: 20 });
      const dealsRaw = Array.from(repo.deals.values()).slice(0, 6);
      const deals = await Promise.all(
        dealsRaw.map(async (d) => ({
          ...d,
          messages: await repo.listDealMessages(d.id),
        })),
      );
      res.json({
        requests,
        deals,
        support: {
          telegram_handle: settings?.supportTelegramHandle || "M1ZERExTG",
          telegram_url: settings?.supportTelegramUrl || "https://t.me/M1ZERExTG",
          email: settings?.supportEmail || "jobfinderofficialbot@gmail.com",
        },
      });
    }),
  );

  const renderLanding = asyncHandler(async (req: Request, res: Response) => {
    const lang = String(req.query.lang || "ru").toLowerCase();
    const uz = lang.startsWith("uz");
    const orders = await repo.listRequests({ statuses: ["published"], limit: 6 });
    const cats = await repo.listCategories();
    const catMap = new Map(cats.map((c) => [c.id, uz ? c.name_uz : c.name_ru]));

    const title = uz
      ? "JobFinder — Ish top. Karyerangni boshla."
      : "JobFinder — Найди работу. Начни карьеру.";
    const headline = uz
      ? "Ish top. Karyerangni boshla."
      : "Найди работу. Начни карьеру.";
    const desc = uz
      ? "Telegramdagi kichik buyurtmalar va kelishuvlar birjasi — moderatsiya va takliflar tekshiruvi bilan."
      : "Биржа небольших заказов и сделок в Telegram с модерацией и проверкой предложений.";
    const betaNote = uz
      ? "Hozir — 18+ uchun yopiq beta. Oʻsmirlar uchun imkoniyatlar tayyor boʻlishiga qarab bosqichma-bosqich yoqiladi."
      : "Сейчас — закрытая бета для 18+. Подростковые функции включаются по ступеням, по мере готовности.";
    const bannerSrc = `/app/brand/banner-wide-${uz ? "uz" : "ru"}.static.svg`;

    const orderCards = orders
      .map((r) => {
        const cat = escapeHtml(catMap.get(r.category_id) || r.category_id);
        const budget = `${Number(r.budget_amount_minor || 0).toLocaleString("ru-RU").replace(/\s/g, "\u00A0")}\u00A0${escapeHtml(r.currency || "UZS")}`;
        return `<a class="order-card" href="/r/${escapeHtml(r.id)}">
          <div class="kicker"><span>${cat}</span><span>·</span><span>~${Number(r.estimated_hours || 2)} ${uz ? "soat" : "ч"}</span></div>
          <div class="card-top"><h3>${escapeHtml(r.title)}</h3><span class="budget">${budget}</span></div>
          <p class="desc">${escapeHtml(r.description.slice(0, 140))}</p>
          <div class="foot"><span>${Number(r.responses_count || 0)}/${Number(r.max_responses || 10)} ${uz ? "taklif" : "откл."}</span><span class="cta-link">${uz ? "Batafsil →" : "Подробнее →"}</span></div>
        </a>`;
      })
      .join("");

    const tgSup = escapeHtml(settings?.supportTelegramUrl || "https://t.me/M1ZERExTG");
    const mailSup = escapeHtml(settings?.supportEmail || "jobfinderofficialbot@gmail.com");

    res.type("html").send(`<!doctype html>
<html lang="${uz ? "uz" : "ru"}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(desc)}">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(desc)}">
<meta property="og:image" content="${bannerSrc}">
<link rel="icon" type="image/svg+xml" href="/app/brand/logo-square.static.svg">
<link rel="stylesheet" href="/app/css/tokens.css">
<style>
  *,*::before,*::after{box-sizing:border-box}
  body{margin:0;background:var(--jf-bg-gradient);background-attachment:fixed;color:var(--jf-text);font:15px/1.5 var(--jf-font);-webkit-font-smoothing:antialiased}
  .wrap{max-width:1120px;margin:0 auto;padding:0 20px 64px}
  .topbar{display:flex;align-items:center;justify-content:space-between;gap:24px;padding:18px 0;border-bottom:1px solid var(--jf-glass-border)}
  .brand{display:flex;align-items:center;gap:10px;text-decoration:none;color:var(--jf-text);font-weight:800;font-size:19px;white-space:nowrap}
  .brand img{width:34px;height:34px;border-radius:10px;border:1px solid var(--jf-glass-border)}
  .brand .finder{color:var(--jf-cyan-400)}
  .nav{display:flex;align-items:center;gap:24px}
  .nav a{color:var(--jf-text-dim);text-decoration:none;font-size:14px;font-weight:600;white-space:nowrap}
  .nav a:hover{color:var(--jf-text)}
  @media(max-width:640px){.nav{display:none}}
  .top-actions{display:flex;align-items:center;gap:10px;flex-shrink:0}
  .btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 20px;border-radius:999px;background:var(--jf-accent);color:var(--jf-accent-ink);font-weight:700;font-size:14px;text-decoration:none;white-space:nowrap}
  .btn.alt{background:var(--jf-glass-bg);color:var(--jf-text);border:1px solid var(--jf-glass-border)}
  .hero{padding:36px 0 28px;display:grid;grid-template-columns:1.08fr 1fr;gap:28px;align-items:stretch}
  @media(max-width:860px){.hero{grid-template-columns:1fr}}
  .hero-copy{display:grid;gap:14px;align-content:center}
  .hero h1{margin:0;font-size:clamp(28px,4vw,44px);line-height:1.12;letter-spacing:-.025em;text-wrap:balance}
  .hero p{margin:0;color:var(--jf-text-dim);font-size:16px;line-height:1.55}
  .chips-line{font-size:13px;font-weight:700;color:var(--jf-cyan-300);display:flex;gap:8px;flex-wrap:wrap}
  .beta-note{padding:12px 14px;border-radius:14px;background:var(--jf-glass-bg);border:1px solid var(--jf-glass-border);font-size:13px;color:var(--jf-text-dim)}
  .hero-media{border-radius:20px;overflow:hidden;border:1px solid var(--jf-glass-border);background:#021A6E;aspect-ratio:16/9}
  .hero-media img{width:100%;height:100%;object-fit:cover;display:block}
  .sec-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin:24px 0 16px}
  .sec-head h2{margin:0;font-size:20px;letter-spacing:-.015em}
  .grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin-bottom:36px}
  @media(max-width:768px){.grid{grid-template-columns:1fr}}
  .order-card{display:flex;flex-direction:column;gap:10px;padding:18px;border-radius:20px;background:var(--jf-card-bg);border:1px solid var(--jf-glass-border);text-decoration:none;color:inherit;backdrop-filter:blur(14px)}
  .kicker{display:flex;gap:6px;font-size:12px;color:var(--jf-text-dim)}
  .card-top{display:flex;justify-content:space-between;gap:12px;align-items:flex-start}
  .card-top h3{margin:0;font-size:16px;font-weight:700;line-height:1.35}
  .budget{font-weight:800;font-size:15px;color:var(--jf-cyan-300);white-space:nowrap;font-variant-numeric:tabular-nums}
  .desc{margin:0;font-size:13px;color:var(--jf-text-dim);line-height:1.5}
  .foot{display:flex;justify-content:space-between;padding-top:10px;border-top:1px solid var(--jf-glass-border);font-size:12px;color:var(--jf-text-muted);margin-top:auto}
  .cta-link{color:var(--jf-accent);font-weight:700}
  .pillars{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
  @media(max-width:768px){.pillars{grid-template-columns:1fr}}
  .pillar{padding:18px;border-radius:20px;background:var(--jf-card-bg);border:1px solid var(--jf-glass-border)}
  .pillar h3{margin:0 0 6px;font-size:16px}
  .pillar p{margin:0;font-size:13px;color:var(--jf-text-dim)}
  footer{margin-top:42px;padding-top:20px;border-top:1px solid var(--jf-glass-border);display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;font-size:13px;color:var(--jf-text-dim)}
  footer a{color:var(--jf-cyan-300);text-decoration:none}
</style>
</head>
<body>
<div class="wrap">
  <header class="topbar">
    <a class="brand" href="/"><img src="/app/brand/logo-square.static.svg" alt="JobFinder"><span>Job<span class="finder">Finder</span></span></a>
    <nav class="nav">
      <a href="#orders">${uz ? "Buyurtmalar" : "Заказы"}</a>
      <a href="#safety">${uz ? "Qanday himoyalangan" : "Как это защищено"}</a>
      <a href="/admin/">${uz ? "Admin" : "Модерация"}</a>
    </nav>
    <div class="top-actions">
      <a class="btn alt" href="${uz ? "/landing?lang=ru" : "/landing?lang=uz"}">${uz ? "RU" : "UZ"}</a>
      <a class="btn" href="/app/">${uz ? "Ilovani ochish" : "Открыть Mini App"}</a>
    </div>
  </header>

  <section class="hero">
    <div class="hero-copy">
      <div class="chips-line">
        <span>${uz ? "Tez" : "Быстро"}</span><span>·</span>
        <span>${uz ? "Ishonchli" : "Надёжно"}</span><span>·</span>
        <span>${uz ? "Istiqbolli" : "Перспективно"}</span>
      </div>
      <h1>${escapeHtml(headline)}</h1>
      <p>${escapeHtml(desc)}</p>
      <div class="beta-note">${escapeHtml(betaNote)}</div>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <a class="btn" href="/app/">${uz ? "Buyurtmalarni koʻrish" : "Открыть заказы"}</a>
        <a class="btn alt" href="/app/#check">${uz ? "Taklifni tekshirish" : "Проверь предложение"}</a>
      </div>
    </div>
    <div class="hero-media">
      <img src="${bannerSrc}" alt="${escapeHtml(title)}">
    </div>
  </section>

  <section id="orders">
    <div class="sec-head">
      <h2>${uz ? "Ochiq buyurtmalar" : "Свежие заказы"}</h2>
      <a href="/app/" style="color:var(--jf-cyan-300);text-decoration:none;font-size:13px;font-weight:700">${uz ? "Barchasini ochish →" : "Все заказы в Mini App →"}</a>
    </div>
    <div class="grid">${orderCards}</div>
  </section>

  <section id="safety">
    <div class="sec-head"><h2>${uz ? "Qanday himoyalangan" : "Конкретные меры защиты"}</h2></div>
    <div class="pillars">
      <div class="pillar">
        <h3>${uz ? "Nashrdan oldin moderatsiya" : "Модерация до публикации"}</h3>
        <p>${uz ? "Har bir buyurtma nashrdan oldin moderatsiya va xavf tekshiruvidan oʻtadi." : "Каждый заказ проходит модерацию и автоматическую проверку на риски до публикации."}</p>
      </div>
      <div class="pillar">
        <h3>${uz ? "Muloqot faqat platformada" : "Общение внутри платформы"}</h3>
        <p>${uz ? "Oldindan toʻlov, AnyDesk/RDP va tashqi chatlarga olib chiqish belgilari bloklanadi." : "Попытки потребовать предоплату, запросить AnyDesk/RDP или увести переписку наружу отмечаются проверкой."}</p>
      </div>
      <div class="pillar">
        <h3>${uz ? "Qabul bosqichlari" : "Фиксация этапов"}</h3>
        <p>${uz ? "Har bir kelishuvda qabul chek-listi va muzlatish imkoniyati mavjud." : "Этапы приёмки фиксируются в сделке; при проблеме сделку можно заморозить для разбора."}</p>
      </div>
    </div>
  </section>

  <footer>
    <span>JobFinder · ${uz ? "Yopiq beta 18+" : "Закрытая бета 18+"}</span>
    <span><a href="${tgSup}" target="_blank" rel="noopener noreferrer">Telegram: @M1ZERExTG</a> · <a href="mailto:${mailSup}">${mailSup}</a></span>
  </footer>
</div>
</body></html>`);
  });

  router.get("/", renderLanding);
  router.get("/landing", renderLanding);

  router.get(
    "/r/:requestId",
    asyncHandler(async (req, res) => {
      const requestId = String(req.params.requestId);
      const item = await repo.getRequest(requestId);
      if (!item || !["published", "in_discussion"].includes(item.status)) {
        res.status(404).type("html").send("<h1>404 — Заказ закрыт или недоступен</h1>");
        return;
      }
      const noindex = item.minor_safe ? "" : '<meta name="robots" content="noindex,nofollow">';
      const title = escapeHtml(item.title);
      const desc = escapeHtml(item.description.slice(0, 500));
      const budget = `${Number(item.budget_amount_minor || 0).toLocaleString("ru-RU").replace(/\s/g, "\u00A0")}\u00A0${escapeHtml(item.currency || "UZS")}`;
      res.type("html").send(`<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${noindex}<title>${title} — JobFinder</title>
<link rel="stylesheet" href="/app/css/tokens.css">
<style>
  body{margin:0;background:var(--jf-bg-gradient);color:var(--jf-text);font:15px/1.55 var(--jf-font);padding:32px 16px}
  .card{max-width:680px;margin:0 auto;background:var(--jf-card-bg);border:1px solid var(--jf-glass-border);border-radius:20px;padding:24px;display:grid;gap:14px}
  .top{display:flex;justify-content:space-between;gap:16px;align-items:flex-start}
  h1{margin:0;font-size:20px;line-height:1.3}
  .budget{font-weight:800;font-size:17px;color:var(--jf-cyan-300);white-space:nowrap;font-variant-numeric:tabular-nums}
  .dim{color:var(--jf-text-dim);font-size:13px}
  .btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 20px;border-radius:999px;background:var(--jf-accent);color:var(--jf-accent-ink);font-weight:700;text-decoration:none}
</style>
</head><body><div class="card">
  <div class="dim">JobFinder · Заказ на бирже · ~${Number(item.estimated_hours || 2)} ч</div>
  <div class="top"><h1>${title}</h1><span class="budget">${budget}</span></div>
  <p style="margin:0;color:var(--jf-text-dim)">${desc}</p>
  <div><a class="btn" href="/app/?startapp=req_${escapeHtml(requestId)}">Откликнуться в JobFinder</a></div>
</div></body></html>`);
    }),
  );

  return router;
}
