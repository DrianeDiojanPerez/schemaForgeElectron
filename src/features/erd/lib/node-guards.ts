import type { ErdNode, ErdNoteNode, ErdSchemaNode, ErdTableNode } from "../types/erd";

export const isTableNode = (node: ErdNode): node is ErdTableNode => node.type === "table";

export const isSchemaNode = (node: ErdNode): node is ErdSchemaNode => node.type === "schema";

export const isNoteNode = (node: ErdNode): node is ErdNoteNode => node.type === "note";
