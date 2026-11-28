# Traffic circle

`native-renderer.js` manages the live phone display and packet polling. `phone-renderer.js` creates the rendering layers, including the 3D scene, packet paths and labels. `visual-settings.js` defines the display settings.

The browser edition uses a fixed one-phone view. Incoming packets appear in white and outgoing packets in blue. Service and action labels are estimates from the packet metadata, not decrypted content.
