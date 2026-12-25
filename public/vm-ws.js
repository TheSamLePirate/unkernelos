// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Pooya Parsa <pooya@pi0.io>
// WebSockets for the guest preview. The service worker (vm-sw.js) puts
// <script src="/vm-ws.js" data-kw-vm data-kw-port> into each HTML document
// it relays, right after the doctype, because a WebSocket never reaches a
// service worker. This replaces window.WebSocket with a class of the same
// API whose connections to the guest (ws://localhost:<port>, this origin's
// /vm/<vmId>/<port>/…, or a root-relative URL: the document's own port)
// run through the page that owns the kernel: over the BroadcastChannel
// "kw-vm-<vmId>", where preview.ts opens them with websocketOver()
// (js/core/ws.ts) on the guest's loopback. Other URLs get the browser's
// own WebSocket.
//
// Messages (`id` is the socket's, random):
//   here -> page: ws-open {id, port, path, protocols}, ws-send {id, data},
//                 ws-ack {id} (a message was delivered: one more credit), ws-close {id, code, reason}
//   page -> here: ws-accept {id}, ws-opened {id, protocol}, ws-msg {id, data},
//                 ws-sent {id, n} (bytes written to the guest), ws-closed {id, code, reason, wasClean},
//                 ws-error {id, message} (the connection failed: error, then close 1006)
// Teardown by Web Locks: this document holds "kw-ws-<id>" while the socket
// is open, so the page learns when the document is gone; the page holds
// "kw-vm-<vmId>", so this document learns when the page is gone.
//
// A plain script, not a module, and not part of the TypeScript build, like vm-sw.js.

// unkernelOS: all previews share an address, and where no other is set (PREVIEW_ORIGIN in
// src/core/site.ts) it is the desktop's. Each port gets its own localStorage and sessionStorage,
// so that an app's clear() cannot erase the others'. Against accidents, not against hostile code.
(() => {
	"use strict";
	const port = document.currentScript?.dataset.kwPort;
	if (!port) return;
	const prefix = `kw-app:${port}:`;
	for (const name of ["localStorage", "sessionStorage"]) {
		let real;
		try { real = window[name]; } catch { continue; }
		const keys = () => Object.keys(real).filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length));
		const api = {
			getItem: (k) => real.getItem(prefix + k),
			setItem: (k, v) => real.setItem(prefix + k, String(v)),
			removeItem: (k) => real.removeItem(prefix + k),
			clear: () => { for (const k of keys()) real.removeItem(prefix + k); },
			key: (i) => keys()[i] ?? null,
		};
		const box = new Proxy(Object.create(Storage.prototype), {
			get: (target, k) => {
				if (k === "length") return keys().length;
				if (typeof k !== "string") return k === Symbol.toStringTag ? "Storage" : Reflect.get(target, k, real);
				if (Object.hasOwn(api, k)) return api[k];
				return real.getItem(prefix + k) ?? Object.prototype[k];
			},
			set: (_, k, v) => { real.setItem(prefix + String(k), String(v)); return true; },
			has: (target, k) => (typeof k === "string" && real.getItem(prefix + k) !== null) || k in target,
			deleteProperty: (_, k) => { real.removeItem(prefix + String(k)); return true; },
			ownKeys: () => keys(),
			getOwnPropertyDescriptor: (_, k) => {
				const value = typeof k === "string" ? real.getItem(prefix + k) : null;
				return value === null ? undefined : { value, writable: true, enumerable: true, configurable: true };
			},
		});
		Object.defineProperty(window, name, { configurable: true, enumerable: true, get: () => box });
	}
})();

// unkernelOS: a preview in an iframe tells its parent about its errors, and lets the person
// point at an element. The parent may be at another address, and checks who speaks.
(() => {
	"use strict";
	if (parent === window) return;
	const tell = (m) => { try { parent.postMessage(m, "*"); } catch { /* the parent is gone */ } };
	tell({ t: "kw-preview-start" });
	const send = (message, where) => tell({ t: "kw-preview-error", message: String(message).slice(0, 1500), where: String(where ?? "").slice(0, 300) });
	const own = (url) => String(url ?? "").replace(/^.*?\/vm\/[^/]+\/\d+\//, "");
	addEventListener("error", (e) => {
		if (e.message) send(e.error?.stack ? own(e.error.stack.split("\n").slice(0, 4).join("\n")) : e.message, `${own(e.filename)}:${e.lineno}`);
		else if (e.target instanceof Element) send(`Fichier introuvable : ${own(e.target.src || e.target.href)}`, e.target.localName);
	}, true);
	addEventListener("unhandledrejection", (e) => send(e.reason?.stack ?? e.reason, "promesse"));
	const log = console.error;
	console.error = (...args) => {
		send(args.map((a) => (a instanceof Error ? a.stack : typeof a === "object" ? JSON.stringify(a) : String(a))).join(" "), "console");
		log.apply(console, args);
	};

	/* Pointing: outlines what the pointer is on; a click picks it instead of reaching the page. */
	function selector(el) {
		const parts = [];
		for (let e = el; e && e.localName !== "html" && parts.length < 4; e = e.parentElement) {
			if (e.id) { parts.unshift(`#${e.id}`); break; }
			const cls = [...e.classList].slice(0, 2).map((c) => `.${c}`).join("");
			const same = e.parentElement ? [...e.parentElement.children].filter((s) => s.localName === e.localName) : [];
			parts.unshift(e.localName + cls + (same.length > 1 && !cls ? `:nth-of-type(${same.indexOf(e) + 1})` : ""));
		}
		return parts.join(" > ");
	}
	let stop = null;
	function pick() {
		const box = document.createElement("div");
		box.setAttribute("style", "all:initial;position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #f2a65a;background:#f2a65a2e;border-radius:4px;display:none");
		document.documentElement.append(box);
		const on = new AbortController();
		const listen = (type, f) => document.addEventListener(type, f, { capture: true, passive: false, signal: on.signal });
		listen("pointermove", (e) => {
			const el = document.elementFromPoint(e.clientX, e.clientY);
			if (!el || el === document.documentElement || el === document.body) { box.style.display = "none"; return; }
			const r = el.getBoundingClientRect();
			Object.assign(box.style, { display: "block", left: `${r.left - 2}px`, top: `${r.top - 2}px`, width: `${r.width}px`, height: `${r.height}px` });
		});
		listen("click", (e) => {
			e.preventDefault();
			e.stopImmediatePropagation();
			const el = document.elementFromPoint(e.clientX, e.clientY);
			if (!el) return;
			const text = (el.getAttribute("aria-label") || el.getAttribute("alt") || el.getAttribute("placeholder") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 80);
			tell({ t: "kw-picked", tag: el.localName, text, selector: selector(el).slice(0, 300), html: el.outerHTML.replace(/\s+/g, " ").slice(0, 600) });
		});
		listen("keydown", (e) => { if (e.key === "Escape") tell({ t: "kw-picked" }); });
		for (const t of ["pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend"]) listen(t, (e) => e.stopImmediatePropagation());
		return () => { box.remove(); on.abort(); };
	}
	addEventListener("message", (e) => {
		if (e.source !== parent || e.data?.t !== "kw-pick") return;
		stop?.();
		stop = e.data.on ? pick() : null;
	});
})();

(() => {
	"use strict";
	const script = document.currentScript;
	const vmId = script?.dataset.kwVm ?? "";
	const docPort = Number(script?.dataset.kwPort);
	const Native = window.WebSocket;
	if (!vmId || !Native || !(docPort > 0) || typeof BroadcastChannel !== "function" || Native.__kwPreview) return;

	const PREVIEW_RE = /^(?:\/[^/]+)?\/vm\/([A-Za-z0-9_-]{1,64})\/(\d{1,5})(\/.*)?$/;
	/** The page must take the socket within this, else it fails (no page runs this kernel, or an old one). */
	const ACCEPT_MS = 5000;
	const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);
	const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
	const enc = new TextEncoder();
	const chan = new BroadcastChannel(`kw-vm-${vmId}`);
	/** id -> socket */
	const sockets = new Map();
	const locks = navigator.locks;
	let watchingPage = false;

	chan.onmessage = (e) => {
		const d = e.data;
		const s = d && typeof d.id === "string" && sockets.get(d.id);
		if (s) s._fromPage(d);
	};
	const post = (m) => { try { chan.postMessage(m); } catch { /* a closed channel */ } };

	/** Once a socket is open: the page's lock is granted to us when the page is gone, which ends every socket. */
	function watchPage() {
		if (watchingPage || !locks) return;
		watchingPage = true;
		locks.request(`kw-vm-${vmId}`, () => {
			watchingPage = false;
			for (const s of [...sockets.values()]) s._end(1006, "", false, "the unkernel page that runs this kernel is gone");
		}).catch(() => { watchingPage = false; });
	}
	// The document goes away (navigation, closed tab, the back-forward cache): its sockets end.
	addEventListener("pagehide", () => {
		for (const s of [...sockets.values()]) { post({ t: "ws-close", id: s._id }); s._end(1001, "", false); }
	});

	/** The guest port and path a WebSocket URL reaches, or null: not the guest. */
	function target(u) {
		if (u.host === location.host) {
			const m = PREVIEW_RE.exec(u.pathname);
			if (!m) return { port: docPort, path: u.pathname + u.search }; // root-relative: this document's port
			return m[1] === vmId ? { port: Number(m[2]), path: (m[3] ?? "/") + u.search } : null;
		}
		if (LOCAL.has(u.hostname)) return { port: Number(u.port) || (u.protocol === "wss:" ? 443 : 80), path: u.pathname + u.search };
		return null;
	}

	const domError = (msg, name) => new DOMException(msg, name);
	const byteLength = (d) => typeof d === "string" ? enc.encode(d).length : d instanceof Blob ? d.size : d.byteLength;
	const newId = () => typeof crypto.randomUUID === "function" ? crypto.randomUUID()
		: Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

	class WebSocket extends EventTarget {
		#url;
		#origin;
		#state = 0;
		#protocol = "";
		#binaryType = "blob";
		#buffered = 0;
		#timer = 0;
		#release = null;
		/** Sends wait behind a Blob being read, to keep their order. */
		#chain = null;

		constructor(url, protocols) {
			let u;
			try { u = new URL(String(url), document.baseURI); } catch { throw domError(`Failed to construct 'WebSocket': The URL '${url}' is invalid.`, "SyntaxError"); }
			if (u.protocol === "http:") u.protocol = "ws:";
			else if (u.protocol === "https:") u.protocol = "wss:";
			if (u.protocol !== "ws:" && u.protocol !== "wss:") throw domError(`Failed to construct 'WebSocket': The URL's scheme must be either 'http', 'https', 'ws', or 'wss'. '${u.protocol}' is not allowed.`, "SyntaxError");
			if (u.hash) throw domError(`Failed to construct 'WebSocket': The URL contains a fragment identifier ('${u.hash}').`, "SyntaxError");
			const t = target(u);
			// Not the guest: the browser's own (instanceof still holds: Symbol.hasInstance below).
			if (!t) return protocols === undefined ? new Native(u.href) : new Native(u.href, protocols);
			const list = protocols === undefined ? [] : typeof protocols === "string" ? [protocols] : [...protocols].map(String);
			for (const p of list) if (!TOKEN.test(p)) throw domError(`Failed to construct 'WebSocket': The subprotocol '${p}' is invalid.`, "SyntaxError");
			if (new Set(list).size !== list.length) throw domError("Failed to construct 'WebSocket': The subprotocol is duplicated.", "SyntaxError");
			if (!(t.port >= 1 && t.port <= 65535)) throw domError(`Failed to construct 'WebSocket': Bad port in '${u.href}'.`, "SyntaxError");
			super();
			this.#url = u.href;
			this.#origin = u.origin;
			this._id = newId();
			sockets.set(this._id, this);
			const open = () => {
				if (this.#state !== 0) return;
				post({ t: "ws-open", id: this._id, port: t.port, path: t.path, protocols: list });
				this.#timer = setTimeout(() => this._end(1006, "", false, "no unkernel page took the connection (reload the page that runs this kernel)"), ACCEPT_MS);
			};
			// Held while the socket lives, so the page learns when this document is gone.
			if (locks) {
				locks.request(`kw-ws-${this._id}`, () => new Promise((r) => { this.#release = r; open(); })).catch(() => open());
			} else queueMicrotask(open);
		}

		static [Symbol.hasInstance](o) { return Function.prototype[Symbol.hasInstance].call(this, o) || o instanceof Native; }

		get url() { return this.#url; }
		get readyState() { return this.#state; }
		get protocol() { return this.#protocol; }
		get extensions() { return ""; }
		get bufferedAmount() { return this.#buffered; }
		get binaryType() { return this.#binaryType; }
		set binaryType(v) { if (v === "blob" || v === "arraybuffer") this.#binaryType = v; }

		send(data) {
			if (this.#state === 0) throw domError("Failed to execute 'send' on 'WebSocket': Still in CONNECTING state.", "InvalidStateError");
			if (typeof data !== "string" && !(data instanceof Blob) && !(data instanceof ArrayBuffer) && !ArrayBuffer.isView(data)) data = String(data);
			this.#buffered += byteLength(data);
			if (this.#state !== 1) return; // closing or closed: counted, not sent
			const go = (d) => { if (this.#state === 1) post({ t: "ws-send", id: this._id, data: d }); };
			const copy = (d) => typeof d === "string" ? d
				: d instanceof ArrayBuffer ? d.slice(0) : d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength);
			if (data instanceof Blob || this.#chain) {
				const prev = this.#chain ?? Promise.resolve();
				const mine = prev.then(async () => go(data instanceof Blob ? await data.arrayBuffer() : copy(data)));
				this.#chain = mine;
				mine.finally(() => { if (this.#chain === mine) this.#chain = null; });
			} else go(copy(data));
		}

		close(code, reason) {
			if (code !== undefined) {
				code = Number(code);
				if (code !== 1000 && !(code >= 3000 && code <= 4999)) throw domError(`Failed to execute 'close' on 'WebSocket': The close code must be either 1000, or between 3000 and 4999. ${code} is neither.`, "InvalidAccessError");
			}
			reason = reason === undefined ? "" : String(reason);
			if (enc.encode(reason).length > 123) throw domError("Failed to execute 'close' on 'WebSocket': The close reason must not be greater than 123 UTF-8 bytes.", "SyntaxError");
			if (this.#state >= 2) return;
			if (this.#state === 0) {
				// Not open yet: the connection fails (error, then close 1006).
				post({ t: "ws-close", id: this._id });
				this._end(1006, "", false, "");
				return;
			}
			this.#state = 2;
			post({ t: "ws-close", id: this._id, code, reason });
		}

		/** A message from the page for this socket. */
		_fromPage(d) {
			switch (d.t) {
				case "ws-accept":
					clearTimeout(this.#timer);
					watchPage();
					break;
				case "ws-opened":
					if (this.#state !== 0) break;
					this.#state = 1;
					this.#protocol = typeof d.protocol === "string" ? d.protocol : "";
					this.dispatchEvent(new Event("open"));
					break;
				case "ws-msg": {
					if (this.#state !== 1) break;
					const data = typeof d.data === "string" ? d.data : this.#binaryType === "blob" ? new Blob([d.data]) : d.data;
					this.dispatchEvent(new MessageEvent("message", { data, origin: this.#origin }));
					post({ t: "ws-ack", id: this._id });
					break;
				}
				case "ws-sent":
					this.#buffered = Math.max(0, this.#buffered - (Number(d.n) || 0));
					break;
				case "ws-closed":
					this._end(Number(d.code) || 1006, typeof d.reason === "string" ? d.reason : "", !!d.wasClean);
					break;
				case "ws-error":
					this._end(1006, "", false, typeof d.message === "string" ? d.message : "the connection failed");
					break;
			}
		}

		/** Closed: an error event first if `error` is a string (a failed connection), then close. */
		_end(code, reason, wasClean, error) {
			if (this.#state === 3) return;
			clearTimeout(this.#timer);
			this.#state = 3;
			sockets.delete(this._id);
			this.#release?.();
			this.#release = null;
			if (typeof error === "string") {
				if (error) console.warn(`WebSocket connection to '${this.#url}' failed: ${error}`);
				this.dispatchEvent(new Event("error"));
			}
			this.dispatchEvent(new CloseEvent("close", { code, reason, wasClean }));
		}
	}

	for (const [i, name] of ["CONNECTING", "OPEN", "CLOSING", "CLOSED"].entries()) {
		Object.defineProperty(WebSocket, name, { value: i, enumerable: true });
		Object.defineProperty(WebSocket.prototype, name, { value: i, enumerable: true });
	}
	// onopen, onmessage, onerror, onclose: a listener added when first set, calling whatever is set now.
	for (const type of ["open", "message", "error", "close"]) {
		const handlers = new WeakMap();
		Object.defineProperty(WebSocket.prototype, `on${type}`, {
			configurable: true,
			enumerable: true,
			get() { return handlers.get(this) ?? null; },
			set(f) {
				if (!handlers.has(this)) this.addEventListener(type, (e) => { const h = handlers.get(this); if (typeof h === "function") h.call(this, e); });
				handlers.set(this, typeof f === "function" ? f : null);
			},
		});
	}
	Object.defineProperty(WebSocket, "__kwPreview", { value: true });
	Object.defineProperty(window, "WebSocket", { value: WebSocket, writable: true, configurable: true, enumerable: false });
})();
