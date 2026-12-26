export type Unit = 'px' | 'in' | 'cm' | 'mm';

/** Units of page in one of each, as on paper at full size. */
const SIZE: Record<Unit, number> = { px: 1, in: 96, cm: 96 / 2.54, mm: 96 / 25.4 };
export const UNITS = Object.keys(SIZE) as Unit[];

/** A length on the page in this unit, without needless zeros. */
export function inUnit(length: number, unit: Unit): string {
	const digits = unit === 'px' || unit === 'mm' ? 1 : 2;
	const rounded = Number((length / SIZE[unit]).toFixed(digits));
	return String(rounded === 0 ? 0 : rounded);
}

/** Reads a typed length, such as "5", "2,5", or "5 cm". Returns null for anything else. */
export function readLength(text: string, unit: Unit): number | null {
	const found = /^\s*([-+]?(?:\d+[.,]?\d*|[.,]\d+))\s*(px|in|cm|mm|")?\s*$/i.exec(text);
	if (!found) return null;
	const written = found[2] === '"' ? 'in' : (found[2]?.toLowerCase() as Unit | undefined);
	return Number(found[1]!.replace(',', '.')) * SIZE[written ?? unit];
}
