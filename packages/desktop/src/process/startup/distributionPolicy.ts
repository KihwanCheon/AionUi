import type { App } from 'electron';

/** Keep the local desktop build independent of the standard installation. */
export function getDistributionPolicy(app: Pick<App, 'isPackaged' | 'name'>) {
  const local = app.isPackaged && app.name === 'AionUi Local';
  return { registerProtocol: !local, allowAutoUpdate: !local };
}
