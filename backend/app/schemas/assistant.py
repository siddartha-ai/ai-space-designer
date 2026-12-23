"""What the assistant may do to a design. Everything an AI answers is read into these models, so
an answer can only be a list of these few changes, never code and never a write to the database."""

import json
from pathlib import Path
from typing import Annotated, Any, Literal

from pydantic import BaseModel, BeforeValidator, Field, model_validator

from app.schemas.scene import Colour, Id, Metres, Part, Scene, Strict

CATALOG = json.loads((Path(__file__).parent.parent / "assistant/catalog.json").read_text())
SAMPLES = {s["name"]: s for s in CATALOG["finishes"]}
KINDS = {k["kind"]: k for k in CATALOG["furniture"]}


def known(names: dict[str, Any], what: str):
    def check(v: Any) -> Any:
        if not isinstance(v, str) or v not in names:
            raise ValueError(f"There is no {what} called {str(v)[:60]!r} in the catalogue")
        return v

    return BeforeValidator(check)


Sample = Annotated[str, known(SAMPLES, "finish")]
Kind = Annotated[str, known(KINDS, "furniture")]
Ids = Annotated[list[Id], Field(min_length=1, max_length=300)]
Turn = Annotated[float, Field(ge=-360, le=360, allow_inf_nan=False)]
Strength = Annotated[float, Field(ge=0, le=3, allow_inf_nan=False)]
Side = Annotated[float, Field(ge=0.02, le=20, allow_inf_nan=False)]
Long = Annotated[float, Field(ge=1, le=200, allow_inf_nan=False)]


class Command(Strict):
    @model_validator(mode="after")
    def changes_something(self) -> "Command":
        given = self.model_dump(exclude_none=True).keys()
        if not given - {"op", "rooms", "room", "part", "wall", "objects", "object"}:
            if self.op != "remove":  # type: ignore[attr-defined]
                raise ValueError("This command does not say what to change")
        return self


class Finish(Command):
    op: Literal["finish"]
    rooms: Ids
    part: Literal["floor", "walls", "ceiling", "wall"]
    wall: Annotated[int, Field(ge=0, le=39)] | None = None
    sample: Sample | None = None
    color: Colour | None = None
    rough: Part | None = None
    polish: Part | None = None
    scale: Annotated[float, Field(ge=0.2, le=5, allow_inf_nan=False)] | None = None

    @model_validator(mode="after")
    def fits(self) -> "Finish":
        if (self.part == "wall") != (self.wall is not None):
            raise ValueError('Give "wall" for part "wall", and only then')
        place = "wall" if self.part == "walls" else self.part
        if self.sample and place not in SAMPLES[self.sample]["for"]:
            raise ValueError(f"{self.sample!r} cannot be used on a {place}")
        return self


class Add(Command):
    op: Literal["add"]
    kind: Kind
    room: Id
    count: Annotated[int, Field(ge=1, le=12)] = 1
    x: Metres | None = None
    z: Metres | None = None
    rotation: Turn | None = None
    color: Colour | None = None

    @model_validator(mode="after")
    def fits(self) -> "Add":
        if (self.x is None) != (self.z is None):
            raise ValueError("Give both x and z, or neither")
        if self.color and not KINDS[self.kind].get("colour"):
            raise ValueError(f"{self.kind!r} cannot take another colour")
        return self


class Move(Command):
    op: Literal["move"]
    object: Id
    x: Metres | None = None
    z: Metres | None = None
    rotation: Turn | None = None
    room: Id | None = None

    @model_validator(mode="after")
    def fits(self) -> "Move":
        if (self.x is None) != (self.z is None):
            raise ValueError("Give both x and z, or neither")
        if self.room and self.x is None:
            raise ValueError("Give x and z when something goes to another room")
        return self


class Change(Command):
    op: Literal["change"]
    objects: Ids
    color: Colour | None = None
    size: tuple[Side, Side, Side] | None = None
    rotation: Turn | None = None
    rough: Part | None = None
    polish: Part | None = None
    lamp_on: bool | None = None
    lamp_level: Strength | None = None
    lamp_kelvin: Annotated[float, Field(ge=1800, le=8000, allow_inf_nan=False)] | None = None


class Replace(Command):
    op: Literal["replace"]
    objects: Ids
    kind: Kind


class Remove(Command):
    op: Literal["remove"]
    objects: Ids


class Light(Command):
    op: Literal["light"]
    preset: Literal["morning", "day", "golden", "evening", "night"] | None = None
    sun: Strength | None = None
    ambient: Strength | None = None


class TrimEdit(Command):
    op: Literal["trim"]
    rooms: Ids
    cove: bool | None = None
    downlights: bool | None = None
    skirting: Colour | None = None
    # only for rooms that have a beam along the top of the walls
    beam: Colour | None = None


class Resize(Command):
    op: Literal["resize"]
    room: Id
    length: Long | None = None
    width: Long | None = None
    height: Annotated[float, Field(ge=2, le=20, allow_inf_nan=False)] | None = None


AnyCommand = Annotated[
    Finish | Add | Move | Change | Replace | Remove | Light | TrimEdit | Resize,
    Field(discriminator="op"),
]


def faults(commands: list, scene: Scene) -> list[str]:
    """What is wrong with these commands for this design. Empty: they can be carried out."""
    rooms = {r.id: r for r in scene.rooms}
    objects = {o.id: o for o in scene.objects}
    wrong: list[str] = []
    for n, c in enumerate(commands):
        asked = [*getattr(c, "rooms", []), *([c.room] if getattr(c, "room", None) else [])]
        things = [*getattr(c, "objects", []), *([c.object] if hasattr(c, "object") else [])]
        bad = [i for i in asked if i not in rooms] + [i for i in things if i not in objects]
        wrong += [f"commands.{n}: there is nothing with id {i!r}" for i in bad]
        if bad:
            continue
        if any(objects[i].locked for i in things):
            wrong.append(f"commands.{n}: a locked object cannot be changed")
        if isinstance(c, Finish) and c.wall is not None:
            if any(c.wall >= len(rooms[i].points) for i in c.rooms):
                wrong.append(f"commands.{n}: there is no wall {c.wall}")
        if isinstance(c, Change):
            kinds = [KINDS.get(objects[i].kind, {}) for i in c.objects]
            if c.color and not all(k.get("colour") for k in kinds):
                wrong.append(f"commands.{n}: not all of these can take another colour")
            lamp = (c.lamp_on, c.lamp_level, c.lamp_kelvin) != (None, None, None)
            if lamp and not all(k.get("lamp") for k in kinds):
                wrong.append(f"commands.{n}: not all of these are lamps")
        if isinstance(c, Resize) and (c.length or c.width):
            p = rooms[c.room].points
            square = all(
                abs(a[0] - b[0]) < 0.01 or abs(a[1] - b[1]) < 0.01
                for a, b in zip(p, p[1:] + p[:1], strict=True)
            )
            if len(p) != 4 or not square:
                wrong.append(f"commands.{n}: only the height of this room can be set")
    return wrong


class Answer(Strict):
    reply: Annotated[str, Field(min_length=1, max_length=2000)]
    question: Annotated[str, Field(max_length=500)] | None = None
    commands: Annotated[list[AnyCommand], Field(max_length=60)] = []
    ideas: Annotated[list[Annotated[str, Field(max_length=200)]], Field(max_length=6)] = []

    def check(self, scene: Scene) -> list[str]:
        return faults(self.commands, scene)


class Tip(Strict):
    """One suggestion that can be accepted or turned down by itself."""

    subject: Literal["placement", "walking", "light", "colour", "material", "space", "style"]
    title: Annotated[str, Field(min_length=1, max_length=120)]
    why: Annotated[str, Field(min_length=1, max_length=600)]
    commands: Annotated[list[AnyCommand], Field(min_length=1, max_length=20)]


class Tips(Strict):
    tips: Annotated[list[Tip], Field(max_length=8)]

    def check(self, scene: Scene) -> list[str]:
        found = [(n, faults(t.commands, scene)) for n, t in enumerate(self.tips)]
        return [f"tips.{n}.{wrong}" for n, list_ in found for wrong in list_]


class Picked(Strict):
    type: Literal["room", "opening", "partition", "stairs", "object", "wall"]
    id: Id
    wall: Annotated[int, Field(ge=0, le=39)] | None = None


class Said(Strict):
    """An earlier message in the conversation."""

    by: Literal["person", "assistant"]
    text: Annotated[str, Field(min_length=1, max_length=4000)]


class Ask(Strict):
    message: Annotated[str, Field(min_length=1, max_length=2000)]
    history: Annotated[list[Said], Field(max_length=20)] = []
    # the design as it is on the person's screen, which can be newer than the saved one
    scene: Scene
    room: Id | None = None
    picked: Picked | None = None


class Advise(Strict):
    scene: Scene
    room: Id
    # what the person has seen already
    known: Annotated[
        list[Annotated[str, Field(min_length=1, max_length=200)]], Field(max_length=60)
    ] = []


class AssistantOut(BaseModel):
    ai: bool
