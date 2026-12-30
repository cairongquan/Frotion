FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY scenes.js bookmark.js grid.js snippet.js pages.js media.js blocks.js build.mjs app.js picker.js picker-data.js writing.js markdown.js attach.js notion.js record.js map.js .
RUN npm run build
FROM python:3.13-alpine
RUN apk add --no-cache ffmpeg
WORKDIR /app
COPY public/index.html public/style.css public/manifest.webmanifest public/sw.js ./public/
COPY public/icons ./public/icons
COPY public/covers ./public/covers
COPY public/katex ./public/katex
COPY --from=build /app/public/app.js /app/public/chunk-*.js ./public/
COPY server.py .
COPY asr ./asr
RUN mkdir /app/data && chown 10001 /app/data
RUN chmod -R a+rX /app/public /app/asr 2>/dev/null || chmod -R a+rX /app/public
USER 10001
ENV BIND=0.0.0.0
CMD ["python","server.py"]
