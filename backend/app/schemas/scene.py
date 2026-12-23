"""The scene document: the single description of a design that the 3D view, the floor plan,
the quantities and (from phase 5) the AI commands all read. Lengths are metres, angles degrees."""

import math
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Id = Annotated[str, Field(min_length=1, max_length=40, pattern=r"^[A-Za-z0-9_-]+$")]
Key = Annotated[str, Field(min_length=1, max_length=40, pattern=r"^[a-z0-9-]+$")]
Colour = Annotated[str, Field(pattern=r"^#[0-9a-f]{6}$")]
Scale = Annotated[float, Field(ge=0.1, le=10, allow_inf_nan=False)]
Part = Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]
Metres = Annotated[float, Field(ge=-500, le=500, allow_inf_nan=False)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Surface(Strict):
    material: Key
    color: Colour
    tile_cm: Annotated[float, Field(ge=0, le=300, allow_inf_nan=False)] = 0
    # 0 is like a mirror, 1 is dull; left out: as the material is
    rough: Part | None = None
    # a clear, shiny coat on top
    polish: Part = 0
    # size of the pattern, times its usual size
    scale: Annotated[float, Field(ge=0.2, le=5, allow_inf_nan=False)] = 1


class Level(Strict):
    """A floor of the building. The first in the list is the lowest."""

    name: Annotated[str, Field(min_length=1, max_length=80)]


Point = tuple[Metres, Metres]


class Skirting(Strict):
    height: Annotated[float, Field(ge=0.01, le=1.5, allow_inf_nan=False)] = 0.09
    color: Colour = "#fbf6f2"


class Beam(Strict):
    """A beam along the top of the walls."""

    height: Annotated[float, Field(ge=0.02, le=1.5, allow_inf_nan=False)]
    depth: Annotated[float, Field(ge=0.01, le=1, allow_inf_nan=False)]
    color: Colour


class Trim(Strict):
    skirting: Skirting = Skirting()
    beam: Beam | None = None
    # a lowered edge with a hidden strip of light
    cove: bool = False
    downlights: bool = False


class Room(Strict):
    """`points` are the inside corners, clockwise as seen on the plan, relative to x and z.
    Wall number i runs from corner i to the next one."""

    id: Id
    name: Annotated[str, Field(min_length=1, max_length=80)]
    use: Literal["room", "hallway"] = "room"
    level: Annotated[int, Field(ge=0, le=49)] = 0
    x: Metres = 0
    z: Metres = 0
    points: Annotated[list[Point], Field(min_length=3, max_length=40)]
    height: Annotated[float, Field(ge=2, le=20, allow_inf_nan=False)]
    floor: Surface
    walls: Surface
    ceiling: Surface
    # walls with a finish of their own, by wall number
    own_walls: dict[Annotated[str, Field(pattern=r"^\d{1,2}$")], Surface] = {}
    trim: Trim = Trim()

    @model_validator(mode="after")
    def shape_is_valid(self) -> "Room":
        p, n = self.points, len(self.points)
        if sum(p[i][0] * p[(i + 1) % n][1] - p[(i + 1) % n][0] * p[i][1] for i in range(n)) < 0.5:
            raise ValueError("Room corners must run clockwise around a real area")
        if any(math.dist(p[i], p[(i + 1) % n]) < 0.05 for i in range(n)):
            raise ValueError("Room corners are too close together")
        if any(int(i) >= n for i in self.own_walls):
            raise ValueError("A wall finish is on a wall that does not exist")
        for i in range(n):
            for j in range(i + 2, n - (i == 0)):
                if _cross(p[i], p[i + 1], p[j], p[(j + 1) % n]):
                    raise ValueError("Room walls must not cross each other")
        return self


def _cross(a: Point, b: Point, c: Point, d: Point) -> bool:
    def side(p: Point, q: Point, r: Point) -> float:
        return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])

    return side(a, b, c) * side(a, b, d) < 0 and side(c, d, a) * side(c, d, b) < 0


class Partition(Strict):
    """A wall standing inside a room. Positions are relative to the room."""

    id: Id
    room_id: Id
    a: Point
    b: Point


class Opening(Strict):
    """A hole in a wall. `host` is a room (with `wall`, its wall number) or a partition.
    `offset` is the distance from the start of the wall to the middle of the hole."""

    id: Id
    kind: Literal["door", "window", "opening"]
    host: Id
    wall: Annotated[int, Field(ge=0, le=39)] = 0
    offset: Annotated[float, Field(ge=0, le=500, allow_inf_nan=False)]
    width: Annotated[float, Field(ge=0.3, le=20, allow_inf_nan=False)]
    height: Annotated[float, Field(ge=0.3, le=20, allow_inf_nan=False)]
    sill: Annotated[float, Field(ge=0, le=19, allow_inf_nan=False)] = 0
    style: Literal["standard", "double", "sliding", "glass", "full"] = "standard"
    frame: Colour | None = None
    # height of a bar across a window
    bar: Annotated[float, Field(ge=0.1, le=20, allow_inf_nan=False)] | None = None


class Stairs(Strict):
    """Stairs up to the next floor. `width` is the width of one flight."""

    id: Id
    room_id: Id
    shape: Literal["straight", "u"] = "u"
    x: Metres
    z: Metres
    rotation: Literal[0, 90, 180, 270] = 0
    width: Annotated[float, Field(ge=0.6, le=5, allow_inf_nan=False)] = 1


class Lamp(Strict):
    # None: on in the evening and at night
    on: bool | None = None
    level: Annotated[float, Field(ge=0, le=3, allow_inf_nan=False)] = 1
    kelvin: Annotated[float, Field(ge=1800, le=8000, allow_inf_nan=False)] = 2900


class SceneObject(Strict):
    id: Id
    kind: Key
    room_id: Id
    x: Metres
    y: Metres = 0
    z: Metres
    rotation: Annotated[float, Field(ge=-360, le=360, allow_inf_nan=False)] = 0
    color: Colour | None = None
    # how much bigger or smaller than its usual size: width, height, depth
    scale: tuple[Scale, Scale, Scale] = (1, 1, 1)
    rough: Part | None = None
    polish: Part = 0
    lamp: Lamp | None = None
    locked: bool = False


class Lighting(Strict):
    preset: Literal["morning", "day", "golden", "evening", "night"] = "day"
    # strength of the sun and of the light from the sky, times what is usual
    sun: Annotated[float, Field(ge=0, le=3, allow_inf_nan=False)] = 1
    ambient: Annotated[float, Field(ge=0, le=3, allow_inf_nan=False)] = 1
    # where the sun stands: clockwise from the top of the plan, and above the horizon
    turn: Annotated[float, Field(ge=0, le=360, allow_inf_nan=False)] | None = None
    height: Annotated[float, Field(ge=3, le=88, allow_inf_nan=False)] | None = None


def upgrade(data: Any) -> Any:
    """Turns a version 1 scene (phase 1: one box per room) into version 2."""
    if not isinstance(data, dict) or data.get("version") != 1:
        return data
    try:
        rooms, openings = [], []
        for old in data["rooms"]:
            room = {k: v for k, v in old.items() if k not in ("size", "level")}
            size = old["size"]
            x, z, height = size["length"] / 2, size["width"] / 2, size["height"]
            room |= {"level": 0, "points": [[-x, -z], [x, -z], [x, z], [-x, z]], "height": height}
            rooms.append(room)
            # Version 1 always drew a window on the left wall and a door on the right one
            if z > 1.1:
                openings.append(
                    {
                        "id": f"win-{len(rooms)}",
                        "kind": "window",
                        "host": room["id"],
                        "wall": 3,
                        "offset": z,
                        "width": min(2.4, z * 0.9),
                        "height": min(1.5, height - 1.3),
                        "sill": 0.9,
                    }
                )
            openings.append(
                {
                    "id": f"door-{len(rooms)}",
                    "kind": "door",
                    "host": room["id"],
                    "wall": 1,
                    "offset": min(0.75, z),
                    "width": min(0.9, z),
                    "height": min(2.1, height - 0.1),
                }
            )
        return data | {
            "version": 2,
            "levels": [{"name": "Ground floor"}],
            "rooms": rooms,
            "openings": openings,
        }
    except (KeyError, TypeError, AttributeError):
        return data  # refused by the checks below


class Scene(Strict):
    version: Literal[2] = 2
    units: Literal["m", "ft", "in"] = "m"
    levels: Annotated[list[Level], Field(min_length=1, max_length=50)]
    rooms: Annotated[list[Room], Field(max_length=300)] = []
    partitions: Annotated[list[Partition], Field(max_length=500)] = []
    openings: Annotated[list[Opening], Field(max_length=2000)] = []
    stairs: Annotated[list[Stairs], Field(max_length=200)] = []
    objects: Annotated[list[SceneObject], Field(max_length=3000)] = []
    lighting: Lighting = Lighting()

    @model_validator(mode="before")
    @classmethod
    def accept_older_versions(cls, data: Any) -> Any:
        return upgrade(data)

    @model_validator(mode="after")
    def references_are_valid(self) -> "Scene":
        for items in (self.rooms, self.partitions, self.openings, self.stairs, self.objects):
            if len({i.id for i in items}) != len(items):
                raise ValueError("Ids must be unique")
        rooms = {r.id: r for r in self.rooms}
        partitions = {p.id: p for p in self.partitions}
        if rooms.keys() & partitions.keys():
            raise ValueError("Ids must be unique")
        if any(r.level >= len(self.levels) for r in self.rooms):
            raise ValueError("Every room must be on a floor of the building")
        if any(i.room_id not in rooms for i in (*self.partitions, *self.stairs, *self.objects)):
            raise ValueError("Everything must belong to a room in the scene")
        for o in self.openings:
            if room := rooms.get(o.host):
                if o.wall >= len(room.points):
                    raise ValueError("A door or window is on a wall that does not exist")
                a, b = room.points[o.wall], room.points[(o.wall + 1) % len(room.points)]
                height = room.height
            elif part := partitions.get(o.host):
                a, b, height = part.a, part.b, rooms[part.room_id].height
            else:
                raise ValueError("Every door and window must be on a wall in the scene")
            half, slack = o.width / 2, 0.02
            if o.offset - half < -slack or o.offset + half > math.dist(a, b) + slack:
                raise ValueError("A door or window does not fit its wall")
            if o.sill + o.height > height + slack:
                raise ValueError("A door or window is taller than its wall")
        return self
