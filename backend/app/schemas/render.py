"""What a person can choose for a rendered picture, and what the render program gets."""

import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import Field, StringConstraints

from app.schemas.api import Out
from app.schemas.scene import Strict

Number = Annotated[float, Field(ge=-2000, le=2000, allow_inf_nan=False)]
V3 = tuple[Number, Number, Number]
Positive = Annotated[float, Field(ge=0, le=2000, allow_inf_nan=False)]
Colour = tuple[
    Annotated[float, Field(ge=0, le=1)],
    Annotated[float, Field(ge=0, le=1)],
    Annotated[float, Field(ge=0, le=1)],
]
Size = tuple[Annotated[int, Field(ge=64, le=3840)], Annotated[int, Field(ge=64, le=3840)]]
Status = Literal["waiting", "queued", "running", "done", "failed", "cancelled"]
Quality = Literal["preview", "high", "ultra"]


class Sun(Strict):
    from_: Annotated[V3, Field(alias="from")]
    power: Positive
    kelvin: Annotated[float, Field(ge=1500, le=20000)]
    softness: Annotated[float, Field(ge=0, le=90)]


class Window(Strict):
    at: V3
    size: tuple[Positive, Positive]
    in_: Annotated[V3, Field(alias="in")]


Kelvin = Annotated[float, Field(ge=1500, le=10000)]


class Lamp(Strict):
    at: V3
    power: Positive
    size: Annotated[float, Field(ge=0.001, le=1)]
    # left out: the colour of the lamps in the whole picture
    kelvin: Kelvin | None = None


class Strip(Strict):
    at: V3
    to: V3
    along: V3
    size: tuple[Positive, Positive]
    power: Positive
    kelvin: Kelvin | None = None


class Spot(Strict):
    at: V3
    to: V3 = (0, -1, 0)
    power: Positive
    kelvin: Kelvin | None = None


class Light(Strict):
    sun: Sun | None
    sky: Positive
    sky_color: Colour
    view: Positive
    view_turn: Number = 0
    windows: Annotated[list[Window], Field(max_length=60)] = []
    lamps: Annotated[list[Lamp], Field(max_length=300)] = []
    strips: Annotated[list[Strip], Field(max_length=300)] = []
    spots: Annotated[list[Spot], Field(max_length=300)] = []
    lamp_kelvin: Kelvin = 2900
    white: Annotated[float, Field(ge=1500, le=20000)] = 6500
    tint: Annotated[float, Field(ge=-100, le=100)] = 10


class Camera(Strict):
    matrix: Annotated[list[Number], Field(min_length=16, max_length=16)]
    fov: Annotated[float, Field(ge=1, le=150)]
    # metres from top to bottom of a picture without perspective
    height: Annotated[float, Field(gt=0, le=2000)] | None = None
    near: Annotated[float, Field(gt=0, le=100)] = 0.05
    # distance that is sharp; leave it out to keep everything sharp
    focus: Annotated[float, Field(gt=0, le=2000)] | None = None
    fstop: Annotated[float, Field(ge=0.5, le=64)] = 4


class Backdrop(Strict):
    y: Number
    color: Colour


class Setup(Strict):
    camera: Camera
    light: Light
    exposure: Annotated[float, Field(ge=-5, le=5)] = 0
    contrast: Literal["soft", "strong"] = "soft"
    backdrop: Backdrop | None = None


class RenderIn(Strict):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    engine: Literal["cycles", "browser"] = "cycles"
    quality: Quality
    size: Size
    setup: Setup


class RenderOut(Out):
    id: uuid.UUID
    project_id: uuid.UUID
    name: str
    engine: str
    quality: Quality
    width: int
    height: int
    status: Status
    progress: float
    message: str | None
    seconds: float | None
    created_at: datetime


class EngineOut(Strict):
    cycles: bool
