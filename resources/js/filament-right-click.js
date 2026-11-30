import { isPointInSubmenuSafeArea } from './submenu-safe-area.js';

;(function () {
    const interactiveSelector = [
        'button',
        'input',
        'select',
        'textarea',
        'summary',
        '[contenteditable="true"]',
        '[role="button"]',
        '[role="menuitem"]',
        '[wire\\:click]',
        '[x-on\\:click]',
        '[data-filament-right-click-ignore]',
    ].join(',');

    const flowforgeInteractiveSelector = [
        'button',
        'input',
        'select',
        'textarea',
        'summary',
        '[contenteditable="true"]',
        '[role="button"]',
        '[role="menuitem"]',
        '[data-filament-right-click-ignore]',
    ].join(',');

    const recordRowSelector = '.fi-ta-record, .fi-ta-row';
    const flowforgeCardSelector = '.flowforge-card[data-card-id]';
    const configuredTableSelector = [
        '[data-filament-right-click-record-config]',
        '[data-filament-right-click-bulk-config]',
        '[data-filament-right-click-config]',
    ].join(',');
    const configuredFlowforgeBoardSelector = '[data-filament-right-click-flowforge-card-config]';
    const triggerSelector = '[data-filament-right-click-trigger]';
    const configuredSurfaceSelector = [
        configuredTableSelector,
        configuredFlowforgeBoardSelector,
    ].join(',');

    // How long a sibling row crossed on the way into an open flyout waits
    // before it takes over. Pausing on it, or leaving the safe area, switches.
    const submenuIntentDelay = 300;

    const state = {
        activeIndex: -1,
        activePanel: null,
        contextType: null,
        items: [],
        lastContext: null,
        menu: null,
        open: false,
        openSubmenus: [],
        recordKey: null,
        surface: null,
        target: null,
        trigger: null,
        submenuCloseTimer: null,
        pendingHover: null,
        pendingHoverTimer: null,
        pointer: null,
        safeAreaOrigin: null,
    };

    let listenersBound = false;

    function init(root = document) {
        ensureMenu();
        bindListeners();

        const surfaces = root.matches?.(configuredSurfaceSelector)
            ? [root]
            : Array.from(root.querySelectorAll?.(configuredSurfaceSelector) || []);

        surfaces.forEach(surface => {
            surface.dataset.filamentRightClickReady = 'true';
        });
    }

    function bindListeners() {
        if (listenersBound) {
            return;
        }

        document.addEventListener('contextmenu', handleContextMenu);
        document.addEventListener('click', handleTriggerClick, true);
        document.addEventListener('pointerover', rememberRow);
        document.addEventListener('pointermove', handlePointerMove, { passive: true });
        document.addEventListener('focusin', rememberRow);
        document.addEventListener('click', handleDocumentClick);
        document.addEventListener('keydown', handleKeyDown);
        window.addEventListener('resize', closeMenu);
        window.addEventListener('scroll', closeMenu, true);
        document.addEventListener('livewire:navigated', closeMenu);

        listenersBound = true;
    }

    function ensureMenu() {
        if (state.menu?.isConnected) {
            return state.menu;
        }

        const menu = document.createElement('div');
        menu.className = 'fi-right-click-menu';
        menu.hidden = true;
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-orientation', 'vertical');
        document.body.appendChild(menu);

        state.menu = menu;

        return menu;
    }

    function handleContextMenu(event) {
        const context = resolveContext(event.target);

        if (! context || isInteractiveTarget(event.target, context)) {
            return;
        }

        const items = visibleItems(context);

        if (! hasItems(items)) {
            return;
        }

        event.preventDefault();
        event.stopPropagation();

        openMenu({
            context,
            items,
            x: event.clientX,
            y: event.clientY,
        });
    }

    // A trigger button inside a row or card (a "…" menu) opens the same menu,
    // anchored under the button. Capture phase: rows and cards often stop
    // their clicks from bubbling.
    function handleTriggerClick(event) {
        const trigger = event.target instanceof Element ? event.target.closest(triggerSelector) : null;

        if (! trigger) {
            return;
        }

        event.preventDefault();
        event.stopPropagation();

        if (state.open && state.trigger === trigger) {
            closeMenu();

            return;
        }

        const context = resolveContext(trigger);
        const items = context ? visibleItems(context) : [];

        if (! context || ! hasItems(items)) {
            return;
        }

        const rect = trigger.getBoundingClientRect();

        // Right-aligned under the button by default, like Filament's own
        // action dropdowns; `data-filament-right-click-trigger="start"` aligns left.
        const alignStart = trigger.getAttribute('data-filament-right-click-trigger') === 'start';

        openMenu({
            context,
            items,
            x: alignStart ? rect.left : rect.right,
            y: rect.bottom + 4,
            // Enter or Space on the button reports no pointer position.
            paintActive: event.detail === 0,
            trigger,
            alignEnd: ! alignStart,
        });
    }

    // The last-hovered row may have been morphed since (a new menu payload,
    // new per-row state), so read it again rather than trusting the snapshot.
    function refreshContext(context) {
        if (! context?.target?.isConnected) {
            return null;
        }

        return resolveContext(context.target) || null;
    }

    function rememberRow(event) {
        const context = resolveContext(event.target);

        if (! context) {
            return;
        }

        state.lastContext = context;
    }

    function handleDocumentClick(event) {
        if (! state.open) {
            return;
        }

        if (state.menu.contains(event.target) || state.openSubmenus.some(panel => panel.contains(event.target))) {
            return;
        }

        closeMenu();
    }

    function handleKeyDown(event) {
        if (state.open) {
            handleOpenMenuKeyDown(event);

            return;
        }

        if (! isContextMenuKey(event)) {
            return;
        }

        const context = resolveContext(event.target) || refreshContext(state.lastContext);
        const items = context ? visibleItems(context) : [];

        if (! context || ! hasItems(items)) {
            return;
        }

        event.preventDefault();

        const rect = context.target.getBoundingClientRect();

        openMenu({
            context,
            items,
            x: rect.left + 16,
            y: rect.top + Math.min(rect.height - 8, 24),
            paintActive: true,
        });
    }

    function handleOpenMenuKeyDown(event) {
        cancelPendingHover();

        if (event.key === 'Escape') {
            event.preventDefault();

            if (state.openSubmenus.length) {
                closeDeepestSubmenu({ focusParent: true });

                return;
            }

            closeMenu();

            return;
        }

        if (event.key === 'ArrowDown') {
            event.preventDefault();
            focusRelativeItem(1);

            return;
        }

        if (event.key === 'ArrowUp') {
            event.preventDefault();
            focusRelativeItem(-1);

            return;
        }

        if (event.key === 'Home') {
            event.preventDefault();
            focusItem(0);

            return;
        }

        if (event.key === 'End') {
            event.preventDefault();
            focusItem(getPanelButtons().length - 1);

            return;
        }

        if (event.key === 'ArrowRight') {
            const button = getPanelButtons()[state.activeIndex];

            if (button?.dataset.submenu === 'true') {
                event.preventDefault();
                openSubmenuFromButton(button, { focusFirst: true });
            }

            return;
        }

        if (event.key === 'ArrowLeft') {
            if (state.openSubmenus.length) {
                event.preventDefault();
                closeDeepestSubmenu({ focusParent: true });
            }

            return;
        }

        if (event.key === 'Enter' || event.key === ' ') {
            const button = getPanelButtons()[state.activeIndex];

            if (! button) {
                return;
            }

            event.preventDefault();

            if (button.dataset.submenu === 'true') {
                openSubmenuFromButton(button, { focusFirst: true });

                return;
            }

            button.click();
        }
    }

    function isContextMenuKey(event) {
        return event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10');
    }

    function resolveContext(target) {
        if (! (target instanceof Element)) {
            return null;
        }

        return resolveTableContext(target) || resolveFlowforgeContext(target);
    }

    function resolveTableContext(target) {
        const row = target.closest(recordRowSelector);

        if (! row) {
            return null;
        }

        const surface = findEnabledTable(row);
        const recordKey = parseRecordKey(row);
        const config = surface && recordKey ? resolveConfigForRow(surface, recordKey) : null;

        if (! surface || ! config || ! recordKey) {
            return null;
        }

        return {
            type: 'table',
            surface,
            target: row,
            recordKey,
            config,
        };
    }

    function resolveFlowforgeContext(target) {
        const card = target.closest(flowforgeCardSelector);

        if (! card) {
            return null;
        }

        const surface = findEnabledFlowforgeBoard(card);
        const recordKey = card.dataset.cardId;
        const config = surface && recordKey ? getConfig(surface, 'flowforge-card') : null;

        if (! surface || ! config || ! recordKey) {
            return null;
        }

        return {
            type: 'flowforge',
            surface,
            target: card,
            recordKey,
            config,
        };
    }

    function findEnabledTable(element) {
        return element.closest(configuredTableSelector);
    }

    function findEnabledFlowforgeBoard(element) {
        return element.closest(configuredFlowforgeBoardSelector);
    }

    function isInteractiveTarget(target, context) {
        if (! (target instanceof Element)) {
            return false;
        }

        if (target.closest('[data-filament-right-click-ignore]')) {
            return true;
        }

        const interactive = target.closest(context?.type === 'flowforge'
            ? flowforgeInteractiveSelector
            : interactiveSelector);

        if (! interactive) {
            return false;
        }

        return ! interactive.matches('a');
    }

    function parseRecordKey(row) {
        const wireKey = row.getAttribute('wire:key');

        if (! wireKey) {
            return null;
        }

        const match = wireKey.match(/\.table\.records\.(.+)$/);

        return match?.[1] ?? null;
    }

    function resolveConfigForRow(table, recordKey) {
        const bulkConfig = getConfig(table, 'bulk');

        if (bulkConfig && hasItems(bulkConfig.items) && isRecordSelected(table, recordKey)) {
            return bulkConfig;
        }

        return getConfig(table, 'record');
    }

    function getConfig(surface, target) {
        const encodedConfig = target === 'bulk'
            ? surface.dataset.filamentRightClickBulkConfig
            : (target === 'flowforge-card'
                ? surface.dataset.filamentRightClickFlowforgeCardConfig
                : (surface.dataset.filamentRightClickRecordConfig || surface.dataset.filamentRightClickConfig));

        if (! encodedConfig) {
            return null;
        }

        const cacheScope = target === 'bulk'
            ? 'Bulk'
            : (target === 'flowforge-card' ? 'FlowforgeCard' : 'Record');
        const encodedCacheKey = `_filamentRightClick${cacheScope}EncodedConfig`;
        const configCacheKey = `_filamentRightClick${cacheScope}Config`;

        if (surface[encodedCacheKey] === encodedConfig) {
            return surface[configCacheKey];
        }

        try {
            const bytes = Uint8Array.from(atob(encodedConfig), character => character.charCodeAt(0));
            const config = JSON.parse(new TextDecoder().decode(bytes));

            surface[encodedCacheKey] = encodedConfig;
            surface[configCacheKey] = config;

            return config;
        } catch (error) {
            return null;
        }
    }

    // Entries that mirror a row action (`mirrors` in the payload) only show on
    // rows that render that action: Filament keys every rendered action
    // `<component>.actions.<name>.<hash>`, and a hidden or unauthorized action
    // is not rendered at all — so the row itself says what it can do.
    function visibleItems(context) {
        let items = context.config.items;

        if (context.type === 'table' && context.target && hasMirrored(items)) {
            items = pruneSeparators(filterMirrored(items, context));
        }

        return applyTargetState(items, context.target);
    }

    // A row or card may say which entries it allows and which are disabled:
    // `data-filament-right-click-visible-actions` lists the action names to
    // keep, and `data-filament-right-click-disabled-actions` maps names to the
    // reason they cannot run (or null). The server knows both per record;
    // the menu payload is one per surface.
    function applyTargetState(items, target) {
        if (! (target instanceof Element)) {
            return items;
        }

        const visible = target.hasAttribute('data-filament-right-click-visible-actions')
            ? new Set((target.getAttribute('data-filament-right-click-visible-actions') || '').split(',').filter(Boolean))
            : null;
        const disabled = parseDisabledActions(target.getAttribute('data-filament-right-click-disabled-actions'));

        if (! visible && ! disabled) {
            return items;
        }

        return pruneSeparators(filterTargetState(items, visible, disabled));
    }

    function parseDisabledActions(encoded) {
        if (! encoded) {
            return null;
        }

        try {
            const parsed = JSON.parse(encoded);

            return parsed && typeof parsed === 'object' && ! Array.isArray(parsed) ? parsed : null;
        } catch (error) {
            return null;
        }
    }

    function filterTargetState(items, visible, disabled) {
        if (! Array.isArray(items)) {
            return [];
        }

        return items.reduce((kept, item) => {
            if (item.type === 'item') {
                if (visible && ! visible.has(item.action)) {
                    return kept;
                }

                if (disabled && Object.prototype.hasOwnProperty.call(disabled, item.action)) {
                    kept.push({ ...item, disabled: true, disabledReason: disabled[item.action] || null });

                    return kept;
                }

                kept.push(item);

                return kept;
            }

            if (item.type === 'section' || item.type === 'submenu') {
                const children = pruneSeparators(filterTargetState(item.items, visible, disabled));

                if (hasItems(children)) {
                    kept.push({ ...item, items: children });
                }

                return kept;
            }

            kept.push(item);

            return kept;
        }, []);
    }

    function hasMirrored(items) {
        return Array.isArray(items) && items.some(item => item.mirrors || hasMirrored(item.items));
    }

    function filterMirrored(items, context) {
        if (! Array.isArray(items)) {
            return [];
        }

        return items.reduce((kept, item) => {
            if (item.type === 'item' && item.mirrors && ! rowRendersAction(context, item.mirrors)) {
                return kept;
            }

            if (item.type === 'section' || item.type === 'submenu') {
                const children = pruneSeparators(filterMirrored(item.items, context));

                if (hasItems(children)) {
                    kept.push({ ...item, items: children });
                }

                return kept;
            }

            kept.push(item);

            return kept;
        }, []);
    }

    function rowRendersAction(context, action) {
        const needle = `.actions.${action}.`;

        return Array.from(context.target.querySelectorAll('[wire\\:key]'))
            .some(element => (element.getAttribute('wire:key') || '').includes(needle));
    }

    function pruneSeparators(items) {
        const result = [];

        items.forEach(item => {
            if (item.type === 'separator' && (result.length === 0 || result[result.length - 1].type === 'separator')) {
                return;
            }

            result.push(item);
        });

        while (result.length > 0 && result[result.length - 1].type === 'separator') {
            result.pop();
        }

        return result;
    }

    function hasItems(items) {
        return Array.isArray(items) && items.some(item => {
            if (item.type === 'item') {
                return true;
            }

            if (item.type === 'section' || item.type === 'submenu') {
                return hasItems(item.items);
            }

            return false;
        });
    }

    function openMenu({ context, items, x, y, paintActive = false, trigger = null, alignEnd = false }) {
        const menu = ensureMenu();

        clearSubmenuCloseTimer();
        closeAllSubmenus();

        state.surface = context.surface;
        state.target = context.target;
        state.recordKey = context.recordKey;
        state.contextType = context.type;
        state.items = flattenLeafItems(items);
        state.activeIndex = -1;
        state.activePanel = menu;
        state.open = true;
        state.lastContext = context;

        if (state.trigger && state.trigger !== trigger) {
            state.trigger.setAttribute('aria-expanded', 'false');
        }

        state.trigger = trigger;

        trigger?.setAttribute('aria-expanded', 'true');

        renderMenu(menu, items);

        menu.hidden = false;
        menu.classList.add('fi-open');

        positionMenu(menu, x, y, { alignEnd });
        // Pointer open: focus for a11y without painting. Keyboard open (ContextMenu /
        // Shift+F10): paint so the active row is obvious immediately.
        focusItem(0, { paint: paintActive });
    }

    function renderMenu(menu, entries) {
        menu.innerHTML = '';

        entries.forEach(entry => renderEntry(menu, entry));
    }

    function renderEntry(container, entry) {
        if (entry.type === 'separator') {
            const separator = document.createElement('div');
            separator.className = 'fi-right-click-menu-separator';
            separator.setAttribute('role', 'separator');
            container.appendChild(separator);

            return;
        }

        if (entry.type === 'section') {
            const section = document.createElement('div');
            section.className = 'fi-right-click-menu-section';

            if (entry.label) {
                const label = document.createElement('div');
                label.className = 'fi-right-click-menu-section-label';
                label.textContent = entry.label;
                section.appendChild(label);
            }

            if (Array.isArray(entry.items)) {
                entry.items.forEach(item => renderEntry(section, item));
            }

            container.appendChild(section);

            return;
        }

        if (entry.type === 'submenu') {
            renderSubmenuParent(container, entry);

            return;
        }

        if (entry.type !== 'item') {
            return;
        }

        const button = createMenuButton(entry);
        button.addEventListener('click', () => {
            if (! entry.disabled) {
                triggerItem(entry);
            }
        });
        button.addEventListener('pointerenter', event => {
            hoverRow(event, button, () => {
                // Close sibling flyouts when hovering a plain leaf in the same panel.
                closeSubmenusDeeperThan(owningPanel(button));
                paintActiveButton(button);
            });
        });

        container.appendChild(button);
    }

    function renderSubmenuParent(container, entry) {
        const button = createMenuButton({
            ...entry,
            action: null,
        }, { isSubmenu: true });

        button.dataset.submenu = 'true';
        button.setAttribute('aria-haspopup', 'menu');
        button.setAttribute('aria-expanded', 'false');

        // Trailing chevron marks a flyout parent. Width/height are on the SVG
        // itself so the glyph stays visible even if package CSS loads late.
        const chevron = document.createElement('span');
        chevron.className = 'fi-right-click-menu-item-chevron';
        chevron.setAttribute('aria-hidden', 'true');
        chevron.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" width="16" height="16" fill="currentColor" class="fi-right-click-menu-chevron-icon" focusable="false"><path fill-rule="evenodd" d="M7.21 14.77a.75.75 0 0 1 .02-1.06L11.168 10 7.23 6.29a.75.75 0 1 1 1.04-1.08l4.5 4.25a.75.75 0 0 1 0 1.08l-4.5 4.25a.75.75 0 0 1-1.06-.02Z" clip-rule="evenodd"/></svg>';
        button.appendChild(chevron);

        button._submenuEntry = entry;
        button.addEventListener('pointerenter', event => {
            hoverRow(event, button, () => {
                clearSubmenuCloseTimer();
                paintActiveButton(button);
                openSubmenuFromButton(button, { focusFirst: false });
            });
        });

        // Apex of the safe area toward this row's flyout.
        button.addEventListener('pointerleave', event => {
            state.safeAreaOrigin = { x: event.clientX, y: event.clientY, button };
        });

        button.addEventListener('click', event => {
            event.preventDefault();
            paintActiveButton(button);
            openSubmenuFromButton(button, { focusFirst: true });
        });

        container.appendChild(button);
    }

    function createMenuButton(entry, { isSubmenu = false } = {}) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'fi-right-click-menu-item';
        button.setAttribute('role', 'menuitem');
        button.tabIndex = -1;

        if (! isSubmenu && entry.action) {
            button.dataset.action = entry.action;
            button.dataset.target = entry.target || 'record';
        }

        if (entry.color) {
            button.classList.add(`fi-color-${entry.color}`);
        }

        if (entry.disabled) {
            button.classList.add('fi-disabled');
            button.setAttribute('aria-disabled', 'true');

            if (entry.disabledReason) {
                button.title = entry.disabledReason;
            }
        }

        if (entry.icon) {
            const icon = document.createElement('span');
            icon.className = 'fi-right-click-menu-item-icon-ctn';
            icon.innerHTML = entry.icon;
            button.appendChild(icon);
        }

        const label = document.createElement('span');
        label.className = 'fi-right-click-menu-item-label';
        label.textContent = entry.label || entry.action || '';
        button.appendChild(label);

        return button;
    }

    function openSubmenuFromButton(button, { focusFirst = false } = {}) {
        const entry = button._submenuEntry;

        if (! entry || ! Array.isArray(entry.items) || ! hasItems(entry.items)) {
            return;
        }

        // Resolved now, not at render time: a row inside a section is rendered
        // before the section is attached to its panel.
        const parentPanel = owningPanel(button);

        // Close any open flyouts that are not ancestors of this parent.
        closeSubmenusDeeperThan(parentPanel);

        // Re-open of the same parent: keep existing flyout.
        const existing = state.openSubmenus.find(panel => panel._submenuParentButton === button);

        if (existing) {
            state.activePanel = existing;
            button.setAttribute('aria-expanded', 'true');

            if (focusFirst) {
                focusItem(0);
            }

            return;
        }

        const flyout = document.createElement('div');
        flyout.className = 'fi-right-click-menu fi-right-click-submenu';
        flyout.setAttribute('role', 'menu');
        flyout.setAttribute('aria-orientation', 'vertical');
        flyout._submenuParentButton = button;
        flyout._submenuParentPanel = parentPanel;

        entry.items.forEach(item => renderEntry(flyout, item));

        document.body.appendChild(flyout);
        state.openSubmenus.push(flyout);
        state.activePanel = flyout;
        button.setAttribute('aria-expanded', 'true');
        button.classList.add('fi-submenu-open');

        positionSubmenu(flyout, button);

        flyout.addEventListener('pointerenter', () => {
            clearSubmenuCloseTimer();
            cancelPendingHover();
            // Arrived: a later trip back out toward the parent panel is not
            // heading for this flyout.
            state.safeAreaOrigin = null;
        });

        flyout.addEventListener('pointerleave', event => {
            scheduleSubmenuClose(event, flyout);
        });

        button.addEventListener('pointerleave', event => {
            scheduleSubmenuClose(event, flyout);
        }, { once: false });

        if (focusFirst) {
            focusItem(0);
        }
    }

    /**
     * Run a row's hover behaviour now, unless the pointer is crossing it on
     * its way into the panel's open flyout: then hold it until the pointer
     * pauses (`submenuIntentDelay`) or leaves the safe area.
     */
    function hoverRow(event, button, activate) {
        cancelPendingHover();

        state.pointer = { x: event.clientX, y: event.clientY };

        const panel = owningPanel(button);
        const flyout = openChildFlyout(panel);

        if (flyout && flyout._submenuParentButton !== button && isPointerHeadingToFlyout(flyout)) {
            // The parent row's pointerleave scheduled this flyout to close.
            clearSubmenuCloseTimer();
            state.pendingHover = { button, flyout, activate };
            state.pendingHoverTimer = window.setTimeout(runPendingHover, submenuIntentDelay);

            return;
        }

        activate();
    }

    function handlePointerMove(event) {
        if (! state.open) {
            return;
        }

        state.pointer = { x: event.clientX, y: event.clientY };

        const pending = state.pendingHover;

        if (! pending) {
            return;
        }

        if (event.target instanceof Element && pending.flyout.contains(event.target)) {
            cancelPendingHover();

            return;
        }

        if (! isPointerHeadingToFlyout(pending.flyout)) {
            runPendingHover();
        }
    }

    function isPointerHeadingToFlyout(flyout) {
        const origin = state.safeAreaOrigin;
        const parentButton = flyout?._submenuParentButton;

        if (! flyout?.isConnected || ! parentButton || origin?.button !== parentButton) {
            return false;
        }

        return isPointInSubmenuSafeArea(
            state.pointer,
            origin,
            flyout.getBoundingClientRect(),
            parentButton.getBoundingClientRect(),
        );
    }

    function runPendingHover() {
        const pending = state.pendingHover;

        cancelPendingHover();

        if (pending && state.open && pending.button.isConnected) {
            pending.activate();
        }
    }

    function cancelPendingHover() {
        if (state.pendingHoverTimer !== null) {
            window.clearTimeout(state.pendingHoverTimer);
        }

        state.pendingHover = null;
        state.pendingHoverTimer = null;
    }

    function owningPanel(button) {
        return button.closest('.fi-right-click-menu, .fi-right-click-submenu') || state.menu;
    }

    function openChildFlyout(panel) {
        return state.openSubmenus.find(flyout => flyout._submenuParentPanel === panel) || null;
    }

    function scheduleSubmenuClose(event, flyout) {
        clearSubmenuCloseTimer();

        const related = event.relatedTarget;

        if (related instanceof Element) {
            if (flyout.contains(related)) {
                return;
            }

            if (flyout._submenuParentButton?.contains(related)) {
                return;
            }

            // Moving into a deeper nested flyout that belongs to this one.
            if (state.openSubmenus.some(panel => panel.contains(related) && isDescendantFlyout(panel, flyout))) {
                return;
            }
        }

        state.submenuCloseTimer = window.setTimeout(() => {
            closeSubmenuAndDescendants(flyout, { focusParent: false });
        }, 120);
    }

    function isDescendantFlyout(panel, ancestor) {
        let current = panel._submenuParentPanel;

        while (current) {
            if (current === ancestor) {
                return true;
            }

            current = current._submenuParentPanel;
        }

        return false;
    }

    function clearSubmenuCloseTimer() {
        if (state.submenuCloseTimer !== null) {
            window.clearTimeout(state.submenuCloseTimer);
            state.submenuCloseTimer = null;
        }
    }

    /**
     * Keep only the open-flyout chain from the root menu up through `panel`.
     * Sibling branches and any children of `panel` are closed so a newly opened
     * submenu under `panel` does not stack on top of stale flyouts.
     */
    function closeSubmenusDeeperThan(panel) {
        const path = [];
        let current = panel;

        while (current && current !== state.menu) {
            if (state.openSubmenus.includes(current)) {
                path.unshift(current);
            }

            current = current._submenuParentPanel;
        }

        state.openSubmenus.forEach(flyout => {
            if (! path.includes(flyout)) {
                destroyFlyout(flyout);
            }
        });

        state.openSubmenus = path.filter(flyout => flyout.isConnected);
        state.activePanel = state.openSubmenus[state.openSubmenus.length - 1] || state.menu;
    }

    function isAncestorPanel(possibleAncestor, panel) {
        let current = panel?._submenuParentPanel;

        while (current) {
            if (current === possibleAncestor) {
                return true;
            }

            current = current._submenuParentPanel;
        }

        return false;
    }

    function closeSubmenuAndDescendants(flyout, { focusParent = false } = {}) {
        if (! flyout || ! flyout.isConnected) {
            return;
        }

        const parentButton = flyout._submenuParentButton;
        const parentPanel = flyout._submenuParentPanel || state.menu;

        const doomed = state.openSubmenus.filter(panel => panel === flyout || isAncestorPanel(flyout, panel));

        doomed.forEach(destroyFlyout);
        state.openSubmenus = state.openSubmenus.filter(panel => ! doomed.includes(panel));
        state.activePanel = state.openSubmenus[state.openSubmenus.length - 1] || state.menu;
        state.activeIndex = -1;

        if (focusParent && parentButton) {
            state.activePanel = parentPanel;
            const buttons = getPanelButtons();
            const index = buttons.indexOf(parentButton);
            focusItem(index >= 0 ? index : 0);
        }
    }

    function closeDeepestSubmenu({ focusParent = false } = {}) {
        const deepest = state.openSubmenus[state.openSubmenus.length - 1];

        if (! deepest) {
            return;
        }

        closeSubmenuAndDescendants(deepest, { focusParent });
    }

    function destroyFlyout(flyout) {
        const parentButton = flyout._submenuParentButton;

        if (parentButton) {
            parentButton.setAttribute('aria-expanded', 'false');
            parentButton.classList.remove('fi-submenu-open');
        }

        flyout.remove();
    }

    function closeAllSubmenus() {
        clearSubmenuCloseTimer();
        cancelPendingHover();
        [...state.openSubmenus].forEach(destroyFlyout);
        state.openSubmenus = [];
        state.activePanel = state.menu;
    }

    function flattenLeafItems(entries) {
        return entries.flatMap(entry => {
            if (entry.type === 'section' || entry.type === 'submenu') {
                return flattenLeafItems(entry.items || []);
            }

            return entry.type === 'item' ? [entry] : [];
        });
    }

    function positionMenu(menu, x, y, { alignEnd = false } = {}) {
        menu.style.left = '0px';
        menu.style.top = '0px';

        const rect = menu.getBoundingClientRect();
        const left = Math.min(alignEnd ? x - rect.width : x, window.innerWidth - rect.width - 8);
        const top = Math.min(y, window.innerHeight - rect.height - 8);

        menu.style.left = `${Math.max(8, left)}px`;
        menu.style.top = `${Math.max(8, top)}px`;
    }

    function positionSubmenu(flyout, parentButton) {
        flyout.style.left = '0px';
        flyout.style.top = '0px';
        flyout.style.visibility = 'hidden';
        flyout.hidden = false;

        const parentRect = parentButton.getBoundingClientRect();
        const rect = flyout.getBoundingClientRect();
        const gap = 2;

        let left = parentRect.right + gap;
        let top = parentRect.top;

        if (left + rect.width > window.innerWidth - 8) {
            left = parentRect.left - rect.width - gap;
        }

        if (left < 8) {
            left = 8;
        }

        if (top + rect.height > window.innerHeight - 8) {
            top = window.innerHeight - rect.height - 8;
        }

        if (top < 8) {
            top = 8;
        }

        flyout.style.left = `${left}px`;
        flyout.style.top = `${top}px`;
        flyout.style.visibility = '';
    }

    function triggerItem(item) {
        const { contextType, surface, recordKey } = state;

        closeMenu();

        if (! surface || ! recordKey || ! item.action) {
            return;
        }

        const wire = getWire(surface);

        if (! wire) {
            return;
        }

        if (contextType === 'flowforge') {
            callWire(wire, 'mountAction', [
                item.action,
                [],
                { recordKey },
            ]);

            return;
        }

        if (item.target === 'bulk') {
            triggerBulkAction(wire, surface, recordKey, item.action);

            return;
        }

        callWire(wire, 'mountTableAction', [item.action, recordKey]);
    }

    function triggerBulkAction(wire, table, recordKey, action) {
        const selection = resolveBulkSelection(table, recordKey);

        if (! selection) {
            return;
        }

        syncBulkSelection(wire, selection);

        if (canCallWire(wire, 'mountAction')) {
            callWire(wire, 'mountAction', [
                action,
                {},
                { table: true, bulk: true },
            ]);

            return;
        }

        callWire(wire, 'mountTableBulkAction', [
            action,
            selection.isTrackingDeselectedRecords ? null : selection.selectedRecords,
        ]);
    }

    function resolveBulkSelection(table, recordKey) {
        const tableState = getTableState(table);

        if (tableState) {
            const isRecordSelected = isRecordSelectedInState(tableState, recordKey);

            if (isRecordSelected) {
                return {
                    isTrackingDeselectedRecords: Boolean(tableState.isTrackingDeselectedRecords),
                    selectedRecords: toArray(tableState.selectedRecords),
                    deselectedRecords: toArray(tableState.deselectedRecords),
                };
            }
        }

        const checkedRecordKeys = getCheckedRecordKeys(table);

        if (checkedRecordKeys.includes(recordKey)) {
            return {
                isTrackingDeselectedRecords: false,
                selectedRecords: checkedRecordKeys,
                deselectedRecords: [],
            };
        }

        return null;
    }

    function isRecordSelected(table, recordKey) {
        const tableState = getTableState(table);

        if (tableState) {
            return isRecordSelectedInState(tableState, recordKey);
        }

        return getCheckedRecordKeys(table).includes(recordKey);
    }

    function getTableState(table) {
        if (typeof window.Alpine?.$data === 'function') {
            const tableState = window.Alpine.$data(table);

            if (tableState) {
                return tableState;
            }
        }

        return table._x_dataStack?.[0] ?? null;
    }

    function isRecordSelectedInState(tableState, recordKey) {
        if (typeof tableState.isRecordSelected === 'function') {
            return tableState.isRecordSelected(recordKey);
        }

        if (tableState.isTrackingDeselectedRecords) {
            return ! toArray(tableState.deselectedRecords).includes(recordKey);
        }

        return toArray(tableState.selectedRecords).includes(recordKey);
    }

    function getCheckedRecordKeys(table) {
        return Array.from(table.querySelectorAll('.fi-ta-record-checkbox:checked'))
            .map(checkbox => checkbox.value)
            .filter(value => value !== '');
    }

    function toArray(value) {
        if (value instanceof Set) {
            return [...value];
        }

        if (Array.isArray(value)) {
            return value;
        }

        if (value === null || value === undefined) {
            return [];
        }

        if (typeof value === 'string') {
            return [value];
        }

        return Array.from(value);
    }

    function syncBulkSelection(wire, selection) {
        setWireProperty(
            wire,
            'isTrackingDeselectedTableRecords',
            selection.isTrackingDeselectedRecords,
        );
        setWireProperty(wire, 'selectedTableRecords', selection.selectedRecords);
        setWireProperty(wire, 'deselectedTableRecords', selection.deselectedRecords);
    }

    function setWireProperty(wire, property, value) {
        if (typeof wire.set === 'function') {
            wire.set(property, value, false);

            return;
        }

        if (typeof wire.$set === 'function') {
            wire.$set(property, value, false);

            return;
        }

        wire[property] = value;
    }

    function getWire(table) {
        const livewireRoot = table.closest('[wire\\:id]');
        const componentId = livewireRoot?.getAttribute('wire:id');
        const component = componentId ? window.Livewire?.find(componentId) : null;

        if (! component) {
            return null;
        }

        if (typeof component.call === 'function' || typeof component.$call === 'function') {
            return component;
        }

        if (component.$wire && typeof component.$wire !== 'function') {
            return component.$wire;
        }

        return component;
    }

    function canCallWire(wire, method) {
        return typeof wire[method] === 'function'
            || typeof wire.$call === 'function'
            || typeof wire.call === 'function';
    }

    function callWire(wire, method, parameters) {
        if (typeof wire[method] === 'function') {
            wire[method](...parameters);

            return;
        }

        if (typeof wire.$call === 'function') {
            wire.$call(method, ...parameters);

            return;
        }

        if (typeof wire.call === 'function') {
            wire.call(method, ...parameters);
        }
    }

    function focusRelativeItem(offset) {
        const buttons = getPanelButtons();

        if (! buttons.length) {
            return;
        }

        const nextIndex = (state.activeIndex + offset + buttons.length) % buttons.length;

        focusItem(nextIndex, { paint: true });
    }

    function focusItem(index, { paint = true } = {}) {
        const buttons = getPanelButtons();

        if (! buttons.length) {
            return;
        }

        state.activeIndex = Math.max(0, Math.min(index, buttons.length - 1));

        buttons.forEach(button => button.classList.remove('fi-active'));

        const button = buttons[state.activeIndex];

        if (paint && button) {
            button.classList.add('fi-active');
        }

        button?.focus({ preventScroll: true });
    }

    function paintActiveButton(button) {
        if (! (button instanceof Element)) {
            return;
        }

        const panel = button.closest('.fi-right-click-menu, .fi-right-click-submenu');

        if (panel) {
            state.activePanel = panel;
        }

        const buttons = getPanelButtons();
        const index = buttons.indexOf(button);

        if (index < 0) {
            return;
        }

        state.activeIndex = index;
        buttons.forEach(item => item.classList.remove('fi-active'));
        button.classList.add('fi-active');
    }

    function getPanelButtons() {
        const panel = state.activePanel || state.menu;

        if (! panel) {
            return [];
        }

        // Only direct menu items in this panel (not nested flyout items that
        // happen to still be in the DOM under a different panel).
        return Array.from(panel.querySelectorAll('.fi-right-click-menu-item')).filter(button => {
            const owner = button.closest('.fi-right-click-menu, .fi-right-click-submenu');

            return owner === panel;
        });
    }

    function closeMenu() {
        if (! state.menu) {
            return;
        }

        closeAllSubmenus();

        state.menu.hidden = true;
        state.menu.classList.remove('fi-open');
        state.menu.innerHTML = '';
        state.open = false;
        state.contextType = null;
        state.surface = null;
        state.target = null;
        state.recordKey = null;
        state.items = [];
        state.activeIndex = -1;
        state.activePanel = null;

        state.trigger?.setAttribute('aria-expanded', 'false');
        state.trigger = null;
    }

    window.FilamentRightClick = {
        init,
    };

    init();
})();
