import { createContext, use } from "react";

import type { XYPosition } from "@xyflow/react";

import type { NoteNodeData, TableNodeData } from "../types/erd";

export type GraphActions = {
	addColumn: (nodeId: string) => void;
	copyTable: (data: TableNodeData) => void;
	removeTable: (nodeId: string) => void;
	removeColumn: (nodeId: string, columnId: string) => void;
	renameSchema: (name: string) => void;
	/** `position` moves the note as well, for a change that also shifts its corner. */
	changeNote: (nodeId: string, change: Partial<NoteNodeData>, position?: XYPosition) => void;
	removeNote: (nodeId: string) => void;
	/** The schema was shared to be looked at, so the tables take no edits. */
	readOnly: boolean;
};

/**
 * React Flow builds nodes from a type map, so a node cannot be handed props.
 * The editing actions reach it through here instead of being rewritten against
 * `setNodes` inside the node itself.
 */
const GraphActionsContext = createContext<GraphActions>({
	addColumn: () => {},
	copyTable: () => {},
	removeTable: () => {},
	removeColumn: () => {},
	renameSchema: () => {},
	changeNote: () => {},
	removeNote: () => {},
	readOnly: false,
});

export const GraphActionsProvider = GraphActionsContext.Provider;

export function useGraphActions(): GraphActions {
	return use(GraphActionsContext);
}
