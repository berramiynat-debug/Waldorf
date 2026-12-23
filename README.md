# WALDORF

A digital textile house for the SE 3355 final project. Users design fabrics, compare them with archived garments, compose fragrances, inspect fabric photos for defects, plan clothing for the weather and keep the results in a private, versioned wardrobe.

- **Client:** React, Tailwind CSS and Vite (`client`)
- **API:** Node.js, Express and Mongoose (`server`), under `/api/v1`
- **Shared validation:** Zod contracts used by both sides (`packages/contracts`)
- **Database:** MongoDB replica set (Atlas in production)

## Rooms

| Room | What it does |
| --- | --- |
| Fabric Studio | Blend fibers to 100%, draw patterns and weaves, read property evidence, preview the cloth on a garment |
| Textile Library and Fashion Archives | Sourced fiber and garment records, Material DNA matching, Reverse Alchemy, palette and care-label reading |
| Fragrance Laboratory | Note pyramid, similar perfumes, note graph, Signature DNA |
| DOROTA | Assistant that answers from catalogue data. Changes to user data need the user's approval |
| Forensics | Loomtrace defect candidates with operator review, four-point score, Ghost Cut layout, PDF report |
| Climate Couture | Forecast, fabric comparison and Travel Capsule plans |
| Wardrobe and Runway | Saved designs, revisions, looks, collections, lookbook and Digital Passport PDF |

## Run locally

1. Use the Node version in `.nvmrc` and run `npm ci`.
2. Start MongoDB with `docker compose up -d --wait`. The health check initializes a local replica set.
3. Copy `client/.env.example` and `server/.env.example` to `.env` files next to them if you need other settings. Never commit an `.env` file.
4. Run `npm run dev` and open http://127.0.0.1:5173. The API listens on port 3000; check `/api/v1/health`.
5. `npm run seed:dev` loads the textile library into the local database.

Weather, travel plan storage and AI are off by default. The variables that enable them are described in [server/.env.example](server/.env.example).

## Test

```text
npm run check              lint, unit and API tests, production build, contract tests
npm run test:e2e           browser flows across rooms
npm run test:e2e:modules   browser suites of Fabric Studio, Fragrance Laboratory and Climate Couture
```

API tests start their own temporary MongoDB replica set and never use the configured database. Install Chromium with `npx playwright install chromium`, or set `PLAYWRIGHT_CHANNEL=msedge` to use an installed Edge. Run one browser suite at a time because they share ports 3000 and 5173.

## Deploy

The API runs on Render from [render.yaml](render.yaml) and the client on Vercel from [vercel.json](vercel.json), both on free plans. Set `CLIENT_ORIGIN` on Render to the exact Vercel address without a trailing slash, and `VITE_API_BASE_URL` on Vercel to the Render address ending in `/api/v1`. Details are in the [platform document](docs/api/platform.md).

## Documentation

- [Final acceptance record](docs/evidence/final-acceptance.md): what was tested, with results and open items
- [UI refresh](docs/evidence/ui-refresh.md): checks after the interface was renewed
- API: [route index](docs/api/openapi.yaml), [shared contracts](docs/api/contracts.md), [platform](docs/api/platform.md), [discovery](docs/api/discovery.md), [material](docs/api/material-ui.md), [forensics](docs/api/forensics.md), [vision](docs/api/vision.md), [scent and DOROTA](docs/api/scent-ai.md), [climate](docs/api/climate.md), [data gateway](docs/api/data-gateway.md)
- Data: [database architecture](docs/database/DATABASE_ARCHITECTURE.md), [collection schemas](docs/database/COLLECTION_SCHEMAS.md), [licenses and attribution](docs/database/LICENSE_AND_ATTRIBUTION.md), [catalogue counts](docs/evidence/catalogue-release.md)
- Course topics: [docs/course](docs/course)
- Team: [AGENTS.md](AGENTS.md) lists owners and working documents

Loomtrace marks candidates, not verdicts. On real photographs its precision was 6.33% and recall 11.35%, so an operator must review every candidate before scoring.
