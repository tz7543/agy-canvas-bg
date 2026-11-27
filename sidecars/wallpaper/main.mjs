import { join } from 'node:path';
import { pluginDataDir } from '../../lib/paths.mjs';
import { createSettingsStore } from '../../lib/settings.mjs';
import { createImageStore } from '../../lib/images.mjs';
import { startCdpHost } from '../../lib/cdp-host.mjs';
import { createAiTuner } from '../../lib/ai-tuner.mjs';
import { startWebUi } from '../../lib/web-ui.mjs';

const dataDir = pluginDataDir();
const settingsStore = createSettingsStore(dataDir);
const imageStore = createImageStore(dataDir);

const cdpHost = startCdpHost({
  settingsStore,
  imageStore,
  diagnosticsPath: join(dataDir, 'diagnostics.json')
});
const aiTuner = createAiTuner({
  dataDir,
  settingsStore,
  imageStore,
  cdpHost
});
const webUi = await startWebUi({ settingsStore, imageStore, cdpHost, aiTuner });

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  try {
    await cdpHost.stop();
  } catch {}
  try {
    await webUi.close();
  } catch {}
  process.exit(0);
}

process.on('SIGINT', () => { void shutdown(); });
process.on('SIGTERM', () => { void shutdown(); });
process.on('SIGHUP', () => { void shutdown(); });
