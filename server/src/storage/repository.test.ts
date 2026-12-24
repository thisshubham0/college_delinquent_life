import { describe, expect, it } from 'vitest';
import { InMemoryPlayerRepository } from './repository.js';

describe('InMemoryPlayerRepository', () => {
  it('loads default state, persists updates, inventory, quests, and transactions', async () => {
    const repo = new InMemoryPlayerRepository();
    const initial = await repo.loadOrCreatePlayer('u1', 'Aarav', { x: 0, z: 12, yaw: Math.PI });
    expect(initial.stats.money).toBe(500);
    expect(initial.z).toBe(12);

    await repo.savePlayerState('u1', {
      x: 15,
      y: 0,
      z: -42,
      yaw: 0.5,
      stats: { ...initial.stats, money: 440, xp: 50 },
    });
    await repo.setInventoryItem('u1', 'masala_dosa', 2);
    await repo.saveQuestProgress('u1', 'web_dev_quiz_1', 'completed', 90);
    await repo.recordTransaction({ userId: 'u1', kind: 'purchase', amount: -60, itemId: 'masala_dosa' });

    const reloaded = await repo.loadOrCreatePlayer('u1', 'Ignored', { x: 0, z: 0, yaw: 0 });
    expect(reloaded.x).toBe(15);
    expect(reloaded.z).toBe(-42);
    expect(reloaded.stats.money).toBe(440);
    expect(reloaded.stats.xp).toBe(50);
    expect(reloaded.inventory.masala_dosa).toBe(2);
    expect(reloaded.quests.web_dev_quiz_1).toEqual({ status: 'completed', score: 90 });
    expect(repo.getTransactionCount()).toBe(1);
  });

  it('saves, enforces ownership on storagePath, and deletes avatars cleanly', async () => {
    const repo = new InMemoryPlayerRepository();
    const badPath = await repo.saveAvatar('u1', {
      hairStyle: 'bob',
      outfitId: 'indigo',
      storagePath: 'other_user/face.webp',
      isPreset: false,
    });
    expect(badPath.storagePath).toBeNull();
    expect(badPath.isPreset).toBe(true);

    const saved = await repo.saveAvatar('u1', {
      hairStyle: 'ponytail',
      outfitId: 'sage',
      storagePath: 'u1/face.webp',
      consentAt: '2026-12-24T12:00:00Z',
      isPreset: false,
    });
    expect(saved.storagePath).toBe('u1/face.webp');

    const del = await repo.deleteAvatar('u1');
    expect(del.deletedStoragePath).toBe('u1/face.webp');

    const after = await repo.loadAvatar('u1');
    expect(after.storagePath).toBeNull();
    expect(after.isPreset).toBe(true);
    expect(after.hairStyle).toBe('short');
  });
});
