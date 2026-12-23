# The API. Two kinds: `api`, and `api-with-renderer` which also holds Blender for photo-real pictures.
FROM python:3.13-slim-bookworm AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
RUN useradd --uid 10001 --create-home spaces && mkdir /renders && chown spaces /renders
WORKDIR /srv

# Blender is GPL-3.0. It has a Python environment of its own and runs as a separate program.
FROM base AS renderer
RUN apt-get update \
  && apt-get install -y --no-install-recommends libx11-6 libxext6 libxrender1 libxfixes3 libxi6 \
    libxxf86vm1 libxkbcommon0 libsm6 libice6 libgl1 libegl1 \
  && rm -rf /var/lib/apt/lists/*
COPY render/requirements.txt /tmp/requirements.txt
RUN python -m venv /opt/render && /opt/render/bin/pip install -r /tmp/requirements.txt \
  && /opt/render/bin/python -c "import bpy; print('Blender', bpy.app.version_string)"
ENV RENDER_PYTHON=/opt/render/bin/python

FROM renderer AS api-with-renderer
COPY requirements.lock .
RUN pip install --require-hashes -r requirements.lock
COPY . .
USER spaces
CMD ["python", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log", "--no-server-header"]

FROM base AS api
COPY requirements.lock .
RUN pip install --require-hashes -r requirements.lock
COPY . .
USER spaces
CMD ["python", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log", "--no-server-header"]
