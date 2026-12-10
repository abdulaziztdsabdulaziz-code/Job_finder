# ADR-0002: Zero-Build Mini App with Motion Kit v2

- **Context**: Target audience uses budget Android smartphones on mobile networks; Node/Vite build adds bundle weight and build complexity.
- **Decision**: Use modular ES modules + `tokens.css` + `animations.v2.css` + `motion.js` (~3 KB gzip), GPU-only `transform`/`opacity`, automatic `lite` mode, and `data-jf-critical` disabling motion on safety/report screens.
- **Consequences**: Total frontend JS/CSS stays well under the 200 KB gzip budget; works directly via FastAPI `StaticFiles` with strict CSP.
