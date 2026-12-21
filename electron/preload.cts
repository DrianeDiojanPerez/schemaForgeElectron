import { contextBridge, ipcRenderer } from "electron";
import type { IpcRendererEvent } from "electron";

import type { AiRequest, DesktopBridge } from "./bridge.js";

const bridge: DesktopBridge = {
	ai: {
		status: () => ipcRenderer.invoke("ai:status"),
		generate: (request: AiRequest, onText) => {
			const listener = (_event: IpcRendererEvent, sql: string) => onText(sql);

			ipcRenderer.on("ai:text", listener);

			return ipcRenderer
				.invoke("ai:generate", request)
				.finally(() => ipcRenderer.removeListener("ai:text", listener));
		},
		cancel: () => ipcRenderer.send("ai:cancel"),
	},
};

contextBridge.exposeInMainWorld("schemaforgeDesktop", bridge);
