import { SerialPort } from "serialport"
import { SERIAL_BAUD } from "./types"

// M5Stack Core2 の USB-Serial チップの VID
const KNOWN_VIDS = [
  "1A86", // CH9102 (CH340 系)
  "10C4", // CP2104 (Silicon Labs)
  "303A", // ESP32-S3 内蔵 USB
]

export type SerialConnection = {
  write: (data: string) => Promise<void>
  close: () => Promise<void>
  isConnected: () => boolean
  onDisconnect: (handler: () => void) => void
}

// --- ポート自動検出 ---

export const findTakoPort = async (): Promise<string | null> => {
  const ports = await SerialPort.list()

  for (const port of ports) {
    const vid = (port.vendorId ?? "").toUpperCase()
    if (KNOWN_VIDS.includes(vid)) {
      return port.path
    }
  }

  // VID でマッチしなかった場合、/dev/tty.usbserial や /dev/tty.usbmodem を探す
  for (const port of ports) {
    if (/tty\.(usbserial|usbmodem|SLAB_USBtoUART|wchusbserial)/i.test(port.path)) {
      return port.path
    }
  }

  return null
}

// --- 実ポート接続 ---

export const connectSerial = (portPath: string): Promise<SerialConnection> => {
  return new Promise((resolve, reject) => {
    const port = new SerialPort({
      path: portPath,
      baudRate: SERIAL_BAUD,
      autoOpen: false,
    })

    let connected = true
    let disconnectHandler: (() => void) | null = null

    const handleDisconnect = () => {
      connected = false
      disconnectHandler?.()
    }

    port.on("close", handleDisconnect)
    port.on("error", () => {
      // error イベントではポートが open のまま残る場合がある → 明示的に close
      if (port.isOpen) {
        port.close(() => {})
      }
      handleDisconnect()
    })

    port.open((err) => {
      if (err) {
        reject(err)
        return
      }

      const connection: SerialConnection = {
        write: (data: string) => writeData(port, data, () => connected),
        close: () => closePort(port),
        isConnected: () => connected,
        onDisconnect: (handler) => {
          disconnectHandler = handler
        },
      }

      resolve(connection)
    })
  })
}

const writeData = (
  port: SerialPort,
  data: string,
  isConnected: () => boolean
): Promise<void> => {
  return new Promise((resolve, reject) => {
    if (!isConnected()) {
      reject(new Error("serial disconnected"))
      return
    }

    port.write(data, (writeErr) => {
      if (writeErr) {
        reject(writeErr)
        return
      }

      port.drain((drainErr) => {
        if (drainErr) {
          reject(drainErr)
        } else {
          resolve()
        }
      })
    })
  })
}

const closePort = (port: SerialPort): Promise<void> => {
  return new Promise((resolve) => {
    if (port.isOpen) {
      port.close(() => resolve())
    } else {
      resolve()
    }
  })
}

// --- dry-run モード（stdout 出力） ---

export const createDryRunSerial = (): SerialConnection => ({
  write: async (data) => {
    process.stdout.write(data)
  },
  close: async () => {},
  isConnected: () => true,
  onDisconnect: () => {},
})
