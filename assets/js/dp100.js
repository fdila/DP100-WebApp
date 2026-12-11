const vendorId = 11_836,
  productId = 44_801 // DP100's HID IDs
const deviceAddr = 251 // DP100's device address

/**
 * Calculate the buffers CRC-16/MODBUS checksum.
 *
 * @param {ArrayBuffer} buffer - The buffer to calculate the CRC16 for.
 * @returns {Number} - The CRC16 checksum.
 */
export function crc16(buffer) {
  let crc = 0xff_ff

  for (const byte of new Uint8Array(buffer)) {
    crc = crc ^ byte

    for (let j = 0; j < 8; j++) {
      const odd = crc & 0x00_01
      crc = crc >> 1
      if (odd) {
        crc = crc ^ 0xa0_01
      }
    }
  }

  return crc
}

/** DP100 Modbus Function IDs */
const FUNCTIONS = Object.freeze({
  DEVICE_INFO: 0x10, // 16
  FIRM_INFO: 0x11, // 17
  START_TRANS: 0x12, // 18
  DATA_TRANS: 0x13, // 19
  END_TRANS: 0x14, // 20
  DEV_UPGRADE: 0x15, // 21
  BASIC_INFO: 0x30, // 48
  BASIC_SET: 0x35, // 53
  SYSTEM_INFO: 0x40, // 64
  SYSTEM_SET: 0x45, // 69
  SCAN_OUT: 0x50, // 80
  SERIAL_OUT: 0x55, // 85
  DISCONNECT: 0x80, // 128
  NONE: 0xff, // 255
})

const MAGIC_BYTES = Object.freeze({
  OUTPUT: 0x20, // 32
  SETTING: 0x40, // 64
  READ: 0x80, // 128
  MODIFY: 0x40,
  MODIFY_AND_ACTIVATE: 0xa0,
})

/** DP100 device class.
 *
 * This class is used to interact with the DP100 power supply.
 * @example
 *
 * class MyPSU extends DP100() {
 *   receiveBasicInfo ({vIn, vOut, iOut, voMax, temp1, temp2, dc5V, outMode, workSt}) {
 *     console.info('Input Voltage:', vIn, 'V')
 *     console.info('Output Voltage:', vOut, 'V')
 *     console.info('Output Current:', iOut, 'A')
 *     console.info('Max Output Voltage:', voMax, 'V')
 *     console.info('Temperature 1:', temp1, '°C')
 *     console.info('Temperature 2:', temp2, '°C')
 *     console.info('DC 5V:', dc5V, 'V')
 *     console.info('Output Mode:', outMode)
 *     console.info('Work State:', workSt)
 *   }
 * }
 *
 * const psu = new MyPSU()
 * await psu.connect()
 *
 * @param {*} Base - The base class to extend.
 * @mixin
 * @returns {Base} The new class.
 */
export function DP100(Base) {
  return class extends Base {
    settingsQueue = []
    pendingPresetQueries = []
    // Minimum time between two readings in ms. 0 = as fast as the device answers.
    // A new reading is only requested once the previous one has arrived.
    refreshRate = 0

    /** Connect to the DP100 device. */
    async connect() {
      ;[this.device] = await navigator.hid.requestDevice({
        filters: [{ vendorId, productId }],
      })
      await this.device.open()
      this.device.addEventListener('inputreport', this.inputReportHandler.bind(this))
      this.device.addEventListener('disconnect', () => {
        console.warn('Device disconnected')
        this.device = null
        clearTimeout(this.updateLoop)
      })
      this.sendReport(FUNCTIONS.SYSTEM_INFO)
      this.sendReport(FUNCTIONS.DEVICE_INFO)
      this.getBasicSettings().then(() => this.requestBasicInfo())
    }

    /** Ask the DP100 for a new reading. The reply triggers the next request. */
    requestBasicInfo() {
      clearTimeout(this.updateLoop)
      if (!this.device) return
      this.lastRequest = performance.now()
      this.sendReport(FUNCTIONS.BASIC_INFO).catch((error) => console.warn('BASIC_INFO request failed', error))
      // Safety net: if a reply gets lost, ask again instead of stalling.
      this.updateLoop = setTimeout(() => this.requestBasicInfo(), 100)
    }

    /** Schedule the next reading, respecting refreshRate. */
    scheduleBasicInfo() {
      clearTimeout(this.updateLoop)
      const wait = this.refreshRate - (performance.now() - this.lastRequest)
      if (wait > 0) {
        this.updateLoop = setTimeout(() => this.requestBasicInfo(), wait)
      } else {
        this.requestBasicInfo()
      }
    }

    /**
     * Send a report to the DP100.
     *
     * @param {Number} functionId -- The function to call on the DP100.
     * @param {Uint8Array} content -- The data to send to the DP100.
     * @param {Number} sequence -- The sequence number for the report.
     * @returns {Promise<void>} -- A promise that resolves when the report is sent.
     */
    async sendReport(functionId, content = null, sequence = null) {
      content ||= new Uint8Array([0])
      const header = [
        deviceAddr,
        functionId,
        sequence, // sequence, unused if there is no content
        content.length,
        ...content,
        0, // checksum
        0, // checksum
      ]
      if (sequence === null) {
        header.splice(2, 1)
      }
      const report = new Uint8Array(header)
      const reportView = new DataView(report.buffer, report.byteOffset, report.byteLength)
      const checksum = crc16(report.buffer.slice(0, report.length - 2))
      reportView.setUint16(report.length - 2, checksum, true)
      console.debug('device.sendReport', reportView)
      return await this.device.sendReport(0, report)
    }

    async getBasicSettings() {
      const query = { type: 'active' }
      this.pendingPresetQueries.push(query)
      try {
        await this.sendReport(FUNCTIONS.BASIC_SET, new Uint8Array([MAGIC_BYTES.READ]), 0)
      } catch (error) {
        const queryIndex = this.pendingPresetQueries.indexOf(query)
        if (queryIndex !== -1) {
          this.pendingPresetQueries.splice(queryIndex, 1)
        }
        throw error
      }
    }

    async getBasicPreset(index) {
      if (!Number.isInteger(index) || index < 0 || index > 9) {
        throw new RangeError('Preset index must be between 0 and 9')
      }
      const query = { index }
      this.pendingPresetQueries.push(query)
      try {
        await this.sendReport(FUNCTIONS.BASIC_SET, new Uint8Array([index]), 0)
      } catch (error) {
        const queryIndex = this.pendingPresetQueries.indexOf(query)
        if (queryIndex !== -1) {
          this.pendingPresetQueries.splice(queryIndex, 1)
        }
        throw error
      }
    }

    async setBasicPreset(index, preset) {
      if (!Number.isInteger(index) || index < 0 || index > 9) {
        throw new RangeError('Preset index must be between 0 and 9')
      }
      const basicSet = this.serializeBasicPreset(preset)
      const out = new Uint8Array(10)
      const outDv = new DataView(out.buffer, out.byteOffset, out.length)
      outDv.setUint8(0, MAGIC_BYTES.MODIFY_AND_ACTIVATE | index)
      this.writeBasicPreset(outDv, basicSet)

      const pending = { settings: basicSet, presetIndex: index }
      await this.sendBasicPreset(out, pending)
    }

    async saveBasicPreset(index, preset) {
      if (!Number.isInteger(index) || index < 0 || index > 9) {
        throw new RangeError('Preset index must be between 0 and 9')
      }
      const basicSet = this.serializeBasicPreset(preset)
      const out = new Uint8Array(10)
      const outDv = new DataView(out.buffer, out.byteOffset, out.byteLength)
      outDv.setUint8(0, MAGIC_BYTES.MODIFY | index)
      this.writeBasicPreset(outDv, basicSet)

      await this.sendBasicPreset(out, { savedPresetIndex: index })
    }

    serializeBasicPreset(preset) {
      return {
        state: preset.state,
        vo_set: preset.vo_set,
        io_set: preset.io_set,
        ovp_set: preset.ovp_set,
        ocp_set: preset.ocp_set,
      }
    }

    writeBasicPreset(outDv, basicSet) {
      outDv.setUint8(1, basicSet.state)
      outDv.setUint16(2, basicSet.vo_set * 1000, true)
      outDv.setUint16(4, basicSet.io_set * 1000, true)
      outDv.setUint16(6, basicSet.ovp_set * 1000, true)
      outDv.setUint16(8, basicSet.ocp_set * 1000, true)
    }

    async sendBasicPreset(out, pending) {
      this.settingsQueue.push(pending)
      try {
        await this.sendReport(FUNCTIONS.BASIC_SET, out, 0)
      } catch (error) {
        const pendingIndex = this.settingsQueue.indexOf(pending)
        if (pendingIndex !== -1) {
          this.settingsQueue.splice(pendingIndex, 1)
        }
        throw error
      }
    }

    async setBasicOutput({ state, vo_set, io_set }) {
      if (this.settings === undefined) {
        throw new Error('Settings not loaded')
      }
      console.info('setBasicOutput', { state, vo_set, io_set })
      const basicSet = {
        ...this.settings,

        ...Object.fromEntries(
          Object.entries({
            state,
            vo_set,
            io_set,
          }).filter(([k, v]) => v !== undefined),
        ),
      }
      this.settingsQueue.push({ settings: basicSet })
      const out = new Uint8Array(10)
      const outDv = new DataView(out.buffer, out.byteOffset, out.length)
      outDv.setUint8(0, MAGIC_BYTES.OUTPUT)
      outDv.setUint8(1, basicSet.state)
      outDv.setUint16(2, basicSet.vo_set * 1000, true)
      outDv.setUint16(4, basicSet.io_set * 1000, true)
      await this.sendReport(FUNCTIONS.BASIC_SET, out, 0)
    }

    async setBasicSettings({ ovp_set, ocp_set }) {
      if (this.settings === undefined) {
        throw new Error('Settings not loaded')
      }
      console.info('setBasicSettings', { ovp_set, ocp_set })
      const basicSet = {
        ...this.settings,

        ...Object.fromEntries(
          Object.entries({
            ovp_set,
            ocp_set,
          }).filter(([k, v]) => v !== undefined),
        ),
      }
      this.settingsQueue.push({ settings: basicSet })
      const out = new Uint8Array(10)
      const outDv = new DataView(out.buffer, out.byteOffset, out.length)
      outDv.setUint8(0, MAGIC_BYTES.SETTING)
      outDv.setUint16(6, basicSet.ovp_set * 1000, true)
      outDv.setUint16(8, basicSet.ocp_set * 1000, true)
      await this.sendReport(FUNCTIONS.BASIC_SET, out, 0)
    }

    /** Handle input reports from the DP100
     * @param {HIDInputReportEvent} event
     */
    inputReportHandler(event) {
      console.debug('device.inputreport', event)
      const data = event.data
      const headerLength = 4
      const header = {
        deviceAddr: data.getUint8(0),
        functionType: event.data.getUint8(1),
        sequence: event.data.getUint8(2),
        contentLength: event.data.getUint8(3),
      }
      const contentView = new DataView(data.buffer.slice(headerLength, headerLength + header.contentLength))
      const checksum = data.getUint16(headerLength + header.contentLength, true)
      const computedChecksum = crc16(data.buffer.slice(0, headerLength + header.contentLength))
      if (computedChecksum !== checksum) {
        console.error('Checksum Failed', {
          expected: computedChecksum.toString(16),
          received: checksum.toString(16),
        })
        return
      }
      switch (header.functionType) {
        case FUNCTIONS.BASIC_INFO:
          this.receiveBasicInfo({
            vIn: contentView.getUint16(0, true) / 1000,
            vOut: contentView.getUint16(2, true) / 1000,
            iOut: contentView.getUint16(4, true) / 1000,
            voMax: contentView.getUint16(6, true) / 1000,
            temp1: contentView.getUint16(8, true) / 10,
            temp2: contentView.getUint16(10, true) / 10,
            dc5V: contentView.getUint16(12, true) / 1000,
            outMode: contentView.getUint8(14),
            workSt: contentView.getUint8(15),
          })
          this.scheduleBasicInfo()
          break
        case FUNCTIONS.BASIC_SET:
          if (contentView.byteLength === 1) {
            const pending = this.settingsQueue.shift()
            if (pending === undefined) {
              console.warn('Received BASIC_SET acknowledgement without a pending update')
              break
            }
            if (contentView.getUint8(0) === 1) {
              if (pending.settings !== undefined) {
                this.settings = pending.settings
              }
              if (pending.presetIndex !== undefined) {
                this.receivePresetActivated(pending.presetIndex)
              }
              if (pending.savedPresetIndex !== undefined) {
                this.receivePresetSaved(pending.savedPresetIndex)
              }
            } else {
              this.receiveBasicSetFailure(pending)
            }
            break
          }
          const basicSettings = {
            ack: contentView.getUint8(0),
            state: contentView.getUint8(1),
            vo_set: contentView.getUint16(2, true) / 1000,
            io_set: contentView.getUint16(4, true) / 1000,
            ovp_set: contentView.getUint16(6, true) / 1000,
            ocp_set: contentView.getUint16(8, true) / 1000,
          }
          const query = this.pendingPresetQueries.shift()
          if (query?.type === 'active') {
            this.receiveBasicSettings(basicSettings)
            this.receiveActivePreset(basicSettings.ack)
          } else if (query === undefined) {
            this.receiveBasicSettings(basicSettings)
          } else {
            this.receiveBasicPreset({ index: query.index, ...basicSettings })
          }
          break
        case FUNCTIONS.SYSTEM_INFO:
          this.receiveSystemInfo({
            otp: contentView.getUint16(0, true),
            opp: contentView.getUint16(2, true) / 10.0,
            backlight: contentView.getUint8(4),
            volume: contentView.getUint8(5),
            reverse_protection: contentView.getUint8(6),
            audio_out: contentView.getUint8(7),
          })
          break
        case FUNCTIONS.DEVICE_INFO:
          console.debug({
            deviceName: String.fromCharCode(...new Uint8Array(contentView.buffer.slice(0, 15))),
            hardwareVersion: contentView.getUint16(16, true) / 10,
            firmwareVersion: contentView.getUint16(18, true) / 10,
            bootVersion: contentView.getUint16(20, true),
            runVersion: contentView.getUint16(22, true),
            serialNumber: new Uint8Array(contentView.buffer.slice(24, 24 + 11)).join(''),
            year: contentView.getUint16(36, true),
            month: contentView.getUint8(38),
            day: contentView.getUint8(39),
          })
          break
        default:
          console.warn('Unhandled function', header.functionType, contentView)
      }
    }

    /** Handle basic info from the DP100
     * @param {Object} basicInfo
     * @param {Number} basicInfo.vIn - Input voltage in V.
     * @param {Number} basicInfo.vOut - Output voltage in V.
     * @param {Number} basicInfo.iOut - Output current in A.
     * @param {Number} basicInfo.voMax - Max output voltage in V.
     * @param {Number} basicInfo.temp1 - Temperature 1 in °C.
     * @param {Number} basicInfo.temp2 - Temperature 2 in °C.
     * @param {Number} basicInfo.dc5V - 5V rail in V.
     * @param {Number} basicInfo.outMode - Output mode.
     * @param {Number} basicInfo.workSt - Work state.
     */
    receiveBasicInfo({ vIn, vOut, iOut, voMax, temp1, temp2, dc5V, outMode, workSt }) {
      console.debug('receiveBasicInfo', { vIn, vOut, iOut, voMax, temp1, temp2, dc5V, outMode, workSt })
      this.info = { vIn, vOut, iOut, voMax, temp1, temp2, dc5V, outMode, workSt }
    }

    /** Handle basic settings from the DP100
     * @param {Object} basicSettings
     * @param {boolean} basicSettings.ack - Acknowledgement.
     * @param {boolean} basicSettings.state - Setting state.
     * @param {Number} basicSettings.vo_set - Output voltage setting in V.
     * @param {Number} basicSettings.io_set - Output current setting in A.
     * @param {Number} basicSettings.ovp_set - Over-voltage protection setting in V.
     * @param {Number} basicSettings.ocp_set - Over-current protection setting in A.
     */
    receiveBasicSettings({ ack, state, vo_set, io_set, ovp_set, ocp_set }) {
      console.info('receiveBasicSettings', { ack, state, vo_set, io_set, ovp_set, ocp_set })
      this.settings = { state, vo_set, io_set, ovp_set, ocp_set }
    }

    receiveBasicPreset(preset) {
      console.info('receiveBasicPreset', preset)
    }

    receivePresetActivated(index) {
      console.info('receivePresetActivated', index)
    }

    receiveActivePreset(index) {
      console.info('receiveActivePreset', index)
    }

    receivePresetSaved(index) {
      console.info('receivePresetSaved', index)
    }

    receiveBasicSetFailure(pending) {
      console.error('DP100 rejected BASIC_SET update', pending)
    }

    /** Handle system info from the DP100
     * @param {Object} system
     * @param {Number} system.backlight - Backlight setting between 0 and 4.
     * @param {Number} system.volume - Volume setting between 0 and 4.
     * @param {Number} system.opp - Over-power protection setting in W.
     * @param {Number} system.otp - Over-temperature protection setting in C (range: 50 – 80).
     * @param {boolean} system.reverse_protection - Reverse protection setting.
     * @param {boolean} system.audio_out - Audio output setting.
     */
    receiveSystemInfo({ backlight, volume, opp, otp, reverse_protection, audio_out }) {
      console.info('receiveSystemInfo', { backlight, volume, opp, otp, reverse_protection, audio_out })
      this.system = { backlight, volume, opp, otp, reverse_protection, audio_out }
    }
  }
}
