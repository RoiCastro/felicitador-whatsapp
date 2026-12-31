FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js whatsapp.js reloj.js ./
COPY public ./public
RUN mkdir /data && chown node:node /data
RUN chmod -R a+rX /app/*.js /app/public
USER node
ENV DATA_DIR=/data TZ=Europe/Madrid
EXPOSE 3000
CMD ["node", "server.js"]
