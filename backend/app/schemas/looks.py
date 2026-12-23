"""What the AI says about a reference picture, and its plan for a whole design. Like the commands,
these can only hold names from our own catalogue, sizes within limits and short texts."""

import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import Field, StringConstraints, model_validator

from app.schemas.api import Category, Out
from app.schemas.assistant import KINDS, SAMPLES, Kind, Sample
from app.schemas.scene import Colour, Strict

Sure = Literal["sure", "likely", "guess"]
Spot = Literal["back", "left", "right", "front", "centre"]
Time = Literal["morning", "day", "golden", "evening", "night"]
Line = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Note = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]


def check_places(finishes: dict[str, "Finish | None"]) -> None:
    for part, finish in finishes.items():
        place = "wall" if part in ("walls", "accent") else part
        if finish and place not in SAMPLES[finish.sample]["for"]:
            raise ValueError(f"{part}: {finish.sample!r} cannot be used on a {place}")


class Finish(Strict):
    sample: Sample
    color: Colour | None = None


class SeenFinish(Finish):
    text: Line
    sure: Sure


class SeenThing(Strict):
    text: Line
    # the nearest piece in the catalogue; none when nothing does the same job
    kind: Kind | None = None
    count: Annotated[int, Field(ge=1, le=30)] = 1
    spot: Spot | None = None
    color: Colour | None = None
    sure: Sure


class SeenLight(Strict):
    text: Line
    preset: Time
    sure: Sure


class Reading(Strict):
    """What was seen in a picture, with how sure each part is."""

    space: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    style: Annotated[str, Field(max_length=200)] = ""
    style_sure: Sure = "guess"
    palette: Annotated[list[Colour], Field(max_length=8)] = []
    floor: SeenFinish | None = None
    walls: SeenFinish | None = None
    accent: SeenFinish | None = None
    ceiling: SeenFinish | None = None
    cove: bool | None = None
    downlights: bool | None = None
    light: SeenLight | None = None
    furniture: Annotated[list[SeenThing], Field(max_length=40)] = []
    unclear: Annotated[list[Note], Field(max_length=10)] = []

    @model_validator(mode="after")
    def fits(self) -> "Reading":
        parts = ("floor", "walls", "accent", "ceiling")
        check_places({p: getattr(self, p) for p in parts})
        return self

    def is_empty(self) -> bool:
        surfaces = (self.floor, self.walls, self.accent, self.ceiling, self.light)
        return not any(surfaces) and not self.furniture


class Wish(Strict):
    kind: Kind
    # 0: as many as fit
    count: Annotated[int, Field(ge=0, le=60)] = 1
    spot: Spot | None = None
    color: Colour | None = None

    @model_validator(mode="after")
    def fits(self) -> "Wish":
        if self.color and not KINDS[self.kind].get("colour"):
            raise ValueError(f"{self.kind!r} cannot take another colour")
        return self


class Windows(Strict):
    type: Literal["window", "slidingwindow", "full"] = "window"
    count: Annotated[int, Field(ge=0, le=12)]


class RoomPlan(Strict):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
    floor: Finish | None = None
    walls: Finish | None = None
    accent: Finish | None = None
    ceiling: Finish | None = None
    cove: bool | None = None
    downlights: bool | None = None
    windows: Windows | None = None
    door: Literal["door", "double", "sliding", "glass"] | None = None
    furniture: Annotated[list[Wish], Field(max_length=40)] = []

    @model_validator(mode="after")
    def fits(self) -> "RoomPlan":
        check_places({p: getattr(self, p) for p in ("floor", "walls", "accent", "ceiling")})
        return self


Across = Annotated[float, Field(ge=1.5, le=60, allow_inf_nan=False)]


class Plan(Strict):
    """A whole design. The website builds the rooms and places the furniture."""

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    category: Category
    units: Literal["m", "ft", "in"] = "m"
    length: Across
    width: Across
    height: Annotated[float, Field(ge=2, le=12, allow_inf_nan=False)]
    light: Time = "day"
    reply: Annotated[str, Field(min_length=1, max_length=2000)]
    assumed: Annotated[list[Note], Field(max_length=10)] = []
    rooms: Annotated[list[RoomPlan], Field(min_length=1, max_length=8)]


class Brief(Strict):
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=2000)]
    # what the person measures in when the message does not say
    units: Literal["m", "ft", "in"] = "m"


Subject = Literal["room", "furniture", "material", "other"]


class ReferenceOut(Out):
    id: uuid.UUID
    project_id: uuid.UUID
    name: str
    subject: Subject
    width: int
    height: int
    reading: Reading | None
    created_at: datetime
