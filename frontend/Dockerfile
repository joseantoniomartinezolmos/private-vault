# ── Etapa 1: Build de la aplicación React ─────────────────────────────────────
FROM node:22-alpine AS builder

WORKDIR /app

# Instalar dependencias (aprovecha la caché de Docker)
COPY package.json package-lock.json ./
RUN npm ci

# Copiar el código fuente y construir
COPY . .
RUN npm run build
# El resultado queda en /app/dist/

# ── Etapa 2: Servir con Nginx ─────────────────────────────────────────────────
FROM nginx:1.27-alpine AS runner

# Un solo proceso worker para uso mínimo de RAM (<5 MB) en VPS pequeños
RUN sed -i 's/worker_processes  auto;/worker_processes  1;/' /etc/nginx/nginx.conf

# Copiar los archivos estáticos construidos
COPY --from=builder /app/dist /usr/share/nginx/html

# Copiar la configuración de Nginx
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
