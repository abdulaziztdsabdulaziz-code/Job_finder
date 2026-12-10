from __future__ import annotations

import html

from fastapi import APIRouter, Query, Request
from fastapi.responses import HTMLResponse

router = APIRouter()


@router.get("/landing", response_class=HTMLResponse)
@router.get("/", response_class=HTMLResponse)
async def public_landing(request: Request, lang: str = Query(default="ru")) -> HTMLResponse:
    uz = lang.lower().startswith("uz")
    title = "JobFinder — Ish top. Karyerangni boshla." if uz else "JobFinder — Найди работу. Начни карьеру."
    desc = (
        "Telegramdagi mikro-vazifalar va soʻrovlar taxtasi. Platforma ichida xavfsiz muloqot va portfolio."
        if uz
        else "Микрофриланс-биржа и Доска запросов в Telegram. Общение только внутри платформы и сбор портфолио."
    )
    banner = "/app/brand/banner-wide-uz.static.svg" if uz else "/app/brand/banner-wide-ru.static.svg"
    cta_app = "Mini App ni ochish" if uz else "Открыть Mini App"
    safety_hdr = "Platforma xavfsizligi" if uz else "Безопасность внутри платформы"
    safety_txt = (
        "Barcha soʻrovlar moderatsiyadan oʻtadi. Oldindan toʻlov, masofaviy kirish (AnyDesk/RDP) va boshqa messenjerga olib chiqish taqiqlanadi."
        if uz
        else "Все запросы проходят модерацию. Предоплата, удалённый доступ (AnyDesk/RDP) и уход в сторонние мессенджеры блокируются."
    )
    html_body = f"""<!doctype html>
<html lang="{'uz' if uz else 'ru'}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{html.escape(title)}</title>
<meta name="description" content="{html.escape(desc)}">
<meta property="og:title" content="{html.escape(title)}">
<meta property="og:description" content="{html.escape(desc)}">
<meta property="og:image" content="{banner}">
<link rel="stylesheet" href="/app/css/tokens.css">
<style>
  body{{margin:0;background:var(--jf-bg);color:var(--jf-text);font:16px/1.55 var(--jf-font);padding:24px 16px}}
  main{{max-width:920px;margin:0 auto;display:grid;gap:20px}}
  .hero{{border-radius:var(--jf-radius-lg);overflow:hidden;border:1px solid var(--jf-glass-border)}}
  .hero img{{width:100%;height:auto;display:block}}
  .card{{background:var(--jf-glass-bg);border:1px solid var(--jf-glass-border);border-radius:var(--jf-radius-lg);padding:20px}}
  .btn{{display:inline-flex;align-items:center;min-height:44px;padding:0 22px;border-radius:999px;background:var(--jf-cyan-400);color:#021A6E;font-weight:800;text-decoration:none}}
  .lang{{display:flex;gap:12px}}
  .lang a{{color:var(--jf-cyan-300);text-decoration:none;font-weight:700}}
</style>
</head>
<body>
<main>
  <div class="lang"><a href="/landing?lang=ru">RU</a><a href="/landing?lang=uz">UZ</a></div>
  <div class="hero"><img src="{banner}" alt="{html.escape(title)}"></div>
  <section class="card">
    <h1>{html.escape(title)}</h1>
    <p>{html.escape(desc)}</p>
    <a class="btn" href="/app/">{html.escape(cta_app)}</a>
  </section>
  <section class="card">
    <h2>{html.escape(safety_hdr)}</h2>
    <p>{html.escape(safety_txt)}</p>
  </section>
</main>
</body></html>"""
    return HTMLResponse(html_body)


@router.get("/r/{request_id}", response_class=HTMLResponse)
async def public_request_seo(request_id: str, request: Request) -> HTMLResponse:
    req = await request.app.state.repo.get_request(request_id)
    if not req or req["status"] not in {"published", "in_discussion"}:
        return HTMLResponse("<h1>404 — Запрос закрыт или недоступен</h1>", status_code=404)
    noindex = "" if req.get("minor_safe") else '<meta name="robots" content="noindex,nofollow">'
    title = html.escape(req["title"])
    desc = html.escape(req["description"][:400])
    return HTMLResponse(f"""<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
{noindex}<title>{title} — JobFinder</title>
<link rel="stylesheet" href="/app/css/tokens.css">
<style>body{{margin:0;background:var(--jf-bg);color:var(--jf-text);font:16px/1.5 var(--jf-font);padding:24px 16px}}
.card{{max-width:640px;margin:0 auto;background:var(--jf-glass-bg);border:1px solid var(--jf-glass-border);border-radius:24px;padding:24px}}
.btn{{display:inline-flex;align-items:center;min-height:44px;padding:0 20px;border-radius:999px;background:var(--jf-cyan-400);color:#021A6E;font-weight:800;text-decoration:none}}</style>
</head><body><div class="card"><h1>{title}</h1><p>{desc}</p>
<p><a class="btn" href="/app/?startapp=req_{html.escape(request_id)}">Откликнуться в JobFinder</a></p></div></body></html>""")
