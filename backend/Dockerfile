FROM mcr.microsoft.com/devcontainers/javascript-node:1-20-bullseye
WORKDIR /app
COPY package.json tsconfig.json ./
RUN npm install --production=false
COPY src ./src
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN npx playwright install --with-deps chromium
EXPOSE 4000
CMD ["npm", "run", "dev"]
