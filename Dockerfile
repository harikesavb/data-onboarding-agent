# ---- 1. build the React frontend ----
FROM node:24-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# ---- 2. Python app (API, worker, dbt) ----
FROM python:3.13-slim
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY backend ./backend
COPY evals ./evals
COPY scripts ./scripts
COPY config ./config
COPY data/samples ./data/samples
COPY data/samples_next ./data/samples_next
COPY data/ground_truth.json ./data/ground_truth.json
COPY --from=web /web/dist ./frontend/dist
ENV PATH="/app/.venv/bin:$PATH" DATA_DIR=/app/data/workspace
EXPOSE 8765
CMD ["uvicorn", "api.main:app", "--app-dir", "backend", "--host", "0.0.0.0", "--port", "8765"]
