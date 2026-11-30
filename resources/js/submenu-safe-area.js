/**
 * Pointer "safe area" for nested flyouts: the triangle between where the
 * pointer left a submenu parent row and the near edge of that row's open
 * flyout. While the pointer travels inside it, the user is heading for the
 * flyout, so sibling rows it crosses must not take over yet.
 */

// Slack on the flyout's top and bottom corners, so a path that grazes the
// flyout's first or last row still counts as heading for it.
const edgePadding = 8;

/**
 * @param {{ x: number, y: number }} point Current pointer position.
 * @param {{ x: number, y: number }} origin Where the pointer left the parent row.
 * @param {{ left: number, right: number, top: number, bottom: number }} flyoutRect
 * @param {{ left: number, right: number }} parentRect The parent row's rect.
 * @returns {boolean}
 */
export function isPointInSubmenuSafeArea(point, origin, flyoutRect, parentRect) {
    if (! point || ! origin || ! flyoutRect || ! parentRect) {
        return false;
    }

    // A flyout flipped to the left of its parent is approached from its right edge.
    const opensRight = flyoutRect.left >= (parentRect.left + parentRect.right) / 2;
    const edgeX = opensRight ? flyoutRect.left : flyoutRect.right;

    // Moving away from the flyout horizontally is never heading for it.
    if (opensRight ? point.x < origin.x : point.x > origin.x) {
        return false;
    }

    return isPointInTriangle(
        point,
        origin,
        { x: edgeX, y: flyoutRect.top - edgePadding },
        { x: edgeX, y: flyoutRect.bottom + edgePadding },
    );
}

function isPointInTriangle(point, a, b, c) {
    const d1 = cross(point, a, b);
    const d2 = cross(point, b, c);
    const d3 = cross(point, c, a);

    const hasNegative = d1 < 0 || d2 < 0 || d3 < 0;
    const hasPositive = d1 > 0 || d2 > 0 || d3 > 0;

    return ! (hasNegative && hasPositive);
}

function cross(p, a, b) {
    return (p.x - b.x) * (a.y - b.y) - (a.x - b.x) * (p.y - b.y);
}
