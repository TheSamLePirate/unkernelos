/**
 * This computer's devices inside the machine: serial ports (Web Serial →
 * /dev/ttyACM*), USB devices (WebUSB → lsusb) and Bluetooth LE (Web Bluetooth
 * → hci0).
 *
 * The browser shows its own picker, only from a click; what the user allowed
 * once is attached again at each start. Detaching also gives the permission
 * back. Follows unkernel's web/src/{serial,usb,bluetooth}.ts:
 * SPDX MIT, Pooya Parsa / unkernel.
 */
import { Effect, Stream } from "effect";
import { useSyncExternalStore } from "react";
import {
  formatAddress,
  parseAddress,
  randomControllerAddress,
  VirtualLeController,
  webBluetooth,
  webBluetoothAvailable,
  webBluetoothBlocker,
  WebBluetoothCentral,
  webSerial,
  webSerialBackend,
  webSerialBlocker,
  webUsb,
  webUsbBackend,
  webUsbBlocker,
  type KernelHandle,
  type SerialPortState,
  type UsbPortState,
  type WebSerialBackend,
  type WebSerialPort,
  type WebUsbBackend,
  type WebUsbDevice,
} from "unkernel";
import { wmStore } from "../wm/wm-store.ts";
import { appRuntime, VmService } from "./runtime.ts";
import type { VmState } from "./vm-service.ts";

export type DeviceKind = "serial" | "usb" | "bluetooth";

export interface HostDevice {
  readonly kind: DeviceKind;
  /** Unique within its kind: the port's slot, or the Bluetooth device's id. */
  readonly key: string;
  readonly name: string;
  /** Where programs find it: "/dev/ttyACM0", "port USB 1", "hci0". */
  readonly where: string;
  /** A program uses it now. */
  readonly inUse: boolean;
  /** What went wrong, or what is held back. */
  readonly problem: string | null;
}

export interface KindState {
  /** This browser cannot do it: why, in French. null when it can. */
  readonly blocker: string | null;
  /** The running machine takes such devices. */
  readonly ready: boolean;
  readonly devices: readonly HostDevice[];
}
export type DevicesSnapshot = Readonly<Record<DeviceKind, KindState>> & {
  /** The browser sees no Bluetooth adapter on this computer. */
  readonly bluetoothOff: boolean;
};

const API_NAME: Readonly<Record<DeviceKind, string>> = { serial: "Web Serial", usb: "WebUSB", bluetooth: "Web Bluetooth" };

/** The SDK's reason (English, for developers) as a sentence for anyone. */
export function explainBlocker(kind: DeviceKind, reason: string | undefined, secure: boolean): string | null {
  if (reason === undefined) return null;
  if (!secure) return "Il faut ouvrir cette page en https (ou sur localhost).";
  if (/polic/i.test(reason)) return `Le site qui affiche cette page bloque ${API_NAME[kind]}.`;
  return `Ce navigateur n’a pas ${API_NAME[kind]}. Chrome et Edge l’ont, sur ordinateur${kind === "serial" ? "" : " et sur Android"}.`;
}

export const serialDevices = (ports: readonly SerialPortState[]): HostDevice[] =>
  ports
    .filter((p) => p.attached)
    .map((p) => ({
      kind: "serial",
      key: String(p.slot),
      name: p.info?.label ?? "Port série",
      where: p.device || `/dev/ttyACM${p.slot}`,
      inUse: p.guestOpen && !p.hungUp,
      problem: p.error ?? null,
    }));

export const usbDevices = (ports: readonly UsbPortState[]): HostDevice[] =>
  ports
    .filter((p) => p.attached)
    .map((p) => ({
      kind: "usb",
      key: String(p.slot),
      name: p.info?.label ?? "Appareil USB",
      where: `port USB ${p.slot + 1}`,
      inUse: p.claimed.length > 0,
      problem:
        p.error ??
        (p.hidden.length ? `Le navigateur garde pour lui ${p.hidden.length === 1 ? "une fonction" : `${p.hidden.length} fonctions`} de cet appareil.` : null),
    }));

const BT_ADDRESS = "unkernelos:bt-address";
/** The machine's Bluetooth address: drawn once, then kept. */
function bluetoothAddress(): string {
  try {
    const saved = localStorage.getItem(BT_ADDRESS);
    if (saved) {
      parseAddress(saved);
      return saved;
    }
  } catch {
    // refused storage, or a damaged value: a new one
  }
  const fresh = formatAddress(randomControllerAddress());
  try {
    localStorage.setItem(BT_ADDRESS, fresh);
  } catch {
    // a new one each time, then
  }
  return fresh;
}

const isCancel = (e: unknown): boolean => (e as Error | null)?.name === "NotFoundError";
const said = (e: unknown): string => (e as Error | null)?.message ?? String(e);

class HostDevices {
  private listeners = new Set<() => void>();
  private snap: DevicesSnapshot | null = null;
  private vm: KernelHandle | null = null;
  private started = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  private serial = new Map<WebSerialPort, WebSerialBackend>();
  /** The slot each port had: a board plugged in again gets its /dev/ttyACM back. */
  private serialSlot = new Map<WebSerialPort, number>();
  private usb = new Map<WebUsbDevice, WebUsbBackend>();
  private usbAttaching = new Set<WebUsbDevice>();
  private central: WebBluetoothCentral | null = null;
  private radio: { ctl: VirtualLeController; off: () => void } | null = null;
  private bluetoothOff = false;
  private offeredAt: Partial<Record<DeviceKind, number>> = {};

  subscribe = (fn: () => void): (() => void) => {
    this.start();
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getSnapshot = (): DevicesSnapshot => (this.snap ??= this.compute());

  /** Follow the machine; call once at start-up so that allowed devices come back without opening Settings. */
  start = (): void => {
    if (this.started) return;
    this.started = true;
    webSerial()?.addEventListener("connect", (e) => {
      const port = e.target as WebSerialPort;
      const slot = this.attachSerial(port);
      if (slot !== null) wmStore.pushToast(this.serial.get(port)!.info.label ?? "Port série", `Branché : /dev/ttyACM${slot}`, "info");
    });
    webUsb()?.addEventListener("connect", (e) => {
      const device = (e as Event & { device?: WebUsbDevice }).device;
      if (device) void this.attachUsb(device).catch(() => {});
    });
    let boot = -1;
    appRuntime.runFork(
      Effect.flatMap(VmService, (vm) =>
        Stream.runForEach(vm.stateRef.changes, (s: VmState) =>
          Effect.sync(() => {
            const handle = s.phase === "running" || s.phase === "suspended" ? vm.getHandle() : null;
            if (handle === this.vm && s.bootId === boot) return;
            boot = s.bootId;
            this.follow(handle);
          }),
        ),
      ),
    );
  };

  private publish = (): void => {
    // Flashing a board changes state many times a second.
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      this.snap = this.compute();
      for (const fn of this.listeners) fn();
    }, 150);
  };

  private compute(): DevicesSnapshot {
    const secure = globalThis.isSecureContext ?? false;
    const { serial, usb, bluetooth } = this.vm ?? {};
    const linked = this.radio?.ctl.activity.connected ?? [];
    return {
      serial: { blocker: explainBlocker("serial", webSerialBlocker(), secure), ready: !!serial, devices: serial ? serialDevices(serial.states) : [] },
      usb: { blocker: explainBlocker("usb", webUsbBlocker(), secure), ready: !!usb, devices: usb ? usbDevices(usb.states) : [] },
      bluetooth: {
        blocker: explainBlocker("bluetooth", webBluetoothBlocker(), secure),
        ready: !!bluetooth,
        devices: (this.central?.devices() ?? []).map((d) => ({
          kind: "bluetooth",
          key: d.id,
          name: d.name || "Appareil Bluetooth",
          where: "hci0",
          inUse: linked.includes(d.id),
          problem: null,
        })),
      },
      bluetoothOff: this.bluetoothOff,
    };
  }

  /** A program asks for a device that is not there: say where to connect one, not more than every 20 s. */
  private offer(kind: DeviceKind, title: string, message: string): void {
    const now = Date.now();
    if (now - (this.offeredAt[kind] ?? 0) < 20_000) return;
    this.offeredAt[kind] = now;
    wmStore.pushToast(title, `${message} Connectez-le dans Réglages → Appareils.`, "info");
  }

  private follow(handle: KernelHandle | null): void {
    this.radio?.off();
    this.radio = null;
    this.vm = handle;
    this.publish();
    if (!handle) return;
    const { serial, usb, bluetooth } = handle;
    if (serial) {
      serial.onChange(this.publish);
      serial.onWanted((slot) => {
        if (!serial.states.some((p) => p.attached)) this.offer("serial", "Port série demandé", `Un programme cherche un appareil sur /dev/ttyACM${slot}.`);
      });
      void webSerial()
        ?.getPorts()
        .then((ports) => ports.forEach((p) => p.connected !== false && this.attachSerial(p)))
        .catch(() => {});
    }
    if (usb) {
      usb.onChange(this.publish);
      void webUsb()
        ?.getDevices()
        .then(async (devices) => {
          for (const d of devices) await this.attachUsb(d).catch(() => {});
        })
        .catch(() => {});
    }
    if (bluetooth && !webBluetoothBlocker()) {
      bluetooth.onChange(this.publish);
      const ctl = new VirtualLeController({ central: this.bluetoothCentral(), address: bluetoothAddress(), label: "Bluetooth du navigateur", log: () => {} });
      let scanning = false;
      const off = ctl.onActivity((a) => {
        if (a.scanning && !scanning && !this.central?.devices().length)
          this.offer("bluetooth", "Bluetooth demandé", "Un programme cherche des appareils autour de vous.");
        scanning = a.scanning;
        this.publish();
      });
      this.radio = { ctl, off };
      void bluetooth.attach(ctl).then(this.publish, this.publish);
    }
  }

  private bluetoothCentral(): WebBluetoothCentral {
    if (this.central) return this.central;
    const c = new WebBluetoothCentral({ label: "Bluetooth du navigateur", log: () => {} });
    this.central = c;
    c.onDevice(this.publish);
    c.onRemove(this.publish);
    void c.init().then(this.publish, () => {});
    const set = (available: boolean) => {
      this.bluetoothOff = !available;
      this.publish();
    };
    void webBluetoothAvailable().then(set);
    webBluetooth()?.addEventListener("availabilitychanged", (e) => set((e as Event & { value?: boolean }).value !== false));
    return c;
  }

  /** The slot, or null when it is attached already or the machine has no room. */
  private attachSerial(port: WebSerialPort): number | null {
    const s = this.vm?.serial;
    if (!s) return null;
    let b = this.serial.get(port);
    if (!b) this.serial.set(port, (b = webSerialBackend(port, { log: () => {} })));
    if (s.slotOf(b) >= 0) return null;
    const was = this.serialSlot.get(port);
    try {
      const slot = s.attach(b, was !== undefined && !s.backend(was) ? was : undefined);
      this.serialSlot.set(port, slot);
      return slot;
    } catch {
      return null;
    } finally {
      this.publish();
    }
  }

  private async attachUsb(device: WebUsbDevice): Promise<number | null> {
    const u = this.vm?.usb;
    // attach() takes a moment: a second click must not start another.
    if (!u || this.usbAttaching.has(device)) return null;
    let b = this.usb.get(device);
    if (!b) this.usb.set(device, (b = webUsbBackend(device)));
    if (u.slotOf(b) >= 0) return null;
    this.usbAttaching.add(device);
    try {
      return await u.attach(b);
    } catch (e) {
      this.usb.delete(device);
      throw e;
    } finally {
      this.usbAttaching.delete(device);
      this.publish();
    }
  }

  /**
   * Open the browser's picker, then hand the device to the machine. Call it
   * from the click itself: the picker needs it.
   */
  connect = async (kind: DeviceKind): Promise<void> => {
    try {
      if (kind === "serial") {
        const ns = webSerial();
        const s = this.vm?.serial;
        if (!ns || !s) return;
        const port = await ns.requestPort();
        const slot = this.attachSerial(port);
        const label = this.serial.get(port)?.info.label ?? "Port série";
        if (slot !== null) wmStore.pushToast(label, `Disponible dans la machine : /dev/ttyACM${slot}`, "success");
        else if (s.slotOf(this.serial.get(port)!) < 0) wmStore.pushToast(label, "Plus de place : détachez un autre port série.", "error");
      } else if (kind === "usb") {
        const nu = webUsb();
        if (!nu || !this.vm?.usb) return;
        const device = await nu.requestDevice({ filters: [] });
        const slot = await this.attachUsb(device);
        if (slot !== null) wmStore.pushToast(this.usb.get(device)!.info.label ?? "Appareil USB", "Branché dans la machine : « lsusb » le montre.", "success");
      } else {
        if (!this.vm?.bluetooth || webBluetoothBlocker()) return;
        const d = await this.bluetoothCentral().requestDevice();
        wmStore.pushToast(d.name || "Appareil Bluetooth", "Ajouté : la machine le verra en cherchant (bluetoothctl, « scan on »).", "success");
      }
    } catch (e) {
      // Closing the picker is an answer, not a failure.
      if (!isCancel(e)) wmStore.pushToast("Connexion impossible", said(e), "error");
    }
    this.publish();
  };

  /** Take a device back from the machine, and give up the browser's permission for it. */
  disconnect = async (d: HostDevice): Promise<void> => {
    try {
      if (d.kind === "bluetooth") {
        await this.central?.forget(d.key);
      } else {
        const slot = Number(d.key);
        if (d.kind === "serial" && this.vm?.serial) {
          const b = this.vm.serial.backend(slot);
          await this.vm.serial.detach(slot);
          for (const [port, own] of this.serial) {
            if (own !== b) continue;
            this.serial.delete(port);
            this.serialSlot.delete(port);
            await port.forget?.();
          }
        } else if (d.kind === "usb" && this.vm?.usb) {
          const u = this.vm.usb;
          const device = [...this.usb].find(([, b]) => u.slotOf(b) === slot)?.[0];
          await u.detach(slot);
          if (device) {
            this.usb.delete(device);
            await (device as WebUsbDevice & { forget?: () => Promise<void> }).forget?.();
          }
        }
      }
    } catch (e) {
      wmStore.pushToast("Appareil non détaché", said(e), "error");
    }
    this.publish();
  };
}

export const hostDevices = new HostDevices();
export const useHostDevices = (): DevicesSnapshot => useSyncExternalStore(hostDevices.subscribe, hostDevices.getSnapshot);
