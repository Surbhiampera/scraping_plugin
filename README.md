# React-Based Web Scraping Plugin Tool

This repository contains a full-stack starter for a modular, plugin-based scraping platform.

Stack:
- Frontend: React + Vite + TypeScript
- Backend: Node.js + Express + TypeScript
- Scraping: Playwright (headless), proxy & captcha hooks
- DB: MongoDB + Mongoose
- Uploads: Multer
- Docs parsing: pdf-parse, xlsx, docx
- Job Queue (optional): BullMQ + Redis
- Docker: docker-compose for dev

## Features Implemented (MVP)
- Modular scraper plugins with config + scraper file per website
- Auto-config generator for unknown domains (basic heuristics)
- API endpoints for jobs, configs, scraping, uploads, and data
- MongoDB models for websites, configs, data, jobs, logs
- Playwright-based scraper engine with login/pagination hooks
- Document parsing for PDF/DOCX/XLSX/CSV
- React dashboard: jobs list, new job, URL input, data viewer (table/json), template save
- Element selection preview via iframe + CSS selector picker (basic)

## Getting Started

Prerequisites:
- Node.js >= 18
- pnpm or npm
- MongoDB running locally or a connection string
- (Optional) Redis for BullMQ

### 1. Install dependencies
```
pnpm i
pnpm --filter backend i
pnpm --filter frontend i
```
Or using npm:
```
npm install --workspaces
```

### 2. Environment variables
Create `backend/.env`:
```
PORT=4000
MONGODB_URI=mongodb://localhost:27017/scraping_plugin
JWT_SECRET=devsecret
PLAYWRIGHT_HEADLESS=true
PROXY_URL=
REDIS_URL=redis://localhost:6379
UPLOAD_DIR=./uploads
```

### 3. Run development
```
pnpm dev
```
This runs the backend at http://localhost:4000 and the frontend at http://localhost:5173.

### 4. Seed Example Plugin
A sample plugin for `example.com` is included. You can create more plugins under `backend/src/plugins/<domain>/`.

## Project Structure
```
./
  backend/
    src/
      api/
      core/
      models/
      plugins/
      utils/
    package.json
    tsconfig.json
  frontend/
    src/
      components/
      pages/
      lib/
    index.html
    package.json
    tsconfig.json
  docker-compose.yml
  README.md
```

## Security & Legal
- Respect robots.txt and site ToS.
- Use proxies and rate limits responsibly.
- Avoid scraping personal data; comply with privacy laws.

## Roadmap
- AI-based config generator
- Chrome extension for in-page selection
- Role-based access control
- Advanced CAPTCHA solving integration
```
# scraping_plugin
