/**
 * The whole statements at the front of a script that is still being
 * written, and how many of them make a table.
 *
 * A semicolon only ends a statement outside quotes and comments, so one
 * inside a default value or a comment does not cut a table in half.
 */
export function finished(sql: string): { sql: string; tables: number } {
	let end = 0;
	let index = 0;

	const skipTo = (close: string) => {
		const at = sql.indexOf(close, index + 1);

		index = at === -1 ? sql.length : at + close.length;
	};

	while (index < sql.length) {
		const two = sql.slice(index, index + 2);

		if (two === "--") skipTo("\n");
		else if (two === "/*") skipTo("*/");
		else if (sql[index] === "'" || sql[index] === '"') skipTo(sql[index]);
		else {
			if (sql[index] === ";") end = index + 1;
			index += 1;
		}
	}

	const whole = sql.slice(0, end);

	return { sql: whole, tables: whole.match(/\bcreate\s+table\b/gi)?.length ?? 0 };
}
