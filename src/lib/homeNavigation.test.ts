import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  HOME_NAV_REGISTRY,
  getInlineNavCapacity,
  partitionHomeNavItems,
  type HomeNavItemConfig,
} from './homeNavigation.ts';

describe('Home responsive header navigation architecture', () => {
  it('excludes Play and Public Rooms and prepares Tutorial, Themes, plus future feature slots', () => {
    const ids = HOME_NAV_REGISTRY.map((item) => item.id);
    assert.deepEqual(ids, ['tutorial', 'themes', 'leaderboard', 'rewards', 'shop', 'premium']);
    assert.ok(!ids.includes('play' as never));
    assert.ok(!ids.includes('public-rooms' as never));

    // Only functional features are enabled right now (no future placeholders or monetization)
    const enabledIds = HOME_NAV_REGISTRY.filter((item) => item.enabled).map((item) => item.id);
    assert.deepEqual(enabledIds, ['tutorial', 'themes', 'leaderboard']);

    const themesItem = HOME_NAV_REGISTRY.find((item) => item.id === 'themes');
    assert.equal(themesItem?.icon, 'palette');

    const leaderboardItem = HOME_NAV_REGISTRY.find((item) => item.id === 'leaderboard');
    assert.equal(leaderboardItem?.icon, 'trophy');
    assert.equal(leaderboardItem?.menuLabel, 'Leaderboard');
  });

  it('returns 0 inline items on mobile so no empty navigation row is rendered', () => {
    assert.equal(getInlineNavCapacity(360), 0);
    assert.equal(getInlineNavCapacity(390), 0);
    assert.equal(getInlineNavCapacity(767), 0);
    assert.ok(getInlineNavCapacity(768) >= 1);
    assert.equal(getInlineNavCapacity(1280, 976), 5);
  });

  it('keeps Tutorial, Themes, and Leaderboard inline on wide desktop and avoids duplicating them in hamburger overflow', () => {
    const noop = () => {};
    const desktop = partitionHomeNavItems({
      availableHandlers: {
        tutorial: noop,
        themes: noop,
        leaderboard: noop,
        rewards: noop,
        shop: noop,
        premium: noop,
      },
      maxInlineItems: getInlineNavCapacity(1280, 976),
    });

    assert.deepEqual(
      desktop.inlineItems.map((i) => i.id),
      ['tutorial', 'themes', 'leaderboard']
    );
    assert.deepEqual(desktop.overflowItems, []);
  });

  it('routes all active items including Leaderboard into hamburger overflow on mobile with zero inline items', () => {
    const noop = () => {};
    const mobile = partitionHomeNavItems({
      availableHandlers: { tutorial: noop, themes: noop, leaderboard: noop },
      maxInlineItems: getInlineNavCapacity(390),
    });

    assert.deepEqual(mobile.inlineItems, []);
    assert.deepEqual(
      mobile.overflowItems.map((i) => i.id),
      ['tutorial', 'themes', 'leaderboard']
    );
  });

  it('overflows future enabled features cleanly by priority with zero duplicates when width narrows', () => {
    const noop = () => {};
    const allEnabled: HomeNavItemConfig[] = HOME_NAV_REGISTRY.map((item) => ({
      ...item,
      enabled: true,
    }));
    const handlers = {
      tutorial: noop,
      themes: noop,
      leaderboard: noop,
      rewards: noop,
      shop: noop,
      premium: noop,
    };

    const tablet = partitionHomeNavItems({
      items: allEnabled,
      availableHandlers: handlers,
      maxInlineItems: getInlineNavCapacity(820, 760),
    });
    assert.deepEqual(
      tablet.inlineItems.map((i) => i.id),
      ['tutorial', 'themes']
    );
    assert.deepEqual(
      tablet.overflowItems.map((i) => i.id),
      ['leaderboard', 'rewards', 'shop', 'premium']
    );

    // Guarantee strictly disjoint sets (zero duplicates)
    const inlineSet = new Set(tablet.inlineItems.map((i) => i.id));
    for (const overflow of tablet.overflowItems) {
      assert.ok(!inlineSet.has(overflow.id));
    }

    const desktop = partitionHomeNavItems({
      items: allEnabled,
      availableHandlers: handlers,
      maxInlineItems: getInlineNavCapacity(1280, 976),
    });
    assert.deepEqual(
      desktop.inlineItems.map((i) => i.id),
      ['tutorial', 'themes', 'leaderboard', 'rewards', 'shop']
    );
    assert.deepEqual(
      desktop.overflowItems.map((i) => i.id),
      ['premium']
    );
  });
});
