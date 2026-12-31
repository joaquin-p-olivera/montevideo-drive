// Babylon intersects requiredFeatures with the selected adapter and writes
// the filtered list back before requestDevice. Solano's ETC1S color and
// UASTC data maps can use ETC2 and ASTC respectively. Leave BC7 disabled
// to avoid a second lossy conversion on adapters without those formats.
export async function initKitDevice(engine, descriptor) {
  descriptor.requiredFeatures = ['timestamp-query', 'texture-compression-astc', 'texture-compression-etc2'];
  for (;;) {
    try {
      await engine.initAsync();
      return;
    } catch (error) {
      // Only retry device acquisition. Never reinitialize a live device
      // after shader, canvas or other post-acquisition failures.
      const requested = descriptor.requiredFeatures;
      if (!engine.supportedExtensions || engine.enabledExtensions || !requested.length) throw error;
      descriptor.requiredFeatures =
        requested.length > 1 && requested.includes('timestamp-query') ? ['timestamp-query'] : [];
    }
  }
}
