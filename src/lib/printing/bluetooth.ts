/**
 * Impression directe sur imprimante thermique Bluetooth (BLE) via Web Bluetooth.
 * Disponible dans Chrome / Edge (Android, Windows, macOS, ChromeOS) ; absent sur iPhone / iPad.
 * Les imprimantes « Bluetooth classique » uniquement (SPP) ne sont pas accessibles depuis un navigateur :
 * il faut alors les appairer au système et utiliser l'impression classique.
 */

/* Types minimaux de l'API Web Bluetooth (non inclus dans lib.dom). */
type BtCharacteristic = {
  properties: { write: boolean; writeWithoutResponse: boolean };
  writeValueWithResponse(v: BufferSource): Promise<void>;
  writeValueWithoutResponse(v: BufferSource): Promise<void>;
};
type BtService = { getCharacteristics(): Promise<BtCharacteristic[]> };
type BtServer = { connected: boolean; connect(): Promise<BtServer>; getPrimaryServices(): Promise<BtService[]> };
type BtDevice = { id: string; name?: string; gatt?: BtServer };
type BtApi = {
  getAvailability?(): Promise<boolean>;
  requestDevice(o: { acceptAllDevices: boolean; optionalServices: Array<string | number> }): Promise<BtDevice>;
  getDevices?(): Promise<BtDevice[]>;
};

/** Services GATT d'impression les plus courants sur les imprimantes ESC/POS BLE. */
const PRINTER_SERVICES: Array<string | number> = [
  0x18f0,
  0xff00,
  0xffe0,
  0xfee7,
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
];

const STORAGE_KEY = "salon.bt-printer";
let cached: { device: BtDevice; characteristic: BtCharacteristic } | null = null;

function api(): BtApi | null {
  if (typeof navigator === "undefined") return null;
  return (navigator as unknown as { bluetooth?: BtApi }).bluetooth ?? null;
}

export function isBluetoothPrintingSupported(): boolean {
  return api() !== null && typeof window !== "undefined" && window.isSecureContext;
}

export function rememberedPrinterName(): string | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as { name: string }).name : null;
  } catch {
    return null;
  }
}

function remember(device: BtDevice) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ id: device.id, name: device.name ?? "Imprimante" }));
  } catch {
    /* stockage indisponible (navigation privée) : on redemandera l'imprimante */
  }
}

export function forgetPrinter() {
  cached = null;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* rien à oublier */
  }
}

async function findWritable(device: BtDevice): Promise<BtCharacteristic> {
  if (!device.gatt) throw new Error("Cet appareil n'accepte pas de connexion Bluetooth.");
  const server = device.gatt.connected ? device.gatt : await device.gatt.connect();
  for (const service of await server.getPrimaryServices()) {
    for (const c of await service.getCharacteristics()) {
      if (c.properties.writeWithoutResponse || c.properties.write) return c;
    }
  }
  throw new Error("Aucune voie d'impression trouvée sur cet appareil. Est-ce bien une imprimante ESC/POS ?");
}

/** Retrouve l'imprimante déjà autorisée (si le navigateur le permet) sans afficher de sélecteur. */
async function reconnect(bt: BtApi): Promise<BtDevice | null> {
  if (cached?.device) return cached.device;
  if (!bt.getDevices) return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const id = raw ? (JSON.parse(raw) as { id: string }).id : null;
    const devices = await bt.getDevices();
    return devices.find((d) => d.id === id) ?? null;
  } catch {
    return null;
  }
}

async function connect(chooseNew: boolean): Promise<{ device: BtDevice; characteristic: BtCharacteristic }> {
  const bt = api();
  if (!bt) throw new Error("Ce navigateur ne gère pas le Bluetooth. Utilisez Chrome sur Android ou ordinateur.");
  let device = chooseNew ? null : await reconnect(bt);
  if (!device) {
    device = await bt.requestDevice({ acceptAllDevices: true, optionalServices: PRINTER_SERVICES });
  }
  const characteristic = cached?.device === device ? cached.characteristic : await findWritable(device);
  cached = { device, characteristic };
  remember(device);
  return cached;
}

async function write(c: BtCharacteristic, data: Uint8Array<ArrayBuffer>) {
  const send = (chunk: Uint8Array<ArrayBuffer>) =>
    c.properties.writeWithoutResponse ? c.writeValueWithoutResponse(chunk) : c.writeValueWithResponse(chunk);
  for (let i = 0; i < data.length; i += 100) {
    const chunk = data.slice(i, i + 100);
    try {
      await send(chunk);
    } catch {
      // Certaines imprimantes n'acceptent que 20 octets par écriture (MTU minimal).
      for (let j = 0; j < chunk.length; j += 20) await send(chunk.slice(j, j + 20));
    }
  }
}

/** Envoie les octets ESC/POS à l'imprimante ; demande l'imprimante au premier usage. */
export async function printViaBluetooth(
  data: Uint8Array<ArrayBuffer>,
  opts: { chooseNew?: boolean } = {},
): Promise<string> {
  try {
    const { device, characteristic } = await connect(!!opts.chooseNew);
    await write(characteristic, data);
    return device.name ?? "Imprimante";
  } catch (e) {
    if (e instanceof DOMException && e.name === "NotFoundError") throw new Error("Aucune imprimante sélectionnée.");
    cached = null;
    throw e instanceof Error ? e : new Error("Impression Bluetooth impossible.");
  }
}
