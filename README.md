# DP100 WebApp

A browser interface for the DP100 digital power supply by Alientek.

> [!NOTE]
> This is a fork of [codingjoe/DP100-WebApp](https://github.com/codingjoe/DP100-WebApp).
> It adds data recording, an adjustable reading rate and support for the presets stored on the device.
> See [Changes in this fork](#changes-in-this-fork).

![CleanShot 2026-06-12 at 20.36.00@2x.png](CleanShot%202026-06-12%20at%2020.36.00%402x.png)

## Features

- 🌐 Connect to the DP100 using your browser (no installation required).
- 🍎 Works on all platforms (Windows, macOS, Linux).
- 📈 Monitor your power diagram of the voltage and current levels.
- 📏 Comfortably set the voltage and current levels.
- ❤️ Free, open source and build with love!

## Changes in this fork

- ⏺️ **Data recording:** press _Start recording_ to log every reading (voltage, current and power),
  then _Stop recording_ to save it as a CSV file (`timestamp, elapsed_s, voltage_V, current_A, power_W`).
- ⚙️ **Advanced settings menu:** a gear icon on the graph opens the less common settings, so the main screen stays uncluttered.
- ⏱️ **Adjustable reading rate:** choose how often the app reads the device, from _Max_
  (the next reading is requested as soon as the device answers) down to 1 reading per second.
  The choice is remembered, and the graph title shows the live readings per second.
- 🎛️ **Device presets:** see the ten presets stored on the DP100 with their voltage and current,
  switch to one, and save the current settings to a preset. The values are stored on the device itself.
- 📖 **Docs:** how to run the app locally and how to give your browser write access to the DP100 on Linux,
  see [Contributing Guide](CONTRIBUTING.md).

## Usage

Grap you DP100 power supply and connect the DP100 via it's USB-A port to your computer.

Now, visit [DP100 WebApp](https://fdila.github.io/DP100-WebApp/) and you're good to go.

_Note, not all browsers support WebHID yet and on Linux you might need to enable write mode first,
see [Contributing Guide](CONTRIBUTING.md)._

## Development & Contributing

We welcome contributions to this project. Please read the [Contributing Guidelines](CONTRIBUTING.md) for more information.

## Credits

This fork is based on [DP100 WebApp](https://github.com/codingjoe/DP100-WebApp) by [@codingjoe](https://github.com/codingjoe).
If you find it useful, please consider [sponsoring the original project](https://github.com/sponsors/codingjoe).

Special thanks for [@scottbez1](https://github.com/scottbez1) for inspiring this project and being an overall camp.
