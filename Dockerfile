FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js ./
COPY src ./src
ENV NODE_ENV=production
# Railway injects PORT; server.js reads process.env.PORT (default 8080).
CMD ["node", "server.js"]
