import type { ErdEdge, ErdNode, TableColumn } from "../types/erd";
import { stripHandleSide } from "./foreign-keys";
import { isTableNode } from "./node-guards";

function typeOf({ format, length, precision, scale }: TableColumn): string {
	if (length !== undefined) return `${format}(${length})`;
	if (precision !== undefined) return `${format}(${[precision, scale ?? 0].join(", ")})`;

	return format;
}

/**
 * The tables on the canvas as short text for the AI to read.
 *
 * Read straight from the drawing and not from the draft the backend stores,
 * since that one cannot be made while a column has a type it does not know,
 * and the AI would then be told the canvas is empty.
 */
export function outline(nodes: ErdNode[], edges: ErdEdge[]): string | undefined {
	const tables = nodes.filter(isTableNode);
	const named = new Map<string, string>();

	for (const table of tables) {
		for (const column of table.data.columns) {
			named.set(`${table.id}/${column.id}`, `${table.data.name}(${column.name})`);
		}
	}

	const references = new Map<string, string>();

	for (const edge of edges) {
		const from = named.get(`${edge.source}/${stripHandleSide(edge.sourceHandle ?? "")}`);

		if (from) references.set(`${edge.target}/${stripHandleSide(edge.targetHandle ?? "")}`, from);
	}

	const line = (table: string, column: TableColumn) => {
		const target = references.get(`${table}/${column.id}`);
		const parts = [
			column.name,
			typeOf(column),
			column.isPrimary && "primary key",
			!column.isPrimary && column.isUnique && "unique",
			!column.isNullable && "not null",
			column.defaultValue && `default ${column.defaultValue}`,
			target && `references ${target}`,
		];
		const text = parts.filter(Boolean).join(" ");

		return column.description ? `  ${text} -- ${column.description}` : `  ${text}`;
	};

	if (tables.length === 0) return undefined;

	return tables
		.map(({ id, data }) => {
			const head = data.description
				? `table ${data.name} -- ${data.description}`
				: `table ${data.name}`;

			return [head, ...data.columns.map((column) => line(id, column))].join("\n");
		})
		.join("\n\n");
}
