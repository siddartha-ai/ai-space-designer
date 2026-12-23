"""The scene document: the single description of a design that the 3D view, the floor plan,
the quantities and (from phase 5) the AI commands all read. Lengths are metres, angles degrees."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Id = Annotated[str, Field(min_length=1, max_length=40, pattern=r"^[A-Za-z0-9_-]+$")]
Key = Annotated[str, Field(min_length=1, max_length=40, pattern=r"^[a-z0-9-]+$")]
Colour = Annotated[str, Field(pattern=r"^#[0-9a-f]{6}$")]
Metres = Annotated[float, Field(ge=-500, le=500, allow_inf_nan=False)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Surface(Strict):
    material: Key
    color: Colour
    tile_cm: Annotated[float, Field(ge=0, le=300, allow_inf_nan=False)] = 0


class Size(Strict):
    length: Annotated[float, Field(ge=1, le=200, allow_inf_nan=False)]
    width: Annotated[float, Field(ge=1, le=200, allow_inf_nan=False)]
    height: Annotated[float, Field(ge=2, le=20, allow_inf_nan=False)]


class Room(Strict):
    id: Id
    name: Annotated[str, Field(min_length=1, max_length=80)]
    level: Annotated[int, Field(ge=-5, le=100)] = 0
    x: Metres = 0
    z: Metres = 0
    size: Size
    floor: Surface
    walls: Surface
    ceiling: Surface


class SceneObject(Strict):
    id: Id
    kind: Key
    room_id: Id
    x: Metres
    y: Metres = 0
    z: Metres
    rotation: Annotated[float, Field(ge=-360, le=360, allow_inf_nan=False)] = 0
    color: Colour | None = None


class Lighting(Strict):
    preset: Literal["day", "evening"] = "day"


class Scene(Strict):
    version: Literal[1] = 1
    units: Literal["m", "ft", "in"] = "m"
    rooms: Annotated[list[Room], Field(min_length=1, max_length=300)]
    objects: Annotated[list[SceneObject], Field(max_length=3000)] = []
    lighting: Lighting = Lighting()

    @model_validator(mode="after")
    def references_are_valid(self) -> "Scene":
        rooms = [r.id for r in self.rooms]
        if len(set(rooms)) != len(rooms):
            raise ValueError("Room ids must be unique")
        objects = [o.id for o in self.objects]
        if len(set(objects)) != len(objects):
            raise ValueError("Object ids must be unique")
        if any(o.room_id not in set(rooms) for o in self.objects):
            raise ValueError("Every object must belong to a room in the scene")
        return self
