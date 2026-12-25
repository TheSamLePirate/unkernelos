// unkernelOS: previews on an address of their own (src/core/site.ts, PREVIEW_ORIGIN).
// The desktop keeps this page in a hidden frame. The service worker and the pages of the
// previews can only reach pages of this address; it passes what they ask on to the desktop,
// which runs the machine, and gives the desktop nothing else to trust: any preview could
// speak in its place, and all it can ask for is a port of the guest.
"use strict";
addEventListener("message", (e) => {
	const [link, sockets] = e.ports;
	if (e.source !== parent || e.data?.t !== "kw-bridge" || !link || !sockets) return;
	const { vmId } = e.data;
	const base = new URL("../", location.href).pathname;

	navigator.serviceWorker.addEventListener("message", (m) => {
		if (m.data?.t === "kw-vm-fetch" && m.data.vmId === vmId && m.ports[0]) link.postMessage(m.data, [m.ports[0]]);
	});
	navigator.serviceWorker.startMessages();

	// The previews' WebSockets (vm-ws.js) speak on this channel, and know by the lock that it is held.
	const chan = new BroadcastChannel(`kw-vm-${vmId}`);
	chan.onmessage = (m) => sockets.postMessage(m.data);
	sockets.onmessage = (m) => chan.postMessage(m.data);
	navigator.locks?.request(`kw-vm-${vmId}`, () => new Promise(() => {})).catch(() => {});

	link.onmessage = (m) => {
		// A project is gone: so is what its app kept.
		if (m.data?.t !== "forget") return;
		for (const k of Object.keys(localStorage)) if (k.startsWith(`kw-app:${m.data.port}:`)) localStorage.removeItem(k);
	};

	(async () => {
		const reg = await navigator.serviceWorker.register(`${base}vm-sw.js`, { scope: `${base}vm/`, updateViaCache: "none" });
		const worker = reg.active ?? reg.installing ?? reg.waiting;
		while (worker.state !== "activated") {
			if (worker.state === "redundant") throw new Error("Service worker failed to activate");
			await new Promise((r) => worker.addEventListener("statechange", r, { once: true }));
		}
		link.postMessage({ t: "ready" });
	})().catch((err) => link.postMessage({ t: "failed", message: String(err) }));
}, { once: false });
