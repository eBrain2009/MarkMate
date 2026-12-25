# MarkMate — Cloudflare Migration Guide (Everything Except Auth)

MarkMate now supports running **100% of its hosting, API, database, file storage, payments, and AI marking routes on Cloudflare** while keeping **Firebase Auth** solely for Google Sign-In and email verification.

When Cloudflare D1 + R2 bindings (`DB` and `PAPERS_BUCKET`) are present on deployment, the app automatically switches all data calls off Firestore onto Cloudflare (`/api/data/*` and `/api/storage/*`). No Firestore reads, writes, or startup pings run on Cloudflare.

## What Runs Where

| Layer | Provider |
| --- | --- |
| Sign-In & Identity | **Firebase Auth** (Google Sign-In + ID token verification) |
| Frontend Hosting & Edge API | **Cloudflare Workers + Static Assets** (`worker/index.ts`) |
| Database (papers, pages, profiles, subscriptions, ledger, likes, comments, folders, bookmarks, compliance reports) | **Cloudflare D1 (SQLite)** (`migrations/0001_cloudflare_d1.sql`) |
| Page Images (original & red-ink annotated) | **Cloudflare R2** (`PAPERS_BUCKET`) |
| AI Examiner & Mark Scheme Search | **Cloudflare Worker → OpenRouter / DeepSeek** |
| Billing & Webhooks | **Cloudflare Worker → Dodo Payments** (persisted directly into D1) |

## One-Time Cloudflare Setup

1. Create the D1 database and R2 bucket:
   ```bash
   npx wrangler d1 create markmate-db
   npx wrangler r2 bucket create markmate-papers
   ```
2. Copy the printed `database_id` into `wrangler.toml` and uncomment both `[[d1_databases]]` and `[[r2_buckets]]`.
3. Apply the full schema migration:
   ```bash
   npm run cf:migrate
   ```
4. Upload your encrypted secrets to Cloudflare:
   ```bash
   npx wrangler secret put OPENROUTER_API_KEY
   npx wrangler secret put DEEPSEEK_API_KEY
   npx wrangler secret put DODO_PAYMENTS_API_KEY
   npx wrangler secret put DODO_PAYMENTS_WEBHOOK_KEY
   npx wrangler secret put FIREBASE_WEB_API_KEY
   ```
5. Build and deploy:
   ```bash
   npm run cf:deploy
   ```

## Optional Build Flag

To guarantee the frontend never falls back to Firestore even during initial startup probing, set:
```env
VITE_BACKEND_MODE=cloudflare
```
in your Cloudflare build environment before running `npm run build`.
