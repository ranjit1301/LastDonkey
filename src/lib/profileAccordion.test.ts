import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DEFAULT_EXPANDED_PROFILE_SECTION,
  HISTORY_PAGE_SIZE,
  PROFILE_ACCORDION_ORDER,
  createInitialHistoryVisibleCounts,
  getNextHistoryVisibleLimit,
  paginateHistoryEntries,
  partitionCompletedHistory,
  toggleProfileAccordionSection,
  type ProfileAccordionSectionId,
} from './profileAccordion';
import {
  ProfileAccordionSection,
  ProfilePaginatedHistoryList,
} from '../components/ProfileAccordion';
import type { GameHistoryEntry, ProfileWithHistory } from '../server/profileStore';

function makeHistoryEntry(
  index: number,
  mode: 'online' | 'practice_bots',
  status: GameHistoryEntry['status'] = 'completed'
): GameHistoryEntry {
  const isOngoing = status === 'ongoing';
  return {
    matchId: `match-${mode}-${index}`,
    mode,
    status,
    roomCode: mode === 'online' ? `RM${String(index).padStart(4, '0')}` : null,
    tableName: `${mode === 'online' ? 'Online' : 'Practice'} Match #${index}`,
    difficulty: 'medium',
    playerCount: 4,
    tricksPlayed: 12,
    startedAt: 1_700_000_000_000 - index * 60_000,
    completedAt: isOngoing ? null : 1_700_000_050_000 - index * 60_000,
    donkeySeatPlayerId: isOngoing ? null : 'seat-donkey',
    donkeyName: isOngoing ? null : 'Babloo Uncle',
    endReason: isOngoing ? null : 'Babloo Uncle is the Last Donkey!',
    yourSeatPlayerId: 'seat-you',
    yourFinishOrder: isOngoing ? 1 : 2,
    yourStatus: isOngoing ? 'departed_safe' : 'finished_safe',
    outcome: isOngoing ? 'ongoing' : 'win',
    standings: [
      {
        seatPlayerId: 'seat-you',
        name: 'Asha',
        type: 'human',
        avatarId: 'chintu',
        avatarColor: '#365B40',
        finishOrder: isOngoing ? 1 : 2,
        isDonkey: false,
        removed: false,
        departedSafe: isOngoing,
        cardCount: 0,
      },
    ],
  };
}

function makeProfileFixture(onlineCount: number, practiceCount: number): ProfileWithHistory {
  const completedGames: GameHistoryEntry[] = [];
  let seq = 1;
  const maxPairs = Math.max(onlineCount, practiceCount);
  for (let i = 0; i < maxPairs; i += 1) {
    if (i < onlineCount) {
      completedGames.push(makeHistoryEntry(seq++, 'online', 'completed'));
    }
    if (i < practiceCount) {
      completedGames.push(makeHistoryEntry(seq++, 'practice_bots', 'completed'));
    }
  }

  return {
    profile: {
      playerId: 'LD-PLAYER-9999',
      nickname: 'Asha',
      avatarId: 'chintu',
      isGuest: true,
      authProvider: null,
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_100_000,
    },
    onlineStats: {
      gamesPlayed: onlineCount,
      wins: Math.ceil(onlineCount * 0.6),
      losses: Math.floor(onlineCount * 0.4),
      winPercentage:
        onlineCount > 0 ? Math.round((Math.ceil(onlineCount * 0.6) / onlineCount) * 100) : 0,
    },
    practiceStats: {
      gamesPlayed: practiceCount,
      wins: Math.ceil(practiceCount * 0.75),
      losses: Math.floor(practiceCount * 0.25),
      winPercentage:
        practiceCount > 0 ? Math.round((Math.ceil(practiceCount * 0.75) / practiceCount) * 100) : 0,
    },
    ongoingGames: [makeHistoryEntry(901, 'online', 'ongoing')],
    completedGames,
  };
}

describe('Profile Screen Accordion & History Pagination', () => {
  it('defines all 5 accordion sections and enforces single-open expand/collapse transitions', () => {
    assert.deepEqual(PROFILE_ACCORDION_ORDER, [
      'statistics',
      'ongoing',
      'completed',
      'online_history',
      'practice_history',
    ]);
    assert.equal(DEFAULT_EXPANDED_PROFILE_SECTION, 'statistics');

    let active: ProfileAccordionSectionId | null = DEFAULT_EXPANDED_PROFILE_SECTION;

    // Opening Completed collapses Statistics (only one open at a time)
    active = toggleProfileAccordionSection(active, 'completed');
    assert.equal(active, 'completed');

    // Opening Online Competitive History collapses Completed
    active = toggleProfileAccordionSection(active, 'online_history');
    assert.equal(active, 'online_history');

    // Clicking the currently open section collapses it so all sections are closed
    active = toggleProfileAccordionSection(active, 'online_history');
    assert.equal(active, null);

    // Clicking Practice vs Bots History expands it from all-collapsed state
    active = toggleProfileAccordionSection(active, 'practice_history');
    assert.equal(active, 'practice_history');
  });

  it('partitions completed history into All, Online Competitive, and Practice vs Bots without losing records', () => {
    const fixture = makeProfileFixture(14, 9);
    const { allCompleted, onlineCompleted, practiceCompleted } = partitionCompletedHistory(
      fixture.completedGames
    );

    assert.equal(allCompleted.length, 23);
    assert.equal(onlineCompleted.length, 14);
    assert.equal(practiceCompleted.length, 9);
    assert.equal(onlineCompleted.every((g) => g.mode === 'online'), true);
    assert.equal(practiceCompleted.every((g) => g.mode === 'practice_bots'), true);
    // Exact latest-first order preserved
    assert.equal(allCompleted[0].matchId, fixture.completedGames[0].matchId);
    assert.equal(allCompleted[22].matchId, fixture.completedGames[22].matchId);
  });

  it('paginates Completed Game History 10 at a time and reveals 10 more on each Load More step', () => {
    const fixture = makeProfileFixture(15, 10); // 25 completed games
    const counts = createInitialHistoryVisibleCounts();
    assert.equal(counts.completed, HISTORY_PAGE_SIZE);
    assert.equal(HISTORY_PAGE_SIZE, 10);

    // Page 1: latest 10 shown, 15 remaining, next batch 10
    const page1 = paginateHistoryEntries(fixture.completedGames, counts.completed);
    assert.equal(page1.visibleCount, 10);
    assert.equal(page1.remainingCount, 15);
    assert.equal(page1.hasMore, true);
    assert.equal(page1.nextBatchCount, 10);
    assert.equal(page1.visibleEntries[0].matchId, fixture.completedGames[0].matchId);
    assert.equal(page1.visibleEntries[9].matchId, fixture.completedGames[9].matchId);

    // Click Load More #1 -> 20 visible, 5 remaining
    const limit2 = getNextHistoryVisibleLimit(counts.completed, fixture.completedGames.length);
    assert.equal(limit2, 20);
    const page2 = paginateHistoryEntries(fixture.completedGames, limit2);
    assert.equal(page2.visibleCount, 20);
    assert.equal(page2.remainingCount, 5);
    assert.equal(page2.hasMore, true);
    assert.equal(page2.nextBatchCount, 5);

    // Click Load More #2 -> all 25 visible, Load More disappears
    const limit3 = getNextHistoryVisibleLimit(limit2, fixture.completedGames.length);
    assert.equal(limit3, 25);
    const page3 = paginateHistoryEntries(fixture.completedGames, limit3);
    assert.equal(page3.visibleCount, 25);
    assert.equal(page3.remainingCount, 0);
    assert.equal(page3.hasMore, false);
    assert.equal(page3.nextBatchCount, 0);

    // Lists with <= 10 items have hasMore = false immediately
    const smallSlice = paginateHistoryEntries(fixture.completedGames.slice(0, 8), 10);
    assert.equal(smallSlice.visibleCount, 8);
    assert.equal(smallSlice.hasMore, false);
  });

  it('renders ProfileAccordionSection with clear dropdown arrow rotation, ARIA state, and collapsed/expanded content visibility', () => {
    const collapsedHtml = renderToStaticMarkup(
      React.createElement(
        ProfileAccordionSection,
        {
          sectionId: 'completed',
          title: 'Completed Game History',
          icon: React.createElement('span', null, 'icon'),
          count: 23,
          isExpanded: false,
          onToggle: () => {},
          testId: 'completed-games-section',
        },
        React.createElement('div', null, 'Hidden History Body')
      )
    );

    assert.match(collapsedHtml, /data-testid="completed-games-section"[^>]*data-expanded="false"/);
    assert.match(collapsedHtml, /data-testid="accordion-toggle-completed"[^>]*aria-expanded="false"/);
    assert.match(collapsedHtml, /Completed Game History/);
    assert.match(collapsedHtml, /\(23\)/);
    assert.equal(collapsedHtml.includes('data-testid="accordion-panel-completed"'), false);
    assert.equal(collapsedHtml.includes('Hidden History Body'), false);
    assert.equal(collapsedHtml.includes('rotate-180'), false);

    const expandedHtml = renderToStaticMarkup(
      React.createElement(
        ProfileAccordionSection,
        {
          sectionId: 'completed',
          title: 'Completed Game History',
          icon: React.createElement('span', null, 'icon'),
          count: 23,
          isExpanded: true,
          onToggle: () => {},
          testId: 'completed-games-section',
        },
        React.createElement('div', null, 'Visible History Body')
      )
    );

    assert.match(expandedHtml, /data-testid="completed-games-section"[^>]*data-expanded="true"/);
    assert.match(expandedHtml, /data-testid="accordion-toggle-completed"[^>]*aria-expanded="true"/);
    assert.match(expandedHtml, /data-testid="accordion-panel-completed"/);
    assert.match(expandedHtml, /Visible History Body/);
    assert.equal(expandedHtml.includes('rotate-180'), true);
  });

  it('renders ProfilePaginatedHistoryList with latest 10 games initially, then reveals 10 more on Load More until all games are shown', () => {
    const fixture = makeProfileFixture(14, 9); // 23 completed games
    const renderEntry = (entry: GameHistoryEntry) =>
      React.createElement('div', { key: entry.matchId }, entry.tableName);

    // Initial render: 10 visible + Load More (10 more · 13 remaining)
    const htmlPage1 = renderToStaticMarkup(
      React.createElement(ProfilePaginatedHistoryList, {
        sectionId: 'completed',
        entries: fixture.completedGames,
        visibleLimit: HISTORY_PAGE_SIZE,
        emptyMessage: 'Empty',
        onLoadMore: () => {},
        renderEntry,
      })
    );

    assert.match(htmlPage1, /Showing latest 10 of 23 games/);
    assert.match(htmlPage1, /data-testid="load-more-completed"/);
    assert.match(htmlPage1, /Load More \(10 more · 13 remaining\)/);
    assert.equal(htmlPage1.includes(fixture.completedGames[0].tableName!), true);
    assert.equal(htmlPage1.includes(fixture.completedGames[9].tableName!), true);
    assert.equal(htmlPage1.includes(fixture.completedGames[10].tableName!), false);

    // After first Load More click: 20 visible + Load More (3 more · 3 remaining)
    const htmlPage2 = renderToStaticMarkup(
      React.createElement(ProfilePaginatedHistoryList, {
        sectionId: 'completed',
        entries: fixture.completedGames,
        visibleLimit: getNextHistoryVisibleLimit(10, fixture.completedGames.length),
        emptyMessage: 'Empty',
        onLoadMore: () => {},
        renderEntry,
      })
    );

    assert.match(htmlPage2, /Showing latest 20 of 23 games/);
    assert.match(htmlPage2, /Load More \(3 more · 3 remaining\)/);
    assert.equal(htmlPage2.includes(fixture.completedGames[19].tableName!), true);
    assert.equal(htmlPage2.includes(fixture.completedGames[20].tableName!), false);

    // After second Load More click: all 23 visible and Load More button hidden
    const htmlPage3 = renderToStaticMarkup(
      React.createElement(ProfilePaginatedHistoryList, {
        sectionId: 'completed',
        entries: fixture.completedGames,
        visibleLimit: getNextHistoryVisibleLimit(20, fixture.completedGames.length),
        emptyMessage: 'Empty',
        onLoadMore: () => {},
        renderEntry,
      })
    );

    assert.match(htmlPage3, /Showing latest 23 of 23 games/);
    assert.equal(htmlPage3.includes(fixture.completedGames[22].tableName!), true);
    assert.equal(htmlPage3.includes('data-testid="load-more-completed"'), false);
  });

  it('renders empty state cleanly and suppresses Load More when a mode-filtered list has <= 10 games', () => {
    const fixture = makeProfileFixture(12, 4);
    const { onlineCompleted, practiceCompleted } = partitionCompletedHistory(
      fixture.completedGames
    );
    const renderEntry = (entry: GameHistoryEntry) =>
      React.createElement('div', { key: entry.matchId }, entry.tableName);

    const onlineHtml = renderToStaticMarkup(
      React.createElement(ProfilePaginatedHistoryList, {
        sectionId: 'online_history',
        entries: onlineCompleted,
        visibleLimit: HISTORY_PAGE_SIZE,
        emptyMessage: 'No online games',
        onLoadMore: () => {},
        renderEntry,
      })
    );
    assert.match(onlineHtml, /Showing latest 10 of 12 games/);
    assert.match(onlineHtml, /data-testid="load-more-online_history"/);
    assert.equal(onlineHtml.includes('Practice Match #'), false);

    const practiceHtml = renderToStaticMarkup(
      React.createElement(ProfilePaginatedHistoryList, {
        sectionId: 'practice_history',
        entries: practiceCompleted,
        visibleLimit: HISTORY_PAGE_SIZE,
        emptyMessage: 'No practice games',
        onLoadMore: () => {},
        renderEntry,
      })
    );
    assert.equal(practiceHtml.includes('Online Match #'), false);
    assert.equal(practiceHtml.includes('Practice Match #'), true);
    assert.equal(practiceHtml.includes('data-testid="load-more-practice_history"'), false);

    const emptyHtml = renderToStaticMarkup(
      React.createElement(ProfilePaginatedHistoryList, {
        sectionId: 'practice_history',
        entries: [],
        visibleLimit: HISTORY_PAGE_SIZE,
        emptyMessage: 'No practice games yet.',
        onLoadMore: () => {},
        renderEntry,
      })
    );
    assert.match(emptyHtml, /No practice games yet\./);
  });
});
