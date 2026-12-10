# Open Questions for Owner & Legal Counsel

1. **Bot Username & Domain**: Confirm final `@bot_username` and custom domain (if not using `*.up.railway.app`).
2. **Uzbekistan Legal Review (`UZ`)**: Confirm `min_age_work`, `age_bands`, and guardian verification method with local counsel before turning on `teen_mode_learning` or `guardian_panel`.
3. **Guardian Identity Verification**: Select compliant verification provider (e.g., MyID / OneID / SMS OTP + legal basis) before enabling L2.
4. **S3 File Storage**: Provision Cloudflare R2 / AWS S3 bucket before enabling direct binary file uploads in production (Railway filesystem is ephemeral).
5. **Payment Provider**: Select licensed Uzbekistan payment provider (Click / Payme / Uzum) and complete `docs/PAYMENTS_GO_LIVE.md` before enabling `payments_enabled`.
6. **Uzbek Localization Review**: Have a native Uzbek speaker review keys marked `needs_review: true` in `miniapp/locales/uz.json` and `app/locales/uz.json`.
7. **Redis Add-on**: When scaling Railway API beyond 1 replica or running a dedicated Worker service, attach Railway Redis and set `REDIS_URL`.
