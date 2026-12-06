FROM python:3.13-slim

LABEL org.opencontainers.image.title="Photofin" \
      org.opencontainers.image.description="A Jellyfin-style frontend for Immich" \
      org.opencontainers.image.source="https://github.com/blue-snoopy/photofin" \
      org.opencontainers.image.licenses="GPL-3.0-or-later"

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PHOTOFIN_DATA=/config PHOTOFIN_PORT=8099
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt \
 && mkdir -p /config && chown 1000:1000 /config
COPY app.py landmarks.json ./
COPY static ./static

USER 1000:1000
VOLUME /config
EXPOSE 8099
HEALTHCHECK --interval=60s --timeout=5s CMD python -c "import os,urllib.request;urllib.request.urlopen(f'http://127.0.0.1:{os.environ[\"PHOTOFIN_PORT\"]}{(\"/\"+os.environ.get(\"PHOTOFIN_URL_BASE\",\"\").strip(\"/\")).rstrip(\"/\")}/healthz')"
CMD ["sh", "-c", "exec uvicorn app:app --host 0.0.0.0 --port ${PHOTOFIN_PORT} --proxy-headers --forwarded-allow-ips='*'"]
