"""Prices and assumptions typed in for a project. The quantities come from the design."""

from typing import Annotated

from pydantic import Field

from app.schemas.scene import Strict

Money = Annotated[float, Field(ge=0, le=1e12, allow_inf_nan=False)]
Quantity = Annotated[float, Field(ge=0, le=1e9, allow_inf_nan=False)]
Percent = Annotated[float, Field(ge=0, le=100, allow_inf_nan=False)]
Metres = Annotated[float, Field(ge=0.05, le=200, allow_inf_nan=False)]


class Waste(Strict):
    floor: Percent = 10
    wall: Percent = 10
    paint: Percent = 5
    paper: Percent = 15


class BudgetLine(Strict):
    price: Money | None = None
    quantity: Quantity | None = None


class Extra(Strict):
    id: Annotated[str, Field(min_length=1, max_length=40)]
    name: Annotated[str, Field(min_length=1, max_length=120)]
    quantity: Quantity = 1
    price: Money | None = None


class Budget(Strict):
    waste: Waste = Waste()
    coats: Annotated[int, Field(ge=1, le=6)] = 2
    coverage: Annotated[float, Field(ge=1, le=50, allow_inf_nan=False)] = 10
    roll: tuple[Metres, Metres] = (0.53, 10.05)
    currency: Annotated[str, Field(max_length=8)] = ""
    limit: Money | None = None
    lines: Annotated[
        dict[Annotated[str, Field(max_length=160)], BudgetLine], Field(max_length=2000)
    ] = {}
    extras: Annotated[list[Extra], Field(max_length=200)] = []


class BudgetPage(Strict):
    budget: Budget
    # the revision that the budget was made from, or that it now has
    revision: Annotated[int, Field(ge=1)]
