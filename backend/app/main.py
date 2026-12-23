import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import OperationalError, SQLAlchemyError

from app.api import assistant, auth, projects, references, renders, sharing
from app.core.config import get_settings
from app.core.db import engine
from app.services import renders as queue

log = logging.getLogger("spaces")
settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    if queue.available():
        queue.start()  # goes on with what was waiting
    yield
    queue.stop()


app = FastAPI(
    lifespan=lifespan,
    title="AI Space Designer API",
    version="0.1.0",
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
    redoc_url=None,
)


def problem(status: int, detail: str, **extra: object) -> JSONResponse:
    return JSONResponse({"detail": detail, **extra}, status_code=status)


@app.middleware("http")
async def guard(request: Request, call_next):
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        # Browsers always send Origin on these, so another site cannot use a person's cookie.
        origin = request.headers.get("origin")
        if origin and origin.rstrip("/") not in settings.origins:
            return problem(403, "This request came from a site that is not allowed.")
        size = request.headers.get("content-length")
        path, most = request.url.path, settings.max_body_bytes
        if request.method == "PUT" and path.startswith("/api/renders/"):
            most = settings.max_model_bytes
        elif request.method == "POST" and path.endswith("/references"):
            most = settings.max_picture_bytes
        if request.headers.get("transfer-encoding") or (
            size and (not size.isdigit() or int(size) > most)
        ):
            return problem(413, "That is too large to save.")
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(RequestValidationError)
async def invalid(_: Request, exc: RequestValidationError) -> JSONResponse:
    # The input is left out of the answer, because it can hold a password.
    fields = {".".join(str(p) for p in e["loc"][1:]): e["msg"] for e in exc.errors()}
    return problem(422, "Some details are not valid.", fields=fields)


@app.exception_handler(OperationalError)
async def db_down(_: Request, exc: OperationalError) -> JSONResponse:
    log.error("Database unavailable: %s", exc.orig)
    return problem(503, "The database is not available. Try again in a moment.")


@app.exception_handler(Exception)
async def crashed(request: Request, exc: Exception) -> JSONResponse:
    log.exception("Unhandled error on %s %s", request.method, request.url.path, exc_info=exc)
    return problem(500, "Something went wrong on our side.")


@app.get("/api/health", tags=["health"])
def health() -> JSONResponse:
    try:
        with engine.connect() as c:
            c.execute(text("SELECT 1"))
    except SQLAlchemyError:
        return JSONResponse({"status": "error", "database": "down"}, status_code=503)
    return JSONResponse({"status": "ok", "database": "up", "version": app.version})


app.include_router(auth.router, prefix="/api")
app.include_router(projects.router, prefix="/api")
app.include_router(renders.router, prefix="/api")
app.include_router(assistant.router, prefix="/api")
app.include_router(references.router, prefix="/api")
app.include_router(sharing.router, prefix="/api")
