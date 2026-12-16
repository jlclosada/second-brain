# Imágenes base: por defecto Docker Hub; el CI usa el espejo oficial de AWS
# (public.ecr.aws/docker/library) para no depender del límite de Docker Hub.
ARG NODE_IMAGE=node:22-alpine
ARG PYTHON_IMAGE=python:3.13-slim

# 1) Interfaz web
FROM ${NODE_IMAGE} AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# 2) API + worker (misma imagen)
FROM ${PYTHON_IMAGE}
RUN apt-get update \
 && apt-get install -y --no-install-recommends ocrmypdf tesseract-ocr tesseract-ocr-spa tesseract-ocr-eng \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --create-home --uid 1000 brain \
 && mkdir -p /data && chown brain:brain /data
WORKDIR /app
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/app ./app
COPY --from=web /web/dist ./static
ENV STATIC_DIR=/app/static \
    DATA_DIR=/data \
    PYTHONUNBUFFERED=1
# Sin privilegios de root dentro del contenedor.
USER brain
EXPOSE 8000
# Procesos de la API: WEB_CONCURRENCY (1 por defecto basta para uso personal).
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
