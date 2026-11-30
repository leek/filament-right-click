import { test } from 'node:test';
import assert from 'node:assert/strict';

import { isPointInSubmenuSafeArea } from '../../resources/js/submenu-safe-area.js';

// Root menu column x 100–300. The "Active" row is y 100–132; its flyout opens
// level with it on the right and grows downward to y 300. "On Hold" sits
// directly under "Active" at y 132–164.
const activeRow = { left: 100, right: 300, top: 100, bottom: 132 };
const flyoutRight = { left: 302, right: 500, top: 100, bottom: 300 };
const leftActiveRow = { x: 250, y: 125 };

test('a diagonal path from the parent row toward a lower flyout item stays in the safe area', () => {
    // Crossing "On Hold" on the way to "Full-time" further down the flyout.
    assert.equal(isPointInSubmenuSafeArea({ x: 270, y: 140 }, leftActiveRow, flyoutRight, activeRow), true);
    assert.equal(isPointInSubmenuSafeArea({ x: 295, y: 190 }, leftActiveRow, flyoutRight, activeRow), true);
});

test('moving straight down to a sibling row leaves the safe area', () => {
    assert.equal(isPointInSubmenuSafeArea({ x: 250, y: 150 }, leftActiveRow, flyoutRight, activeRow), false);
    assert.equal(isPointInSubmenuSafeArea({ x: 252, y: 160 }, leftActiveRow, flyoutRight, activeRow), false);
});

test('moving away from the flyout leaves the safe area', () => {
    assert.equal(isPointInSubmenuSafeArea({ x: 240, y: 140 }, leftActiveRow, flyoutRight, activeRow), false);
});

test('a path aimed below the flyout leaves the safe area', () => {
    assert.equal(isPointInSubmenuSafeArea({ x: 290, y: 330 }, leftActiveRow, flyoutRight, activeRow), false);
});

test('a flyout flipped to the left is approached from its right edge', () => {
    const parentRow = { left: 600, right: 800, top: 100, bottom: 132 };
    const flyoutLeft = { left: 398, right: 598, top: 100, bottom: 300 };
    const origin = { x: 650, y: 125 };

    assert.equal(isPointInSubmenuSafeArea({ x: 630, y: 140 }, origin, flyoutLeft, parentRow), true);
    assert.equal(isPointInSubmenuSafeArea({ x: 670, y: 140 }, origin, flyoutLeft, parentRow), false);
});

test('missing geometry is never a safe area', () => {
    assert.equal(isPointInSubmenuSafeArea(null, leftActiveRow, flyoutRight, activeRow), false);
    assert.equal(isPointInSubmenuSafeArea({ x: 270, y: 140 }, null, flyoutRight, activeRow), false);
});
