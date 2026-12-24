import { describe, expect, it } from 'vitest';
import { getDistributionPolicy } from '@/process/startup/distributionPolicy';

describe('desktop distribution policy', () => {
  const local = { isPackaged: true, name: 'AionUi Local' };
  const standard = { isPackaged: true, name: 'AionUi' };

  // Local release > Register the protocol
  // Keep the existing desktop application as the handler for aionui links.
  // Source: AC-AION-LOCAL-4
  it('leaves protocol registration to the standard distribution', () => {
    expect(getDistributionPolicy(local).registerProtocol).toBe(false);
    expect(getDistributionPolicy(standard).registerProtocol).toBe(true);
    expect(getDistributionPolicy({ ...local, isPackaged: false }).registerProtocol).toBe(true);
  });

  // Local release > Start automatic updates
  // Prevent an official update from replacing the local desktop application.
  // Source: AC-AION-LOCAL-5
  it('excludes only the packaged local distribution from the standard update channel', () => {
    expect(getDistributionPolicy(local).allowAutoUpdate).toBe(false);
    expect(getDistributionPolicy(standard).allowAutoUpdate).toBe(true);
    expect(getDistributionPolicy({ ...local, isPackaged: false }).allowAutoUpdate).toBe(true);
  });
});
