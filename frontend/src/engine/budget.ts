// What somebody types in for the budget of a project. The quantities come from the design, see quantities.ts.
export interface Assumptions {
  /** Extra for cutting and breakage, in percent */
  waste: { floor: number; wall: number; paint: number; paper: number }
  coats: number
  /** Square metres that one litre of paint covers once */
  coverage: number
  /** Width and length of a roll of wallpaper in metres */
  roll: [number, number]
}
export interface Extra {
  id: string
  name: string
  quantity: number
  price: number | null
}
export interface Budget extends Assumptions {
  currency: string
  /** What may be spent */
  limit: number | null
  lines: Record<string, { price?: number | null; quantity?: number | null }>
  extras: Extra[]
}
export const PLAIN_BUDGET: Budget = {
  waste: { floor: 10, wall: 10, paint: 5, paper: 15 },
  coats: 2,
  coverage: 10,
  roll: [0.53, 10.05],
  currency: '',
  limit: null,
  lines: {},
  extras: [],
}
