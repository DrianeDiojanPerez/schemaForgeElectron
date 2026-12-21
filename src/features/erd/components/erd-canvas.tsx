import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
	ConnectionMode,
	Background,
	MiniMap,
	ReactFlow,
	ReactFlowProvider,
	useReactFlow,
} from "@xyflow/react";
import type { NodeChange, Viewport, XYPosition } from "@xyflow/react";
import { ClientOnly } from "@tanstack/react-router";

import { TourProvider, useTour } from "@/components/tour";

import { schemaKeys } from "@/features/schema/api/keys";
import { useDeleteSchema } from "@/features/schema/api/mutations";
import { accountQueries, schemaQueries } from "@/features/schema/api/queries";
import type { Latest } from "@/features/schema/api/queries";
import { rememberSchema } from "@/features/schema/lib/last-schema";
import { EMPTY_SCHEMA } from "@/features/schema/types/schema";
import type { Access, Schema, SchemaDraft } from "@/features/schema/types/schema";
import { useBackendWatch } from "@/features/schema/hooks/use-backend-status";
import { useHotkey } from "@tanstack/react-hotkeys";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useDesktop } from "@/lib/desktop";
import { useTheme } from "@/lib/theme";
import { notify } from "@/lib/toast";

import { useErdGraph } from "../hooks/use-erd-graph";
import { useGraphHistory } from "../hooks/use-graph-history";
import { useReveal } from "../hooks/use-reveal";
import { useSchemaSync } from "../hooks/use-schema-sync";
import type { GenerateOptions } from "../hooks/use-schema-sync";
import { importSchema } from "@/server/rpc/schema";
import type { ImportFormat } from "@/server/rpc/schema";
import { toDiagram } from "../lib/schema-adapter";
import { rememberViewport, savedViewport } from "../lib/viewport-store";
import { HOTKEYS } from "../lib/hotkeys";
import { setCanvasPreference, useCanvasPreferences } from "../lib/canvas-preferences";
import type { ProblemsShown, SchemaGrouping, TableStyle } from "../lib/canvas-preferences";
import type { BackgroundStyle } from "../lib/backgrounds";
import type { EdgeDash, EdgeLine } from "../lib/edge-lines";
import { DEFAULT_CONNECTOR_ARROW } from "../lib/connector-arrows";
import type { ConnectorArrow } from "../lib/connector-arrows";
import { downloadText, fileSlug } from "../lib/download";
import { diagramSvg } from "../lib/export-diagram";
import { diagramHtml } from "../lib/export-html";
import { addDiagram, anchorFor } from "../lib/add-diagram";
import { arrange } from "../lib/arrange";
import { isNoteNode, isTableNode } from "../lib/node-guards";
import {
	carryNotes,
	copyOfNote,
	forgetBrowserNotes,
	newNote,
	notesIn,
	relayer,
	withBrowserNotes,
} from "../lib/notes";
import type { Layer } from "../lib/notes";
import { keepShownByElement } from "../lib/problems-shown";
import { schemaBoxes as boxesFor, isSchemaBoxId } from "../lib/schema-groups";
import { outline } from "../lib/schema-outline";
import { TOUR } from "../lib/tour";
import type { ErdDiagram, ErdNode, NoteNodeData } from "../types/erd";
import { CanvasControls } from "./canvas-controls";
import { CanvasSettings } from "./canvas-settings";
import { CanvasSkeleton } from "./canvas-skeleton";
import type { LoadingPhase } from "./canvas-skeleton";
import { CanvasTour } from "./canvas-tour";
import { ConnectionLine } from "./connection-line";
import { ConnectorArrowProvider } from "./connector-arrow-context";
import { AiPrompt } from "./ai-prompt";
import { CreateSchemaDialog } from "./create-schema-dialog";
import { EdgeLineProvider } from "./edge-line-context";
import { GeneratedSqlPanel } from "./generated-sql-panel";
import { GraphActionsProvider } from "./graph-actions-context";
import { FlowProvider, GraphMenu, tables } from "./graph-menu";
import { ProblemsProvider } from "./problems-context";
import { RelationshipEdge } from "./relationship-edge";
import { SchemaAccess } from "./schema-access";
import { NoteNode } from "./note-node";
import { NotePanel } from "./note-panel";
import { SchemaNode } from "./schema-node";
import { SchemaSidebar } from "./schema-sidebar";
import { SchemaToolbar } from "./schema-toolbar";
import { SidebarButtonSkeleton } from "./sidebar-skeleton";
import { TableNode } from "./table-node";

// Defined outside the component. React Flow remounts every node when these
// objects change identity, which a fresh literal on each render guarantees.
const nodeTypes = { table: TableNode, schema: SchemaNode, note: NoteNode };

const GLASS_LINGER = 900;
const LOADER_FADE = 700;
// How long the loader takes to fade in over a canvas being switched, which
// is also how long the old tables stay before the new ones replace them.
const VEIL_IN = 350;
const edgeTypes = { relationship: RelationshipEdge };

// Same reason, one step down. React Flow holds the node renderer still while a
// table is dragged, and it can only do that while every prop reaching it keeps
// its identity. A literal written in the JSX is a new one sixty times a second,
// which re-renders every table on the canvas instead of the one being moved.

// Backspace is the React Flow default and stays, since the two keys are the
// same key on a keyboard without a Delete.
const DELETE_KEYS = ["Delete", "Backspace"];
const SNAP_GRID: [number, number] = [16, 16];
// Holding the right button is what moves the canvas, which leaves the left one
// free to sweep a selection over tables.
const PAN_BUTTONS = [2];

/** How much of the way to the pointer a dragged table moves each frame. */
const GLIDE_SHARE = 0.45;
const EDGE_DEFAULTS = { type: "relationship", animated: true };

// Written once out here so the settings dialog gets the same functions on
// every render and can skip the ones where nothing it shows has changed.
const setBackground = (next: BackgroundStyle) => setCanvasPreference("background", next);
const setTableStyle = (next: TableStyle) => setCanvasPreference("tableStyle", next);
const setAutoSave = (next: boolean) => setCanvasPreference("autoSave", next);
const setProblemsShown = (next: ProblemsShown) => setCanvasPreference("problemsShown", next);
const setToolbarHides = (next: boolean) => setCanvasPreference("toolbarHides", next);
const setEdgeLine = (next: EdgeLine) => setCanvasPreference("edgeLine", next);
const setEdgeDash = (next: EdgeDash) => setCanvasPreference("edgeDash", next);
const setEdgeLabels = (next: boolean) => setCanvasPreference("edgeLabels", next);

// Asking for the list is asking to see it, even if it was folded away when
// it was last on.
const setSchemaGrouping = (next: SchemaGrouping) => {
	setCanvasPreference("schemaGrouping", next);
	if (next === "list") setCanvasPreference("schemaListOpen", true);
};

const miniMapNodeColor = (node: ErdNode) =>
	node.type === "table" ? "var(--muted-foreground)" : "transparent";

/** How far the right button may travel and still count as a click, in pixels. */
const SLIP = 3;

// A field takes its own copy and paste, and so does selected text anywhere on
// the page. The canvas only answers for the keys nothing else wanted.
function busyElsewhere(target: EventTarget | null) {
	if (target instanceof Element && target.closest("input, textarea, [contenteditable='true']")) {
		return true;
	}

	const selection = window.getSelection();

	return Boolean(selection && !selection.isCollapsed);
}

// Its query would otherwise be asked again on every render of the canvas,
// which a drag makes sixty times a second.
const BackendWatch = memo(function BackendWatch({
	onReconnect,
}: {
	onReconnect: () => Promise<void>;
}) {
	useBackendWatch(onReconnect);

	return null;
});

// How long the cover waits for the backend before saying something may be wrong.
const SLOW_AFTER = 10_000;

function Canvas({
	diagram,
	schema,
	askForSchema = false,
	reachable = true,
	onRetry,
	held = false,
}: ErdCanvasProps) {
	// Notes written before the backend kept them are still in this browser,
	// and join the ones that came with the schema until it is next saved.
	const [withNotes] = useState(() => ({
		...diagram,
		nodes: withBrowserNotes(diagram.nodes, schema.id),
	}));
	const {
		nodes,
		edges,
		onNodesChange,
		onEdgesChange,
		onConnect,
		addTable,
		clipboard,
		copyTable,
		copySelection,
		pasteTable,
		addColumn,
		removeTable,
		removeColumn,
		setNodes,
		setEdges,
	} = useErdGraph(withNotes);
	const theme = useTheme();
	const {
		screenToFlowPosition,
		fitView,
		setViewport,
		setCenter,
		getZoom,
		getNodes,
		getNodesBounds,
	} = useReactFlow<ErdNode>();
	const tour = useTour();
	const { bringCloser } = useReveal();
	const [settingsOpen, setSettingsOpen] = useState(false);

	// The loader covers the graph until React Flow has fitted the diagram,
	// then turns to glass with the tables showing through for a moment before
	// it goes.
	const [loading, setLoading] = useState<LoadingPhase>("covering");

	// While the backend has not answered the cover stays where it is, however
	// far the fit has got, so the diagram's arrival is one handover rather than
	// a cover that drops and comes back.
	useEffect(() => {
		if (loading !== "glass" || !reachable) return;

		const linger = window.setTimeout(() => setLoading("gone"), GLASS_LINGER);

		return () => window.clearTimeout(linger);
	}, [loading, reachable]);

	// Once faded, the loader leaves the page altogether. Left in place with
	// its blur, it kept costing every frame of a drag long after it was seen.
	const [loaderShown, setLoaderShown] = useState(true);

	// A backend that has not answered for a while is said to be slow, with a
	// way to ask again, rather than left to spin.
	const [slow, setSlow] = useState(false);

	useEffect(() => {
		if (reachable) {
			setSlow(false);
			return;
		}

		const wait = window.setTimeout(() => setSlow(true), SLOW_AFTER);

		return () => window.clearTimeout(wait);
	}, [reachable]);

	useEffect(() => {
		if (loading !== "gone" || !reachable) return;

		const fade = window.setTimeout(() => setLoaderShown(false), LOADER_FADE);

		return () => window.clearTimeout(fade);
	}, [loading, reachable]);

	// Whether the cover is on screen right now, read by a swap to decide
	// whether it has to fade in first or is already there.
	const covered = useRef(true);
	useLayoutEffect(() => {
		covered.current = loaderShown || !reachable;
	});

	const [settingsByKeyboard, setSettingsByKeyboard] = useState(false);
	const [showMiniMap, setShowMiniMap] = useState(true);
	const [showControls, setShowControls] = useState(true);
	const [snapToGrid, setSnapToGrid] = useState(false);
	const [connectorArrow, setConnectorArrow] = useState<ConnectorArrow>(DEFAULT_CONNECTOR_ARROW);
	const {
		background,
		tableStyle,
		schemaGrouping,
		schemaListOpen,
		schemaListWidth,
		edgeLine,
		edgeDash,
		edgeLabels,
		autoSave,
		autoValidate: validateWanted,
		problemsShown,
		toolbarHides,
		sqlPositions,
		aiTidy,
	} = useCanvasPreferences();
	const listChosen = schemaGrouping === "list";

	// A backend that cannot validate turns the checks off for this visit only,
	// so the switch is still on when it comes back.
	const [validateStopped, setValidateStopped] = useState(false);
	const autoValidate = validateWanted && !validateStopped;

	const [schemaId, setSchemaId] = useState(schema.id);
	const [name, setName] = useState(schema.name);
	const [access, setAccess] = useState<Access>(schema.access);
	// A schema shared to be looked at. The canvas still pans and zooms, and
	// the SQL can still be read off it, but nothing drawn on it would be kept.
	const readOnly = access === "viewer";
	// The canvas that stands in while there is nothing to show has the
	// placeholder for a name. Saving it as it is would store a schema called
	// that, so it asks for a name on its first save instead and is never
	// saved on its own.
	const unnamed = schemaId === "" && name === EMPTY_SCHEMA.name;
	const stopAutoValidate = useCallback(() => setValidateStopped(true), []);
	const saved = useCallback((id: string) => {
		forgetBrowserNotes(id);
		setSchemaId(id);
	}, []);

	const sync = useSchemaSync({
		schemaId,
		name,
		nodes,
		edges,
		autoSave: autoSave && !unnamed && !readOnly,
		autoValidate,
		includePositions: sqlPositions,
		onSaved: saved,
		onValidateUnavailable: stopAutoValidate,
	});

	/**
	 * Switching it on runs one check straight away, so the answer is either the
	 * marks appearing or the reason they cannot. A backend that has no
	 * validation to give puts the switch back rather than leaving it promising
	 * marks that never arrive.
	 */
	// Both take a new identity with every change to the diagram, a drag
	// included, so the settings and the toolbar reach them through a ref and
	// are handed functions that stay the same.
	const latest = useRef(sync);

	useEffect(() => {
		latest.current = sync;
	});

	const changeAutoValidate = useCallback((next: boolean) => {
		setCanvasPreference("autoValidate", next);
		setValidateStopped(false);
		if (next) void latest.current.validate();
		else latest.current.dismissDiagnostics();
	}, []);

	const queryClient = useQueryClient();

	// Work done while the backend was away is written up rather than thrown
	// over for whatever the backend holds. An untouched canvas gives way to
	// the stored schema.
	const [creating, setCreating] = useState(askForSchema);

	// The drawing goes to the dialog as it stands, and the dialog saves it
	// under whatever name is typed.
	const [naming, setNaming] = useState<SchemaDraft>();
	const askName = useCallback(() => {
		const draft = latest.current.draft();
		if (!draft) return;

		setNaming(draft);
		setCreating(true);
	}, []);

	const reconnected = useCallback(async () => {
		const { isDirty, save } = latest.current;

		if (isDirty()) {
			if (unnamed) askName();
			else await save(true);
			return;
		}

		if (!schemaId) {
			await queryClient.invalidateQueries({ queryKey: schemaKeys.latest() });
		}
	}, [schemaId, unnamed, askName, queryClient]);

	// Work on the current schema is written up before the canvas moves on to
	// the new one. The route keys the canvas on the schema id, so handing the
	// new schema to the latest query is what opens it.
	const openCreate = useCallback(() => setCreating(true), []);
	const created = useCallback(
		async (next: Schema) => {
			const { isDirty, save } = latest.current;
			if (isDirty()) await save(true);

			queryClient.setQueryData<Latest>(schemaKeys.latest(), { schema: next, reachable: true });
		},
		[queryClient],
	);

	// Dropping the schema on the canvas leaves the latest query to pick the
	// next one, or to find nothing and offer a new schema again.
	const { mutateAsync: remove } = useDeleteSchema();
	const deleteSchema = useCallback(
		async (id: string) => {
			try {
				await remove(id);
				notify.success({ title: "Deleted" });
				if (id === schemaId) {
					await queryClient.invalidateQueries({ queryKey: schemaKeys.latest() });
				}
			} catch (error) {
				notify.error({
					title: "Could not delete schema",
					description: error instanceof Error ? error.message : "Something went wrong",
				});
			}
		},
		[remove, schemaId, queryClient],
	);

	const openSchema = useCallback(
		async (id: string) => {
			try {
				await created(await queryClient.fetchQuery(schemaQueries.detail(id)));
			} catch (error) {
				notify.error({
					title: "Could not open schema",
					description: error instanceof Error ? error.message : "Something went wrong",
				});
			}
		},
		[queryClient, created],
	);

	const changeNote = useCallback(
		(nodeId: string, change: Partial<NoteNodeData>, position?: XYPosition) =>
			setNodes((current) =>
				current.map((node) =>
					node.id === nodeId && isNoteNode(node)
						? {
								...node,
								position: position ?? node.position,
								data: { ...node.data, ...change },
							}
						: node,
				),
			),
		[setNodes],
	);

	const pickedNotes = useMemo(
		() => (readOnly ? [] : nodes.filter(isNoteNode).filter((note) => note.selected)),
		[nodes, readOnly],
	);
	const picked = useRef(pickedNotes);

	useEffect(() => {
		picked.current = pickedNotes;
	});

	const changePicked = useCallback(
		(change: Partial<NoteNodeData>) => {
			const ids = new Set(picked.current.map((note) => note.id));

			setNodes((current) =>
				current.map((node) =>
					ids.has(node.id) && isNoteNode(node)
						? { ...node, data: { ...node.data, ...change } }
						: node,
				),
			);
		},
		[setNodes],
	);
	const layerPicked = useCallback(
		(to: Layer) =>
			setNodes((current) => relayer(current, new Set(picked.current.map((note) => note.id)), to)),
		[setNodes],
	);
	const duplicatePicked = useCallback(
		() =>
			setNodes((current) => [
				...current.map((node) => (node.selected ? { ...node, selected: false } : node)),
				...picked.current.map(copyOfNote),
			]),
		[setNodes],
	);
	const removePicked = useCallback(() => {
		const ids = new Set(picked.current.map((note) => note.id));

		setNodes((current) => current.filter((node) => !ids.has(node.id)));
	}, [setNodes]);

	// A new note is written the way the last one picked was, so a run of
	// them match without setting each one up.
	const lastLook = useRef<NoteNodeData | undefined>(undefined);

	useEffect(() => {
		if (pickedNotes[0]) lastLook.current = pickedNotes[0].data;
	}, [pickedNotes]);

	const addNote = useCallback(
		(at: { x: number; y: number }) =>
			setNodes((current) => [
				...current.map((node) => (node.selected ? { ...node, selected: false } : node)),
				newNote(screenToFlowPosition(at), lastLook.current),
			]),
		[setNodes, screenToFlowPosition],
	);

	const edgeStyle = useMemo(
		() => ({ line: edgeLine, dash: edgeDash, labels: edgeLabels }),
		[edgeLine, edgeDash, edgeLabels],
	);

	// The tab on the box names the schema itself, which the backend stores once
	// for the whole diagram rather than per table.
	const actions = useMemo(
		() => ({
			addColumn,
			copyTable,
			removeTable,
			removeColumn,
			renameSchema: setName,
			changeNote,
			removeNote: removeTable,
			readOnly,
		}),
		[addColumn, copyTable, removeTable, removeColumn, changeNote, readOnly],
	);

	// The boxes go in front of the tables in the array and behind them on screen,
	// and are left out of the graph state so nothing else has to know they exist.
	// What the editor can complete: every table by name with its columns.
	const tablesForCompletion = useMemo(
		() =>
			Object.fromEntries(
				nodes
					.filter(isTableNode)
					.map((node) => [node.data.name, node.data.columns.map((column) => column.name)]),
			),
		[nodes],
	);

	const drawn = useMemo(
		() => (listChosen ? nodes : [...boxesFor(nodes, name), ...nodes]),
		[listChosen, nodes, name],
	);

	/**
	 * React Flow measures the boxes and reports the size back, and there is
	 * nothing to apply it to: they are worked out from the tables rather than
	 * held in state. Passing one on still returns a new array, which rebuilds
	 * the boxes, which are measured again on the next frame. That ran about
	 * sixty times a second and kept resetting the auto-save timer, so a change
	 * to a table was never saved.
	 */
	// Where each table being dragged is headed, and the frame loop that walks
	// it there. Pointer events land whenever the device sends them, which on a
	// trackpad is anything but evenly, and a table moved on each one judders.
	// Moved once a frame, part of the way to the pointer, it glides instead,
	// a frame or two behind the hand.
	const dragTargets = useRef(new Map<string, { x: number; y: number }>());
	const glide = useRef<number | null>(null);

	const stopGlide = useCallback(() => {
		if (glide.current !== null) cancelAnimationFrame(glide.current);
		glide.current = null;
		dragTargets.current.clear();
	}, []);

	const glideStep = useCallback(
		function step() {
			glide.current = null;
			const moves: NodeChange<ErdNode>[] = [];
			const placed = getNodes();

			for (const [id, target] of dragTargets.current) {
				const node = placed.find((item) => item.id === id);
				if (!node) {
					dragTargets.current.delete(id);
					continue;
				}

				const dx = target.x - node.position.x;
				const dy = target.y - node.position.y;
				const arrived = Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5;
				const position = arrived
					? target
					: { x: node.position.x + dx * GLIDE_SHARE, y: node.position.y + dy * GLIDE_SHARE };

				moves.push({ type: "position", id, position, dragging: true });
				if (arrived) dragTargets.current.delete(id);
			}

			if (moves.length > 0) onNodesChange(moves);
			if (dragTargets.current.size > 0) glide.current = requestAnimationFrame(step);
		},
		[getNodes, onNodesChange],
	);

	useEffect(() => stopGlide, [stopGlide]);

	const changeNodes = useCallback(
		(changes: NodeChange<ErdNode>[]) => {
			const theirs = changes.filter((change) => !("id" in change) || !isSchemaBoxId(change.id));
			if (theirs.length === 0) return;

			const rest: NodeChange<ErdNode>[] = [];

			for (const change of theirs) {
				if (change.type === "position" && change.dragging && change.position) {
					dragTargets.current.set(change.id, change.position);
					continue;
				}

				// The drop carries the final place, so the glide ends and the
				// table lands exactly where the hand let go.
				if (change.type === "position" && change.dragging === false) stopGlide();

				rest.push(change);
			}

			if (rest.length > 0) onNodesChange(rest);
			if (dragTargets.current.size > 0 && glide.current === null) {
				glide.current = requestAnimationFrame(glideStep);
			}
		},
		[onNodesChange, glideStep, stopGlide],
	);

	const clickNode = useCallback(
		// A table too small to read is brought up to the eye. A line of text
		// would fill the window that way, and is left at the size it is.
		(_: React.MouseEvent, node: ErdNode) => {
			if (isTableNode(node)) void bringCloser(node.id);
		},
		[bringCloser],
	);

	// The menu opens after the click, so where the click landed has to be kept
	// for the item that drops a table there.
	const clickPoint = useRef({ x: 0, y: 0 });

	// Where a pasted table goes. A keystroke carries no position of its own, so
	// the pointer is followed and its last resting place is used instead.
	const pointer = useRef<{ x: number; y: number } | null>(null);

	// Both leave the browser's own copy and paste alone unless a table was
	// involved, so text on the page still copies with nothing selected.
	useHotkey(
		HOTKEYS.copy,
		(event) => {
			if (busyElsewhere(event.target)) return;

			const copied = copySelection();
			if (copied === 0) return;

			event.preventDefault();
			notify.success({
				title: "Copied",
				description: `${tables(copied)} ready to paste.`,
			});
		},
		{ preventDefault: false, stopPropagation: false },
	);

	useHotkey(
		HOTKEYS.paste,
		(event) => {
			if (busyElsewhere(event.target)) return;

			const at = pointer.current ?? {
				x: window.innerWidth / 2,
				y: window.innerHeight / 2,
			};

			if (pasteTable(screenToFlowPosition(at)) > 0) event.preventDefault();
		},
		{ preventDefault: false, stopPropagation: false },
	);

	const saveNow = useCallback(() => {
		if (readOnly) return;
		if (unnamed) askName();
		else void latest.current.save();
	}, [readOnly, unnamed, askName]);

	useHotkey(HOTKEYS.save, () => saveNow(), {
		enabled: !sync.busy && !readOnly,
		ignoreInputs: true,
	});

	const addNoteAtClick = useCallback(() => addNote(clickPoint.current), [addNote]);
	const addNoteAtCentre = useCallback(
		() => addNote({ x: window.innerWidth / 2, y: window.innerHeight / 2 }),
		[addNote],
	);

	const addTableAtClick = useCallback(() => {
		addTable(screenToFlowPosition(clickPoint.current));
	}, [addTable, screenToFlowPosition]);

	// Pasting reads the tables as they are now, which hands it a new function
	// with every change to them. The menu gets one that stays put instead.
	const paste = useRef(pasteTable);

	useEffect(() => {
		paste.current = pasteTable;
	});

	const pasteTableAtClick = useCallback(() => {
		paste.current(screenToFlowPosition(clickPoint.current));
	}, [screenToFlowPosition]);

	const fitAll = useCallback(() => void fitView({ duration: 300 }), [fitView]);

	const trackPointer = useCallback((event: React.PointerEvent) => {
		pointer.current = { x: event.clientX, y: event.clientY };
	}, []);

	const trackPress = useCallback((event: React.MouseEvent) => {
		if (event.button === 2) {
			pressed.current = { x: event.clientX, y: event.clientY };
		}
	}, []);

	// The right button both moves the canvas and opens the menu, so the menu has
	// to wait until the button comes up to know which of the two it was. Linux
	// and Windows ask for the menu at opposite ends of the press, which is why
	// both ends are handled: a press still held is kept back and sent on again if
	// it comes up where it went down, and one already let go is read from how far
	// it travelled.
	const pressed = useRef<{ x: number; y: number } | null>(null);
	const sendingOn = useRef(false);

	const holdMenu = useCallback((event: React.MouseEvent) => {
		clickPoint.current = { x: event.clientX, y: event.clientY };

		if (sendingOn.current) return;

		const from = pressed.current;
		const { clientX: x, clientY: y } = event;
		const slipped = from && Math.hypot(from.x - x, from.y - y) > SLIP;

		if (!slipped && !(event.buttons & 2)) return;

		event.preventDefault();
		event.stopPropagation();

		if (slipped) return;

		const target = event.target as Element;
		// Pointer events rather than mouse ones. React Flow's pan reaches the
		// window first and stops the mouse release dead, so a listener waiting on
		// one is never called.
		const release = (up: PointerEvent) => {
			if (up.button !== 2) return;

			document.removeEventListener("pointerup", release, true);

			if (Math.hypot(up.clientX - x, up.clientY - y) > SLIP) return;

			sendingOn.current = true;
			target.dispatchEvent(
				new MouseEvent("contextmenu", {
					bubbles: true,
					cancelable: true,
					clientX: x,
					clientY: y,
					button: 2,
				}),
			);
			sendingOn.current = false;
		};

		document.addEventListener("pointerup", release, true);
	}, []);

	const { diagnostics, checked } = sync;
	const generate = useCallback(() => void latest.current.generate(), []);
	const prefetchSql = useCallback(() => latest.current.prefetch(), []);
	const exportSql = useCallback(() => void latest.current.generate({ download: true }), []);
	const exportJson = useCallback(() => void latest.current.exportJson(), []);

	// Both pictures come off the drawn canvas, which has to exist by the time
	// the menu does, so the lookup by id is enough.
	const capture = useCallback(async () => {
		const flow = document.getElementById(TOUR.canvas);
		if (!flow) throw new Error("The canvas has not drawn yet.");

		return diagramSvg(
			flow,
			getNodesBounds(getNodes().filter((node) => node.type !== "schema")),
			getZoom(),
		);
	}, [getNodes, getNodesBounds, getZoom]);

	const exportSvg = useCallback(async () => {
		try {
			downloadText(`${fileSlug(name)}.svg`, await capture(), "image/svg+xml");
		} catch (error) {
			notify.error({
				title: "Could not export the diagram",
				description: error instanceof Error ? error.message : "Something went wrong",
			});
		}
	}, [capture, name]);

	const exportHtml = useCallback(async () => {
		try {
			const page = diagramHtml({
				name,
				nodes: getNodes(),
				edges,
				svg: await capture(),
			});

			downloadText(`${fileSlug(name)}.html`, page, "text/html");
		} catch (error) {
			notify.error({
				title: "Could not export the page",
				description: error instanceof Error ? error.message : "Something went wrong",
			});
		}
	}, [capture, name, getNodes, edges]);
	const regenerate = useCallback(
		(options: GenerateOptions) => void latest.current.generate(options),
		[],
	);

	// A file opens as a new diagram rather than over the stored one, so the
	// first save writes a schema of its own and leaves the old one as it was.
	// Puts another diagram on the canvas in place, so the list and the rest of
	// the page stay where they are. A stored one is taken as already saved; a
	// file just opened is not, so the first save writes it up as a new schema.
	// A schema opens where it was left, at the same zoom and place, and only
	// one never seen before is fitted to the window. Every pan or zoom that
	// ends is what gets remembered.
	const frame = useCallback(
		(id: string) => {
			const saved = savedViewport(id);
			return saved ? setViewport(saved) : fitView();
		},
		[setViewport, fitView],
	);
	const rememberView = useCallback(
		(_event: unknown, viewport: Viewport) => rememberViewport(schemaId, viewport),
		[schemaId],
	);

	// Whether the loader is coming back over a canvas that is already showing,
	// which it fades in over rather than landing on in one frame.
	const [switching, setSwitching] = useState(false);
	// Counted up on every swap, so the list down the side can fade the old
	// tables out and the new ones in together instead of a table at a time.
	const [swaps, setSwaps] = useState(0);

	const history = useGraphHistory({ nodes, edges, setNodes, setEdges, epoch: swaps });

	// The browser's own undo reaches back into the last field that was typed
	// in, even with the focus on the canvas, so the key is always taken here.
	const undoKey = (run: () => boolean) => (event: KeyboardEvent) => {
		if (readOnly || busyElsewhere(event.target)) return;

		event.preventDefault();
		run();
	};
	const leaveToPage = { preventDefault: false, stopPropagation: false };

	useHotkey(HOTKEYS.undo, undoKey(history.undo), leaveToPage);
	useHotkey(HOTKEYS.redo, undoKey(history.redo), leaveToPage);
	useHotkey(HOTKEYS.redoToo, undoKey(history.redo), leaveToPage);
	useHotkey(HOTKEYS.redoVim, undoKey(history.redo), leaveToPage);

	// Whose browser this is, so the schema on the canvas is remembered for
	// them and not for whoever signs in next. Keyed on both, since the account
	// answers after the first schema is already up.
	const { data: me } = useQuery(accountQueries.me());
	const userId = me?.id ?? "";

	useEffect(() => {
		rememberSchema(userId, schemaId);
	}, [userId, schemaId]);

	const show = useCallback(
		(next: { id: string; name: string; access: Access }, picture: ErdDiagram) => {
			// The loader fades in first and the tables are swapped only once it is
			// opaque, so the old ones are not seen jumping into the new ones. The
			// new tables have no size until they have been drawn once, and fitting
			// before that frames nothing, so the fit waits two frames and the
			// cover lifts once it has run.
			setSwitching(!covered.current);
			setLoaderShown(true);
			setLoading("covering");

			window.setTimeout(() => {
				setArriving(false);
				setSchemaId(next.id);
				setName(next.name);
				setAccess(next.access);
				setSwaps((count) => count + 1);
				setNodes(withBrowserNotes(picture.nodes, next.id));
				setEdges(picture.edges);
				if (next.id) latest.current.loaded(next.name, picture.nodes, picture.edges);

				requestAnimationFrame(() => {
					requestAnimationFrame(() => {
						void frame(next.id).then(() => setLoading("glass"));
					});
				});
			}, VEIL_IN);
		},
		[setNodes, setEdges, frame],
	);

	const shown = useRef(schema.id);

	// A schema that has arrived but is not yet on the canvas: the list keeps
	// showing its shape through the swap rather than the placeholder name.
	const [arriving, setArriving] = useState(false);

	// Before paint, so a schema arriving behind the waiting cover is never seen
	// through a frame of bare canvas.
	useLayoutEffect(() => {
		if (shown.current === schema.id) return;

		shown.current = schema.id;
		setArriving(true);
		show(schema, diagram);
	}, [schema, diagram, show]);

	// Deleting the last schema leaves nothing to show and brings the offer
	// back, the same one a fresh account gets.
	const [askedBefore, setAskedBefore] = useState(askForSchema);
	if (askForSchema !== askedBefore) {
		setAskedBefore(askForSchema);
		if (askForSchema) setCreating(true);
	}

	const importFile = useCallback(
		async (content: string, format: ImportFormat, named?: string) => {
			const read = await latest.current.importFile(content, format);
			if (read) show({ id: "", name: named ?? read.name, access: "owner" }, toDiagram(read));
		},
		[show],
	);

	const desktop = useDesktop();
	const [asking, setAsking] = useState(false);
	const askAi = useCallback(() => setAsking((open) => !open), []);
	const onCanvas = useRef({ nodes, edges });

	useEffect(() => {
		onCanvas.current = { nodes, edges };
	});

	const outlineForAi = useCallback(
		() => outline(onCanvas.current.nodes, onCanvas.current.edges),
		[],
	);
	const drawing = useRef<{ run: number; anchor: XYPosition; queue: Promise<void> }>(undefined);
	const tidyAfterAi = useRef(aiTidy);

	useEffect(() => {
		tidyAfterAi.current = aiTidy;
	}, [aiTidy]);

	// Called again and again while the AI writes, each time with a longer
	// script. The calls are queued so a slow answer cannot land after a newer
	// one, and they share one anchor so the tables keep to one block.
	const drawnByAi = useCallback(
		(sql: string, run: number, done: boolean) => {
			if (drawing.current?.run !== run) {
				drawing.current = {
					run,
					anchor: anchorFor(onCanvas.current.nodes),
					queue: Promise.resolve(),
				};
			}

			const { anchor } = drawing.current;

			drawing.current.queue = drawing.current.queue.then(async () => {
				// A request only to tidy up comes back with no tables at all,
				// and the importer turns an empty script away.
				const read = /\bcreate\s+table\b/i.test(sql)
					? await importSchema({
							data: { content: sql, format: "SQL", includePositions: true },
						}).catch(() => undefined)
					: undefined;

				let next = read
					? addDiagram(
							onCanvas.current.nodes,
							onCanvas.current.edges,
							toDiagram(read.draft),
							anchor,
						)
					: onCanvas.current;

				// Only once the script is whole, so the tables are not
				// reshuffled each time another one lands.
				if (done && (tidyAfterAi.current || /^\s*--\s*@arrange\b/im.test(sql))) {
					next = {
						nodes: carryNotes(next.nodes, arrange(next.nodes, next.edges)),
						edges: next.edges,
					};
				}

				const notes = done ? notesIn(sql, next.nodes) : [];

				if (notes.length > 0) next = { nodes: [...next.nodes, ...notes], edges: next.edges };

				if (next === onCanvas.current) return;

				onCanvas.current = next;
				setNodes(next.nodes);
				setEdges(next.edges);

				// The new tables have no size until they are drawn once, and
				// fitting before that would frame only the old ones.
				requestAnimationFrame(() => {
					requestAnimationFrame(() => void fitView({ duration: 300 }));
				});
			});
		},
		[setNodes, setEdges, fitView],
	);

	// Held back on a fresh load until the loader is gone, since coming in
	// while the page is still busy loading it arrives in a jump.
	const shownProblems = useMemo(
		() => keepShownByElement(sync.problems, problemsShown),
		[sync.problems, problemsShown],
	);
	const problemsMenu = useMemo(
		() =>
			autoValidate && loading === "gone"
				? {
						diagnostics,
						checked,
						shown: problemsShown,
						onShownChange: setProblemsShown,
					}
				: undefined,
		[autoValidate, loading, diagnostics, checked, problemsShown],
	);

	const addTableAtCentre = useCallback(() => {
		addTable(
			screenToFlowPosition({
				x: window.innerWidth / 2,
				y: window.innerHeight / 2,
			}),
		);
	}, [addTable, screenToFlowPosition]);

	// Only a keyboard reader gets focus handed back when the dialog closes. A
	// pointer never asked for it, and the bar under it reads that focus as a
	// reason to come up with its tooltip open.
	const openSettings = useCallback((open: boolean, byKeyboard = false) => {
		if (open) setSettingsByKeyboard(byKeyboard);
		setSettingsOpen(open);
	}, []);

	// The list's open state and width come from local storage, so the server
	// paints the graph alone and the list joins it once the browser is in.
	const flow = (
		<ReactFlow
			id={TOUR.canvas}
			nodes={drawn}
			edges={edges}
			nodeTypes={nodeTypes}
			edgeTypes={edgeTypes}
			onNodesChange={changeNodes}
			onNodeClick={clickNode}
			onEdgesChange={onEdgesChange}
			onConnect={onConnect}
			colorMode={theme}
			onInit={() => void frame(schemaId).then(() => setLoading("glass"))}
			onMoveEnd={rememberView}
			deleteKeyCode={readOnly ? null : DELETE_KEYS}
			nodesDraggable={!readOnly}
			nodesConnectable={!readOnly}
			snapToGrid={snapToGrid}
			// Waiting a pixel before the drag starts costs the table the ground
			// the pointer covered getting there, which it then trails by for the
			// rest of the drag.
			nodeDragThreshold={0}
			snapGrid={SNAP_GRID}
			// The wheel scrolls the diagram the way a wheel scrolls anything
			// else, and ctrl with it zooms.
			panOnScroll
			panOnDrag={PAN_BUTTONS}
			selectionOnDrag
			minZoom={0.5}
			maxZoom={3}
			defaultEdgeOptions={EDGE_DEFAULTS}
			connectionLineComponent={ConnectionLine}
			connectionRadius={40}
			// The arrow a drag is aimed at is a source handle sitting just outside
			// the row, and the target handle is on the row's edge behind it. A drop
			// on the arrow finds the arrow closest, which strict mode refuses as
			// source to source. Both carry the same id, so either makes the same
			// edge.
			connectionMode={ConnectionMode.Loose}
			proOptions={{ hideAttribution: true }}
			className="bg-background"
		>
			{background !== "none" && (
				<Background
					gap={16}
					variant={background}
					// The pattern only. The rect that carries it is the size of the
					// canvas, and a stroke on that is a line drawn around the whole
					// thing.
					className="opacity-50 [&>pattern]:stroke-muted-foreground"
					color="inherit"
				/>
			)}
			{showMiniMap && (
				<MiniMap
					pannable
					zoomable
					// A click carries the canvas over to that spot with an ease,
					// where dragging the map keeps it on the pointer.
					onClick={(_, position) =>
						void setCenter(position.x, position.y, {
							zoom: getZoom(),
							duration: 300,
						})
					}
					bgColor="var(--card)"
					nodeColor={miniMapNodeColor}
					maskColor="color-mix(in oklch, var(--background) 70%, transparent)"
					className="rounded-md border border-border"
				/>
			)}
		</ReactFlow>
	);

	// The list's open state and width come from local storage, so the server
	// paints the graph alone and the list joins it once the browser is in.
	const graph = (
		<FlowProvider value={flow}>
			{/* The tables read the style off this attribute rather than being
          handed it one by one. */}
			<div className="group/canvas relative h-full w-full" data-table-style={tableStyle}>
				<GraphMenu
					copied={clipboard ? clipboard.nodes.length : null}
					busy={sync.busy}
					readOnly={readOnly}
					onPointerMove={trackPointer}
					onMouseDownCapture={trackPress}
					onContextMenuCapture={holdMenu}
					onAddTable={addTableAtClick}
					onAddNote={addNoteAtClick}
					onPaste={pasteTableAtClick}
					onUndo={history.canUndo ? history.undo : undefined}
					onRedo={history.canRedo ? history.redo : undefined}
					onSave={saveNow}
					onFit={fitAll}
				/>

				{(loaderShown || !reachable) && (
					<CanvasSkeleton
						aria-hidden={reachable}
						phase={reachable ? loading : "covering"}
						entering={switching}
						waiting={!reachable}
						slow={slow}
						onRetry={onRetry}
						className="absolute inset-0 z-10"
					/>
				)}

				{/* Flush with the edge, since the bar keeps the gap itself and
            needs the wrapper out of the way to slide past it. The wrapper
            keeps the size of the bar while it is down, so it stops taking
            the pointer and leaves the canvas under it clickable. */}
				{desktop && (
					<AiPrompt
						open={asking}
						onOpenChange={setAsking}
						desktop={desktop}
						current={outlineForAi}
						onDrawn={drawnByAi}
					/>
				)}

				<div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center">
					<SchemaToolbar
						generating={sync.generating}
						onAddTable={addTableAtCentre}
						onAddNote={addNoteAtCentre}
						onGenerate={generate}
						onPrefetchSql={prefetchSql}
						onExportSql={exportSql}
						onExportJson={exportJson}
						onExportSvg={() => void exportSvg()}
						onExportHtml={() => void exportHtml()}
						onImport={importFile}
						onNewSchema={openCreate}
						onAskAi={desktop && !readOnly ? askAi : undefined}
						settingsOpen={settingsOpen}
						onSettingsOpenChange={openSettings}
						raised={tour.active}
						hides={toolbarHides}
						readOnly={readOnly}
						diagnostics={problemsMenu}
					/>
				</div>

				{pickedNotes.length > 0 && (
					<div className="absolute top-16 left-3.75 z-20">
						<NotePanel
							note={pickedNotes[0].data}
							onChange={changePicked}
							onLayer={layerPicked}
							onDuplicate={duplicatePicked}
							onRemove={removePicked}
						/>
					</div>
				)}

				{/* Under the SQL panel, which slides in over this corner. */}
				{schemaId && reachable && (
					<div className="absolute top-3.75 right-3.75 z-20">
						<SchemaAccess access={access} schemaId={schemaId} schemaName={name} />
					</div>
				)}
			</div>
		</FlowProvider>
	);

	return (
		<ProblemsProvider value={shownProblems}>
			<ConnectorArrowProvider value={connectorArrow}>
				<EdgeLineProvider value={edgeStyle}>
					<GraphActionsProvider value={actions}>
						<div className="relative flex h-full w-full overflow-hidden">
							<GeneratedSqlPanel
								result={sync.generated}
								generating={sync.generating}
								tables={tablesForCompletion}
								onClose={sync.closeGenerated}
								onOptionsChange={regenerate}
							/>
							<ClientOnly
								fallback={
									<>
										<div className="h-full w-full">{graph}</div>
										<SidebarButtonSkeleton />
										{showControls && (
											<div className="absolute bottom-3.75 left-3.75 z-20">
												<CanvasControls />
											</div>
										)}
									</>
								}
							>
								<SchemaSidebar
									name={name}
									nodes={nodes}
									swap={swaps}
									active={listChosen}
									open={schemaListOpen}
									onOpenChange={(open) => setCanvasPreference("schemaListOpen", open)}
									width={schemaListWidth}
									onWidthChange={(width) => setCanvasPreference("schemaListWidth", width)}
									corner={showControls && <CanvasControls />}
									schemaId={schemaId}
									waiting={!reachable || arriving}
									onOpenSchema={openSchema}
									onNewSchema={openCreate}
									onDeleteSchema={(id) => void deleteSchema(id)}
								>
									{graph}
								</SchemaSidebar>
							</ClientOnly>
						</div>

						<CanvasSettings
							open={settingsOpen}
							onOpenChange={setSettingsOpen}
							returnFocus={settingsByKeyboard}
							showMiniMap={showMiniMap}
							onShowMiniMapChange={setShowMiniMap}
							showControls={showControls}
							onShowControlsChange={setShowControls}
							toolbarHides={toolbarHides}
							onToolbarHidesChange={setToolbarHides}
							background={background}
							onBackgroundChange={setBackground}
							tableStyle={tableStyle}
							onTableStyleChange={setTableStyle}
							schemaGrouping={schemaGrouping}
							onSchemaGroupingChange={setSchemaGrouping}
							snapToGrid={snapToGrid}
							onSnapToGridChange={setSnapToGrid}
							autoSave={autoSave}
							onAutoSaveChange={setAutoSave}
							autoValidate={autoValidate}
							onAutoValidateChange={changeAutoValidate}
							connectorArrow={connectorArrow}
							onConnectorArrowChange={setConnectorArrow}
							edgeLine={edgeLine}
							onEdgeLineChange={setEdgeLine}
							edgeLabels={edgeLabels}
							onEdgeLabelsChange={setEdgeLabels}
							edgeDash={edgeDash}
							onEdgeDashChange={setEdgeDash}
						/>

						<CreateSchemaDialog
							open={creating && !held}
							onOpenChange={(open) => {
								setCreating(open);
								if (!open) setNaming(undefined);
							}}
							onCreated={(next) => void created(next)}
							draft={naming}
						/>
						<CanvasTour held={creating || held} />
						<BackendWatch onReconnect={reconnected} />
					</GraphActionsProvider>
				</EdgeLineProvider>
			</ConnectorArrowProvider>
		</ProblemsProvider>
	);
}

export type ErdCanvasProps = {
	diagram: ErdDiagram;
	/** Identity and name of the stored schema the diagram came from, and what this person may do with it. */
	schema: { id: string; name: string; access: Access };
	/** Opens on the create dialog, for someone who has no schema yet. */
	askForSchema?: boolean;
	/** False while the backend has not answered, which keeps the cover on and says why. */
	reachable?: boolean;
	/** Asks the backend again, offered on the cover once the wait has gone on too long. */
	onRetry?: () => void;
	/** Something else has the screen first, so the dialog and the tour wait. */
	held?: boolean;
};

export function ErdCanvas({
	diagram,
	schema,
	askForSchema,
	reachable,
	onRetry,
	held,
}: ErdCanvasProps) {
	const { schemaGrouping, schemaListOpen } = useCanvasPreferences();

	// Three of the stops are on the list, and a list that is folded away would
	// have them passed over. The wait is the fold animation, and the list goes
	// back the way it was found once the tour is over.
	const showList = useCallback(async () => {
		if (schemaGrouping !== "list" || schemaListOpen) return undefined;

		setCanvasPreference("schemaListOpen", true);
		await new Promise((resolve) => setTimeout(resolve, 500));

		return () => setCanvasPreference("schemaListOpen", false);
	}, [schemaGrouping, schemaListOpen]);

	return (
		<ReactFlowProvider>
			<TourProvider storageKey="erd-tour" prepare={showList}>
				<Canvas
					diagram={diagram}
					schema={schema}
					askForSchema={askForSchema}
					reachable={reachable}
					onRetry={onRetry}
					held={held}
				/>
			</TourProvider>
		</ReactFlowProvider>
	);
}
