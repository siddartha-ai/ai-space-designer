"""The render queue. backend/render/picture.py makes the pictures one at a time, as its own program.

The queue is the renders table, so waiting pictures survive a restart, and several API processes
can share it. The 3D files wait in a folder until their picture is made.
"""

import json
import logging
import os
import re
import selectors
import signal
import struct
import subprocess
import tempfile
import threading
import time
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sqlalchemy import func, select, update

from app.core.config import get_settings
from app.core.db import SessionLocal
from app.models.tables import Render
from app.schemas.render import Setup

log = logging.getLogger("spaces.renders")
PROGRAM = Path(__file__).parents[2] / "render" / "picture.py"
# samples for every point of the picture, and the noise at which a point is good enough
QUALITY = {"preview": (32, 0.08), "high": (96, 0.03), "ultra": (384, 0.01)}
LOOKS = {"soft": "AgX - Base Contrast", "strong": "AgX - Medium High Contrast"}
ONE_AT_A_TIME = 7_340_001  # any number that nothing else here uses
_wake = threading.Event()
_stop = threading.Event()
_thread: threading.Thread | None = None
_lock = threading.Lock()


def available() -> bool:
    python = get_settings().render_python
    return bool(python) and os.access(python, os.X_OK)


def folder() -> Path:
    path = Path(get_settings().render_dir or Path(tempfile.gettempdir()) / "spaces-renders")
    path.mkdir(parents=True, exist_ok=True, mode=0o700)
    return path


def model_path(render_id: uuid.UUID) -> Path:
    return folder() / f"{render_id}.glb"


def check_model(data: bytes) -> None:
    """Accepts one self-contained GLB file. Links in it could make Blender read files here."""
    try:
        magic, version, length, size, kind = struct.unpack_from("<4sIIII", data)
        if magic != b"glTF" or version != 2 or length != len(data) or kind != 0x4E4F534A:
            raise ValueError
        doc = json.loads(data[20 : 20 + size])
        parts = [*doc.get("buffers", []), *doc.get("images", [])]
        if not doc.get("meshes") or any("uri" in p for p in parts):
            raise ValueError
    except (struct.error, ValueError, AttributeError, TypeError) as e:
        raise ValueError("This is not a 3D file that can be rendered.") from e


def picture_kind(data: bytes) -> str | None:
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    return None


def start() -> None:
    """Starts the worker, once in this process. Called when a picture is asked for."""
    global _thread
    with _lock:
        if _thread is None or not _thread.is_alive():
            _stop.clear()
            _thread = threading.Thread(target=_work, name="renders", daemon=True)
            _thread.start()
    _wake.set()


def stop() -> None:
    _stop.set()
    _wake.set()
    if _thread:
        _thread.join(timeout=10)


def _set(render_id: uuid.UUID, **values) -> bool:
    """Changes a picture that is being made. False when the person cancelled or removed it."""
    with SessionLocal() as db:
        done = db.execute(
            update(Render)
            .where(Render.id == render_id, Render.status == "running")
            .values(touched_at=datetime.now(UTC), **values)
        )
        db.commit()
        return done.rowcount == 1


def _take() -> Render | None:
    """The oldest waiting picture, reserved for this process."""
    with SessionLocal() as db:
        # one picture at a time on the whole server, also with several processes
        db.execute(select(func.pg_advisory_xact_lock(ONE_AT_A_TIME)))
        # a picture whose process went away is not coming back
        db.execute(
            update(Render)
            .where(
                Render.status == "running",
                Render.touched_at < datetime.now(UTC) - timedelta(minutes=5),
            )
            .values(status="failed", message="The server stopped while it was rendering.")
        )
        busy = db.scalar(select(Render.id).where(Render.status == "running").limit(1))
        job = (
            None
            if busy
            else db.scalar(
                select(Render)
                .where(Render.status == "queued")
                .order_by(Render.created_at)
                .limit(1)
                .with_for_update(skip_locked=True)
            )
        )
        if job:
            job.status, job.progress, job.touched_at = "running", 0, datetime.now(UTC)
        db.commit()
        return job


def _work() -> None:
    while not _stop.is_set():
        try:
            job = _take()
            if job is None:
                _wake.wait(timeout=30)
                _wake.clear()
                continue
            _make(job)
        except Exception:
            log.exception("The render queue had a problem")
            _stop.wait(5)


def _make(job: Render) -> None:
    began, model = time.monotonic(), model_path(job.id)
    picture, plan = model.with_suffix(".jpg"), model.with_suffix(".json")
    try:
        setup = Setup.model_validate(job.setup).model_dump(by_alias=True)
        samples, threshold = QUALITY[job.quality]
        plan.write_text(
            json.dumps(
                {
                    **{k: v for k, v in setup.items() if v is not None and k != "contrast"},
                    "look": LOOKS[setup["contrast"]],
                    "glb": str(model),
                    "out": str(picture),
                    "size": [job.width, job.height],
                    "samples": samples,
                    "threshold": threshold,
                    "threads": get_settings().render_threads,
                }
            )
        )
        problem = _run(job.id, plan)
        if problem:
            _set(job.id, status="failed", message=problem)
        else:
            _set(
                job.id,
                status="done",
                progress=1,
                picture=picture.read_bytes(),
                picture_type="image/jpeg",
                seconds=round(time.monotonic() - began, 1),
            )
    except Exception:
        log.exception("Render %s failed", job.id)
        _set(job.id, status="failed", message="The picture could not be made.")
    finally:
        for f in (model, picture, plan, picture.with_name(picture.name + ".meter.exr")):
            f.unlink(missing_ok=True)


def _run(render_id: uuid.UUID, plan: Path) -> str | None:
    """Runs the render program and passes on its progress. Gives a problem to show, or None."""
    settings = get_settings()
    env = {k: v for k, v in os.environ.items() if k in ("PATH", "HOME", "LANG", "LD_LIBRARY_PATH")}
    program = subprocess.Popen(
        [settings.render_python, str(PROGRAM), str(plan)],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        env=env,  # it does not get the database address
        cwd=plan.parent,
        start_new_session=True,
    )
    began, told, tail = time.monotonic(), 0.0, b""
    try:
        with selectors.DefaultSelector() as wait:
            wait.register(program.stdout, selectors.EVENT_READ)
            while True:
                if wait.select(timeout=1):
                    chunk = os.read(program.stdout.fileno(), 65536)
                    if not chunk:
                        break
                    tail = (tail + chunk)[-8000:]
                now = time.monotonic()
                if now - began > settings.render_minutes * 60:
                    return "It took too long. Choose a smaller size or a lower quality."
                if _stop.is_set():
                    return "The server stopped while it was rendering."
                if now - told > 1:
                    told = now
                    seen = re.findall(rb"progress ([0-9.]+)", tail)
                    values = {"progress": min(0.99, float(seen[-1]))} if seen else {}
                    if not _set(render_id, **values):
                        return "Cancelled."
        if program.wait(timeout=30) != 0:
            log.error("Render %s: %s", render_id, tail.decode(errors="replace")[-3000:])
            return "The picture could not be made."
        return None
    finally:
        if program.poll() is None:
            os.killpg(program.pid, signal.SIGKILL)
            program.wait()
        program.stdout.close()
