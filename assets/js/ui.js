import uplot from 'uplot'
import { LitElement, html, css } from 'lit'
import { DP100 } from './dp100.js'

const dark = globalThis.matchMedia('(prefers-color-scheme: dark)').matches

const grapOptions = {
  id: 'uv-graph',
  series: [
    {
      label: 'Time',
      value: (self, rawValue) => (rawValue === null ? '   N/A' : new Date(rawValue * 1000).toLocaleTimeString()),
    },
    {
      show: true,
      spanGaps: true,
      label: 'Voltage',
      value: (self, rawValue) =>
        rawValue === null ? 'N/A' : `${rawValue.toLocaleString(undefined, { minimumFractionDigits: 3 })}V`,
      scale: 'V',
      stroke: '#facc15',
      width: 2,
    },
    {
      show: true,
      spanGaps: true,
      label: 'Current',
      value: (self, rawValue) =>
        rawValue === null ? 'N/A' : `${rawValue.toLocaleString(undefined, { minimumFractionDigits: 3 })}A`,
      scale: 'A',
      stroke: '#22c55e',
      width: 2,
    },
    {
      show: true,
      spanGaps: true,
      label: 'Power',
      value: (self, rawValue) =>
        rawValue === null ? 'N/A' : `${rawValue.toLocaleString(undefined, { minimumFractionDigits: 3 })}W`,
      scale: 'W',
      fill: 'rgba(168, 85, 247, 0.1)',
      stroke: '#a855f7',
      width: 1,
    },
  ],
  axes: [
    {
      show: false,
    },
    {
      scale: 'V',
      label: 'Voltage (V)',
      value: (self, rawValue) =>
        rawValue === null ? 'N/A' : `${rawValue.toLocaleString(undefined, { minimumFractionDigits: 3 })}V`,
      grid: { show: false },
      stroke: () => (dark ? '#94a3b8' : '#64748b'),
      ticks: {
        stroke: () => (dark ? '#94a3b8' : '#64748b'),
      },
    },
    {
      scale: 'A',
      label: 'Current (A)',
      value: (self, rawValue) =>
        rawValue === null ? 'N/A' : `${rawValue.toLocaleString(undefined, { minimumFractionDigits: 3 })}A`,
      side: 1,
      grid: { show: false },
      stroke: () => (dark ? '#94a3b8' : '#64748b'),
      ticks: {
        stroke: () => (dark ? '#94a3b8' : '#64748b'),
      },
    },
    {},
  ],
  scales: {
    x: {},
    V: {
      auto: false,
      range: [0, 30],
    },
    A: {
      auto: false,
      range: [0, 5],
    },
    W: {
      auto: false,
      range: [0, 100],
    },
  },
}

// Reading rate options: minimum time between readings in ms (0 = as fast as the device answers).
const RATE_OPTIONS = [
  { value: 0, label: 'Max (as fast as the device answers)' },
  { value: 1000 / 300, label: '300 readings/s' },
  { value: 5, label: '200 readings/s' },
  { value: 10, label: '100 readings/s' },
  { value: 20, label: '50 readings/s' },
  { value: 50, label: '20 readings/s' },
  { value: 100, label: '10 readings/s' },
  { value: 1000, label: '1 reading/s' },
]
const RATE_STORAGE_KEY = 'dp100.refreshRate'

// Give up on reading a preset for the dropdown if the device doesn't answer within this time, in ms.
const PRESET_READ_TIMEOUT = 2000

export class DP100Element extends DP100(LitElement) {
  tHistory = []
  vHistory = []
  iHistory = []
  pHistory = []

  static properties = {
    device: { type: Object, attribute: false, reflect: true },
    settings: { type: Object, attribute: false, reflect: true },
    info: { type: Object, attribute: false, reflect: true },
    vMax: { type: Number, attribute: false, reflect: true },
    iMax: { type: Number, attribute: false, reflect: true },
    pMax: { type: Number, attribute: false, reflect: true },
    recording: { type: Boolean, state: true },
    sampleRate: { type: Number, state: true },
    activePreset: { type: Number, attribute: false },
    selectedPreset: { type: Number, attribute: false },
    isPresetBusy: { type: Boolean, attribute: false },
    presetStatus: { type: String, attribute: false },
    presetValues: { type: Array, attribute: false },
  }
  static styles = css`
    :host {
      display: grid;
      grid-template-areas:
        'graph vOut'
        'graph iOut'
        'graph pOut'
        'controls controls';
      grid-template-columns: 1fr 420px;
      /* minmax(0, …) lets the rows shrink, so the page never gets taller than the window */
      grid-template-rows: repeat(3, minmax(0, 1fr)) auto;
      gap: 1rem;
      padding: 1rem;
      height: 100vh;
      box-sizing: border-box;
      background: radial-gradient(circle at top left, light-dark(#ffffff, #1e293b), light-dark(#f1f5f9, #0f172a));
    }

    .card {
      background: light-dark(rgba(255, 255, 255, 0.7), rgba(30, 41, 59, 0.7));
      backdrop-filter: blur(10px);
      border: 1px solid light-dark(rgba(203, 213, 225, 0.5), rgba(71, 85, 105, 0.5));
      border-radius: 1rem;
      padding: 1.25rem;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      box-shadow:
        0 4px 6px -1px rgb(0 0 0 / 0.1),
        0 2px 4px -2px rgb(0 0 0 / 0.1);
      transition:
        transform 0.2s ease,
        box-shadow 0.2s ease;
    }

    .card:hover {
      box-shadow:
        0 10px 15px -3px rgb(0 0 0 / 0.1),
        0 4px 6px -4px rgb(0 0 0 / 0.1);
    }

    #graph-container {
      grid-area: graph;
      display: flex;
      flex-direction: column;
      min-height: 0;
    }

    #graph {
      flex: 1;
      width: 100%;
      height: 100%;
    }

    #vOut {
      grid-area: vOut;
      border-left: 6px solid #facc15;
    }
    #iOut {
      grid-area: iOut;
      border-left: 6px solid #22c55e;
    }
    #pOut {
      grid-area: pOut;
      border-left: 6px solid #a855f7;
    }

    .label {
      font-size: 0.8rem;
      font-weight: 700;
      color: light-dark(#64748b, #94a3b8);
      text-transform: uppercase;
      letter-spacing: 0.1em;
      margin-bottom: 0.5rem;
    }

    .main-value {
      font-family: var(--font-mono);
      font-size: 3.5rem;
      font-weight: 700;
      line-height: 1;
      display: flex;
      align-items: baseline;
      gap: 0.25rem;
      margin-top: auto;
      margin-bottom: auto;
    }

    /* short screens: tighter cards so the readings still fit once the device is connected */
    @media (max-height: 850px) {
      .card {
        padding: 0.75rem 1.25rem;
      }
      .main-value {
        font-size: 2.5rem;
      }
    }

    .unit {
      font-size: 1.5rem;
      font-weight: 400;
      color: light-dark(#64748b, #94a3b8);
    }

    .secondary-values {
      display: flex;
      flex-direction: column;
      //gap: 0.4rem;
      margin-top: 0.5rem;
      font-size: 0.9rem;
      color: light-dark(#64748b, #94a3b8);
      font-family: var(--font-mono);
      line-height: 1;
    }

    sub {
      font-size: 0.7em;
      vertical-align: sub;
      line-height: 0;
    }

    .secondary-values span:not(.label) {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5em;
    }

    .secondary-values .value {
      display: flex;
      align-items: center;
      gap: 0.25rem;
      color: light-dark(#1e293b, #f1f5f9);
    }

    .secondary-values strong {
      color: light-dark(#1e293b, #f1f5f9);
    }

    .set-controls {
      display: flex;
      align-items: center;
      gap: 1rem;
      margin-bottom: 0.5rem;
    }

    select {
      background: light-dark(rgba(241, 245, 249, 0.8), rgba(15, 23, 42, 0.8));
      border: 1px solid light-dark(#cbd5e1, #334155);
      border-radius: 0.375rem;
      padding: 0.5rem;
      font: inherit;
      color: inherit;
      width: 100%;
    }

    input[type='range'] {
      flex: 1;
      accent-color: currentColor;
    }

    input[type='number'] {
      background: light-dark(rgba(241, 245, 249, 0.8), rgba(15, 23, 42, 0.8));
      border: 1px solid light-dark(#cbd5e1, #334155);
      border-radius: 0.375rem;
      padding: 0.25rem 0.5rem;
      font-family: var(--font-mono);
      font-size: 1rem;
      color: inherit;
      width: 5rem;
    }

    input:invalid {
      border-color: #ef4444;
      outline: none;
    }

    #controls {
      grid-area: controls;
      display: flex;
      gap: 1rem;
      align-items: stretch;
      padding-top: 0.5rem;
    }

    .control-card {
      background: light-dark(rgba(255, 255, 255, 0.5), rgba(30, 41, 59, 0.5));
      backdrop-filter: blur(10px);
      border: 1px solid light-dark(rgba(203, 213, 225, 0.3), rgba(71, 85, 105, 0.3));
      border-radius: 1rem;
      padding: 0.75rem 1rem;
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }

    #mode {
      flex: 0 0 220px;
      padding: 0;
      border: none;
      background: none;
      backdrop-filter: none;
    }

    #opp {
      flex: 1;
    }
    #vInMax {
      flex: 1;
    }
    #info {
      flex: 1;
    }
    #reset {
      flex: 1;
    }
    #record {
      flex: 1;
    }
    button {
      cursor: pointer;
      border: none;
      border-radius: 1rem;
      font-weight: 700;
      font-size: 1.25rem;
      transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem 2rem;
      height: 100%;
      box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1);
      width: 100%;
    }

    button:active {
      transform: scale(0.98);
    }

    #mode button {
      padding: 0.5rem;
    }

    .mode-content {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.25rem;
    }

    .mode-status {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.75rem;
      font-weight: 600;
      opacity: 0.8;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    .power-icon {
      width: 1.25rem;
      height: 1.25rem;
    }

    .mode-type {
      font-size: 1.5rem;
      font-weight: 800;
      line-height: 1;
    }

    button:disabled {
      opacity: 0.5;
      cursor: not-allowed;
      filter: grayscale(1);
    }

    .btn-primary {
      background-color: #3b82f6;
      color: white;
    }
    .btn-primary:hover {
      background-color: #2563eb;
      box-shadow: 0 0 15px rgba(59, 130, 246, 0.5);
    }

    .btn-success {
      background-color: #22c55e;
      color: white;
    }
    .btn-success:hover {
      box-shadow: 0 0 15px rgba(34, 197, 94, 0.5);
    }

    .btn-warning {
      background-color: #eab308;
      color: white;
    }
    .btn-warning:hover {
      box-shadow: 0 0 15px rgba(234, 179, 8, 0.5);
    }

    .btn-danger {
      background-color: #ef4444;
      color: white;
    }
    .btn-danger:hover {
      box-shadow: 0 0 15px rgba(239, 68, 68, 0.5);
    }

    .btn-secondary {
      background-color: light-dark(#e2e8f0, #334155);
      color: inherit;
    }
    .btn-secondary:hover {
      background-color: light-dark(#cbd5e1, #475569);
    }

    .card-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 1rem;
    }

    button.icon-button {
      width: 2rem;
      height: 2rem;
      padding: 0.35rem;
      border-radius: 0.5rem;
      box-shadow: none;
      flex: none;
      margin-top: -0.4rem;
    }

    .icon-button svg {
      width: 100%;
      height: 100%;
    }

    dialog {
      color: inherit;
      background: light-dark(#ffffff, #1e293b);
      border: 1px solid light-dark(#cbd5e1, #334155);
      border-radius: 1rem;
      padding: 0;
      width: min(32rem, 90vw);
      box-shadow: 0 20px 25px -5px rgb(0 0 0 / 0.25);
    }

    .dialog-body {
      padding: 1.5rem;
    }

    dialog::backdrop {
      background: rgb(15 23 42 / 0.5);
      backdrop-filter: blur(2px);
    }

    .dialog-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 1rem;
    }

    .dialog-header h2 {
      margin: 0;
      font-size: 1.1rem;
    }

    .setting {
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
      padding: 1rem 0;
      border-top: 1px solid light-dark(#e2e8f0, #334155);
    }

    .setting label {
      font-weight: 600;
    }

    .setting .hint {
      font-size: 0.85rem;
      color: light-dark(#64748b, #94a3b8);
    }

    select {
      background: light-dark(rgba(241, 245, 249, 0.8), rgba(15, 23, 42, 0.8));
      border: 1px solid light-dark(#cbd5e1, #334155);
      border-radius: 0.375rem;
      padding: 0.4rem 0.5rem;
      font-size: 1rem;
      color: inherit;
    }

    /* uPlot Legend Styling */
    .u-legend {
      display: flex !important;
      font-size: 0.8rem !important;
      font-weight: 600 !important;
      justify-content: center !important;
      gap: 1.5rem !important;
      padding-top: 0.5rem !important;
      color: light-dark(#64748b, #94a3b8) !important;
    }

    .u-legend .u-marker {
      border-width: 2px !important;
      border-style: solid !important;
    }

    .u-legend .u-label {
      margin-right: 0.25rem !important;
    }

    .u-legend .u-value {
      font-family: var(--font-mono) !important;
      font-weight: 700 !important;
      margin-left: 0.25rem !important;
    }
  `

  constructor() {
    super()
    this.vMax = 0
    this.iMax = 0
    this.pMax = 0
    this.energy = 0
    this.timer = Date.now()
    this.recording = false
    this.sampleRate = 0
    this.rateCount = 0
    this.rateStart = performance.now()
    this.recT = []
    this.recV = []
    this.recI = []
    const savedRate = Number(localStorage.getItem(RATE_STORAGE_KEY))
    if (RATE_OPTIONS.some((option) => option.value === savedRate)) {
      this.refreshRate = savedRate
    }
    this.activePreset = null
    this.selectedPreset = null
    this.isPresetBusy = false
    this.presetStatus = 'Choose a saved preset'
    this.presetValues = []
    // presets being read only to show their V and A, not to apply them
    this.presetDisplayReads = []
  }

  render() {
    return html`
      <link href="https://cdn.jsdelivr.net/npm/uplot@1.6.31/dist/uPlot.min.css" rel="stylesheet" />
      <div id="graph-container" class="card">
        <div class="card-header">
          <div class="label">
            Real-time Telemetry${this.device && this.sampleRate ? ` · ${Math.round(this.sampleRate)} readings/s` : ''}
          </div>
          <button
            class="btn-secondary icon-button"
            title="Advanced settings"
            aria-label="Advanced settings"
            @click=${this.openAdvanced.bind(this)}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <circle cx="12" cy="12" r="3"></circle>
              <path
                d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
              ></path>
            </svg>
          </button>
        </div>
        <div id="graph"></div>
      </div>

      <div id="vOut" class="card">
        <div class="label">Voltage Output</div>
        <div class="set-controls" style="color: #facc15">
          <input
            type="range"
            name="vo_set"
            @input=${this.changeVoltage.bind(this)}
            .value=${this.settings?.vo_set}
            min="0"
            max="${this.info?.voMax}"
            step="0.1"
          />
          <input
            type="number"
            name="vo_set"
            @change=${this.changeVoltage.bind(this)}
            .value=${this.settings?.vo_set}
            min="0"
            max="${this.info?.voMax}"
            step="0.001"
          />
        </div>
        <div class="main-value">
          ${this.info?.vOut.toLocaleString(undefined, {
            minimumFractionDigits: 3,
            minimumIntegerDigits: 2,
            useGrouping: false,
          })}
          <span class="unit">V</span>
        </div>
        <div class="secondary-values">
          <span
            >SET:
            <strong>${this.settings?.vo_set.toLocaleString(undefined, { minimumFractionDigits: 3 })}V</strong></span
          >
          <span>MAX: <strong>${this.vMax.toLocaleString(undefined, { minimumFractionDigits: 3 })}V</strong></span>
        </div>
      </div>

      <div id="iOut" class="card">
        <div class="label">Current Output</div>
        <div class="set-controls" style="color: #22c55e">
          <input
            type="range"
            @input="${this.changeCurrent.bind(this)}"
            .value=${this.settings?.io_set}
            min="0"
            max="5"
            step="0.1"
          />
          <input
            type="number"
            @change=${this.changeCurrent.bind(this)}
            .value=${this.settings?.io_set}
            min="0"
            max="5"
            step="0.001"
          />
        </div>
        <div class="main-value">
          ${this.info?.iOut.toLocaleString(undefined, {
            minimumFractionDigits: 3,
            minimumIntegerDigits: 2,
            useGrouping: false,
          })}
          <span class="unit">A</span>
        </div>
        <div class="secondary-values">
          <span
            >SET:
            <strong>${this.settings?.io_set.toLocaleString(undefined, { minimumFractionDigits: 3 })}A</strong></span
          >
          <span>MAX: <strong>${this.iMax.toLocaleString(undefined, { minimumFractionDigits: 3 })}A</strong></span>
        </div>
      </div>

      <div id="pOut" class="card">
        <div class="label">Power & Energy</div>
        <div class="set-controls" style="visibility: hidden">
          <input type="range" />
        </div>
        <div class="main-value">
          ${(this.info?.iOut * this.info?.vOut).toLocaleString(undefined, {
            minimumFractionDigits: 3,
            minimumIntegerDigits: 2,
            useGrouping: false,
          })}
          <span class="unit">W</span>
        </div>
        <div class="secondary-values">
          <span>MAX: <strong>${this.pMax.toLocaleString(undefined, { minimumFractionDigits: 3 })}W</strong></span>
          <span
            >E:
            <strong
              >${this.energy.toLocaleString(undefined, { minimumFractionDigits: 4, maximumFractionDigits: 4 })}Wh</strong
            ></span
          >
        </div>
      </div>

      <div id="controls">
        <div id="mode">${this.renderMode()}</div>
        <div id="opp" class="control-card">
          <div class="label">Protection Limits</div>
          <div class="secondary-values">
            <span
              >OVP:
              <span class="value"
                ><input
                  type="number"
                  @change=${this.changeOverVoltageProtection.bind(this)}
                  .value=${this.settings?.ovp_set}
                  min="0"
                  max="30.5"
                  step="0.01"
                />
                <strong>V</strong></span
              ></span
            >
            <span
              >OCP:
              <span class="value"
                ><input
                  type="number"
                  @change=${this.changeOverCurrentProtection.bind(this)}
                  .value=${this.settings?.ocp_set}
                  min="0"
                  max="5.05"
                  step="0.001"
                />
                <strong>A</strong></span
              ></span
            >
          </div>
        </div>
        <div id="vInMax" class="control-card">
          <div class="label">Input Status</div>
          <div class="secondary-values">
            <span
              ><span class="label">V<sub>in</sub>:</span>
              <strong>${this.info?.vIn.toLocaleString(undefined, { minimumFractionDigits: 3 })}V</strong></span
            >
            <span
              ><span class="label">V<sub>max</sub>:</span>
              <strong>${this.info?.voMax.toLocaleString(undefined, { minimumFractionDigits: 3 })}V</strong></span
            >
          </div>
        </div>
        <div id="info" class="control-card">
          <div class="label">System Temp</div>
          <div class="secondary-values">
            <span
              >T1: <strong>${this.info?.temp1.toLocaleString(undefined, { minimumFractionDigits: 1 })}°C</strong></span
            >
            <span
              >T2: <strong>${this.info?.temp2.toLocaleString(undefined, { minimumFractionDigits: 1 })}°C</strong></span
            >
          </div>
        </div>
        <div id="reset" class="control-card">
          <div class="label">Statistics</div>
          <button class="btn-secondary" style="padding: 0.5rem; font-size: 1rem;" @click=${this.reset.bind(this)}>
            RESET STATS
          </button>
        </div>
        <div id="record" class="control-card">
          <div class="label">Data Logging</div>
          <button
            class="${this.recording ? 'btn-danger' : 'btn-secondary'}"
            style="padding: 0.5rem; font-size: 1rem;"
            ?disabled=${!this.device && !this.recording}
            @click=${this.toggleRecording.bind(this)}
          >
            ${this.recording ? 'STOP RECORDING' : 'START RECORDING'}
          </button>
        </div>
      </div>

      ${this.renderAdvanced()}
    `
  }

  /** Advanced settings window. Add new settings as extra .setting blocks. */
  renderAdvanced() {
    return html`
      <dialog id="advanced" @click=${this.closeAdvancedOnBackdrop.bind(this)}>
        <div class="dialog-body">
        <div class="dialog-header">
          <h2>Advanced settings</h2>
          <button class="btn-secondary icon-button" aria-label="Close" @click=${this.closeAdvanced.bind(this)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
              <line x1="6" y1="6" x2="18" y2="18"></line>
              <line x1="18" y1="6" x2="6" y2="18"></line>
            </svg>
          </button>
        </div>

        <div class="setting">
          <label for="refresh-rate">Reading rate</label>
          <select id="refresh-rate" @change=${this.changeRefreshRate.bind(this)}>
            ${RATE_OPTIONS.map(
              (option) =>
                html`<option value=${option.value} ?selected=${option.value === this.refreshRate}>
                  ${option.label}
                </option>`,
            )}
          </select>
          <span class="hint">
            How often the app reads voltage and current. Applies to the graph and to recordings.
            ${this.device && this.sampleRate ? html`Currently: <strong>${Math.round(this.sampleRate)} readings/s</strong>.` : ''}
          </span>
        </div>

        <div class="setting">
          <label for="preset-select">Preset</label>
          <select
            id="preset-select"
            .value=${this.selectedPreset === null ? '' : String(this.selectedPreset)}
            @change=${this.selectPreset.bind(this)}
            aria-describedby="preset-status"
          >
            <option value="">Select preset</option>
            ${Array.from({ length: 10 }, (_, index) => {
              const preset = this.presetValues[index]
              const values = preset ? `: ${preset.vo_set.toFixed(2)} V, ${preset.io_set.toFixed(3)} A` : ''
              return html`<option value="${index}">Preset ${index}${values}</option>`
            })}
          </select>
          <button
            class="btn-secondary"
            style="padding: 0.5rem; font-size: 1rem;"
            @click=${this.savePreset.bind(this)}
            ?disabled=${!this.device || !this.settings || this.selectedPreset === null || this.isPresetBusy}
          >
            Save preset
          </button>
          <small id="preset-status" class="hint" aria-live="polite">${this.presetStatus}</small>
        </div>
        </div>
      </dialog>
    `
  }

  openAdvanced() {
    this.requestUpdate() // make sure the dialog shows the current values
    this.shadowRoot.querySelector('#advanced').showModal()
    this.readPresetsForDisplay(Array.from({ length: 10 }, (_, index) => index))
  }

  /** Read presets one after the other, only to show their values (they are not applied). */
  async readPresetsForDisplay(indexes) {
    if (!this.device || this.isPresetBusy || indexes.length === 0) return
    this.presetDisplayReads = [...indexes]
    this.isPresetBusy = true
    this.armPresetReadTimeout()
    try {
      await this.getBasicPreset(this.presetDisplayReads[0])
    } catch (error) {
      console.error('Failed to read DP100 presets', error)
      clearTimeout(this.presetReadTimer)
      this.presetDisplayReads = []
      this.isPresetBusy = false
    }
  }

  armPresetReadTimeout() {
    clearTimeout(this.presetReadTimer)
    this.presetReadTimer = setTimeout(() => this.presetReadTimedOut(), PRESET_READ_TIMEOUT)
  }

  /** The device didn't answer a preset read: unlock the dropdown instead of waiting forever. */
  presetReadTimedOut() {
    const index = this.presetDisplayReads[0]
    // forget the unanswered request, so later replies are matched to the right request
    const stale = this.pendingPresetQueries.findIndex((query) => query.index === index)
    if (stale !== -1) this.pendingPresetQueries.splice(stale, 1)
    this.presetDisplayReads = []
    this.isPresetBusy = false
    this.presetStatus = `Couldn't read preset ${index}: the device didn't answer.`
  }

  closeAdvanced() {
    this.shadowRoot.querySelector('#advanced').close()
  }

  closeAdvancedOnBackdrop(event) {
    // a click on the dialog element itself (not its content) is a click on the backdrop
    if (event.target === event.currentTarget) this.closeAdvanced()
  }

  changeRefreshRate(event) {
    this.refreshRate = Number(event.target.value)
    localStorage.setItem(RATE_STORAGE_KEY, this.refreshRate)
  }

  renderMode() {
    if (!this.device) {
      return html` <button class="btn-primary" @click="${this.connect.bind(this)}">CONNECT DEVICE</button>`
    }

    const isOn = !!this.settings?.state
    let modeLabel = 'OFF'
    let btnClass = 'btn-secondary'

    if (isOn) {
      switch (this.info?.outMode) {
        case 0:
          modeLabel = 'CC'
          btnClass = 'btn-success'
          break
        case 1:
          modeLabel = 'CV'
          btnClass = 'btn-warning'
          break
        case 2:
          btnClass = 'btn-danger'
          switch (this.info?.workSt) {
            case 1:
              modeLabel = 'OVP'
              break
            case 2:
              modeLabel = 'OCP'
              break
            default:
              modeLabel = 'PROT'
              break
          }
          break
      }
    }

    return html` <button class="${btnClass}" @click="${this.togglePower.bind(this)}">
      <div class="mode-content">
        <div class="mode-status">
          <svg
            class="power-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="3"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M18.36 6.64a9 9 0 1 1-12.73 0"></path>
            <line x1="12" y1="2" x2="12" y2="12"></line>
          </svg>
          <span>OUTPUT ${isOn ? 'ON' : 'OFF'}</span>
        </div>
        <div class="mode-type">${modeLabel}</div>
      </div>
    </button>`
  }

  updated(changedProperties) {
    this.shadowRoot.querySelectorAll('input').forEach((input) => {
      input.disabled = !this.device
    })
    this.shadowRoot.querySelector('#preset-select').disabled = !this.device || this.isPresetBusy
    if (changedProperties.has('settings') && this.graph && this.settings) {
      const ovp = parseFloat(this.settings.ovp_set) || 30
      const ocp = parseFloat(this.settings.ocp_set) || 5
      this.graph.setScale('V', { min: 0, max: ovp })
      this.graph.setScale('A', { min: 0, max: ocp })
      this.graph.setScale('W', { min: 0, max: ovp * ocp })
    }
  }

  togglePower() {
    this.setBasicOutput({ state: this.settings.state ? 0 : 1 })
  }

  changeVoltage(event) {
    this.setBasicOutput({ vo_set: event.target.value })
  }

  changeCurrent(event) {
    this.setBasicOutput({ io_set: event.target.value })
  }

  changeOverVoltageProtection(event) {
    this.setBasicSettings({ ovp_set: event.target.value })
  }

  changeOverCurrentProtection(event) {
    this.setBasicSettings({ ocp_set: event.target.value })
  }

  async selectPreset(event) {
    if (event.target.value === '') {
      return
    }
    const index = Number(event.target.value)
    this.selectedPreset = index
    this.isPresetBusy = true
    this.presetStatus = `Loading preset ${index}…`
    try {
      await this.getBasicPreset(index)
    } catch (error) {
      console.error('Failed to load DP100 preset', error)
      this.isPresetBusy = false
      this.presetStatus = `Failed to load preset ${index}: ${error.message}`
    }
  }

  async savePreset() {
    if (this.selectedPreset === null || !this.settings || !this.device || this.isPresetBusy) {
      return
    }
    if (this.settingsQueue.length > 0) {
      this.presetStatus = 'Wait for pending setting updates before saving'
      return
    }
    const index = this.selectedPreset
    this.isPresetBusy = true
    this.presetStatus = `Saving preset ${index}…`
    try {
      await this.saveBasicPreset(index, this.settings)
    } catch (error) {
      console.error('Failed to save DP100 preset', error)
      this.isPresetBusy = false
      this.presetStatus = `Failed to save preset ${index}: ${error.message}`
    }
  }

  async receiveBasicPreset(preset) {
    super.receiveBasicPreset(preset)
    const presetValues = [...this.presetValues]
    presetValues[preset.index] = preset
    this.presetValues = presetValues

    if (this.presetDisplayReads[0] === preset.index) {
      this.presetDisplayReads.shift()
      if (this.presetDisplayReads.length === 0) {
        clearTimeout(this.presetReadTimer)
        this.isPresetBusy = false
        return
      }
      this.armPresetReadTimeout()
      try {
        await this.getBasicPreset(this.presetDisplayReads[0])
      } catch (error) {
        console.error('Failed to read DP100 presets', error)
        clearTimeout(this.presetReadTimer)
        this.presetDisplayReads = []
        this.isPresetBusy = false
      }
      return
    }

    this.presetStatus = `Applying preset ${preset.index}…`
    try {
      await this.setBasicPreset(preset.index, preset)
    } catch (error) {
      console.error('Failed to apply DP100 preset', error)
      this.isPresetBusy = false
      this.presetStatus = `Failed to apply preset ${preset.index}: ${error.message}`
    }
  }

  receivePresetActivated(index) {
    super.receivePresetActivated(index)
    this.activePreset = index
    this.selectedPreset = index
    this.isPresetBusy = false
    this.presetStatus = `Preset ${index} selected`
  }

  receiveActivePreset(index) {
    super.receiveActivePreset(index)
    if (!Number.isInteger(index) || index < 0 || index > 9) {
      console.warn('DP100 returned an invalid active preset index', index)
      return
    }
    this.activePreset = index
    this.selectedPreset = index
    this.presetStatus = `Preset ${index} active`
  }

  receivePresetSaved(index) {
    super.receivePresetSaved(index)
    this.isPresetBusy = false
    this.presetStatus = `Preset ${index} saved`
    this.readPresetsForDisplay([index])
  }

  receiveBasicSetFailure(pending) {
    super.receiveBasicSetFailure(pending)
    this.isPresetBusy = false
    if (pending.savedPresetIndex !== undefined) {
      this.presetStatus = `Failed to save preset ${pending.savedPresetIndex}`
    } else if (pending.presetIndex !== undefined) {
      this.presetStatus = `Failed to activate preset ${pending.presetIndex}`
    }
  }

  reset() {
    this.energy = 0
    this.timer = Date.now()
    this.vMax = 0
    this.iMax = 0
    this.pMax = 0
  }

  async toggleRecording() {
    if (!this.recording) {
      this.recT = []
      this.recV = []
      this.recI = []
      this.recording = true
      return
    }

    // Samples keep being recorded while the save dialog is open.
    // Cancelling the dialog leaves the recording running, so nothing is lost.
    const now = new Date()
    const localTime = new Date(now - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 19)
    const suggestedName = `dp100-${localTime.replace(/[:T]/g, '-')}.csv`
    let handle
    if ('showSaveFilePicker' in globalThis) {
      try {
        handle = await globalThis.showSaveFilePicker({
          suggestedName,
          types: [{ description: 'CSV file', accept: { 'text/csv': ['.csv'] } }],
        })
      } catch (error) {
        if (error.name === 'AbortError') return
        throw error
      }
    }

    this.recording = false
    const blob = this.recordingToCSV()
    if (handle) {
      const writable = await handle.createWritable()
      await writable.write(blob)
      await writable.close()
    } else {
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = suggestedName
      link.click()
      URL.revokeObjectURL(link.href)
    }
  }

  recordingToCSV() {
    const t0 = this.recT[0] ?? 0
    const lines = ['timestamp,elapsed_s,voltage_V,current_A,power_W\n']
    for (let n = 0; n < this.recT.length; n++) {
      const t = this.recT[n],
        v = this.recV[n],
        i = this.recI[n]
      lines.push(
        `${new Date(t).toISOString()},${((t - t0) / 1000).toFixed(3)},${v.toFixed(3)},${i.toFixed(3)},${(v * i).toFixed(4)}\n`,
      )
    }
    return new Blob(lines, { type: 'text/csv' })
  }

  firstUpdated() {
    const graphElement = this.shadowRoot.querySelector('#graph')
    this.graph = new uplot(
      {
        ...grapOptions,
        width: graphElement.offsetWidth,
        height: graphElement.offsetHeight - 48,
      },
      [this.tHistory, this.vHistory, this.iHistory, this.pHistory],
      graphElement,
    )

    new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect
        this.graph.setSize({ width, height: height - 48 })
      }
    }).observe(graphElement)
  }

  receiveBasicInfo({ vIn, vOut, iOut, voMax, temp1, temp2, dc5V, outMode, workSt }) {
    super.receiveBasicInfo({ vIn, vOut, iOut, voMax, temp1, temp2, dc5V, outMode, workSt })

    this.vMax = vOut > this.vMax ? vOut : this.vMax
    this.iMax = iOut > this.iMax ? iOut : this.iMax
    this.pMax = vOut * iOut > this.pMax ? vOut * iOut : this.pMax
    this.energy += (vOut * iOut * (Date.now() - this.timer)) / 1000 / 3600
    this.timer = Date.now()

    this.rateCount++
    const sinceRate = performance.now() - this.rateStart
    if (sinceRate >= 1000) {
      this.sampleRate = (this.rateCount * 1000) / sinceRate
      this.rateCount = 0
      this.rateStart = performance.now()
    }

    if (this.recording) {
      this.recT.push(Date.now())
      this.recV.push(vOut)
      this.recI.push(iOut)
    }

    const now = Date.now() / 1000 // uplot uses seconds
    this.tHistory.push(now)
    this.vHistory.push(vOut)
    this.iHistory.push(iOut)
    this.pHistory.push(vOut * iOut)
    // keep the last 30 seconds, however fast the readings come in
    while (now - this.tHistory[0] > 30) {
      this.tHistory.shift()
      this.vHistory.shift()
      this.iHistory.shift()
      this.pHistory.shift()
    }
    // redraw the graph at most once per screen frame
    if (!this.graphRedraw) {
      this.graphRedraw = requestAnimationFrame(() => {
        this.graphRedraw = null
        this.graph.setData([this.tHistory, this.vHistory, this.iHistory, this.pHistory])
      })
    }
  }
}

customElements.define('dp100-element', DP100Element)
