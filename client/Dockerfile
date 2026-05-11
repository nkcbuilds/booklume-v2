# syntax=docker/dockerfile:1

FROM node:20-alpine AS build
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .

# Set backend URL at build time for production bundle.
ARG VITE_FASTAPI_URL
ENV VITE_FASTAPI_URL=${VITE_FASTAPI_URL}

RUN npm run build

FROM nginx:1.27-alpine AS runtime

# SPA routing + Cloud Run port compatibility.
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/build /usr/share/nginx/html
RUN chown -R nginx:nginx /usr/share/nginx/html \
    && chown -R nginx:nginx /var/cache/nginx \
    && chown -R nginx:nginx /var/run \
    && chown -R nginx:nginx /var/log/nginx
USER nginx
EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
