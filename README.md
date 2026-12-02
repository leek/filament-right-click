# Filament Right Click

Right-click table row and Flowforge card menus for Filament panels.

This package adds a static right-click menu to Filament table records and, when Flowforge is installed, Kanban board cards. Menu items trigger native Filament actions, so action modals, confirmation, authorization, validation, notifications, redirects, and server-side disabled/hidden checks remain owned by Filament.

## Installation

```bash
composer require leek/filament-right-click
php artisan filament:assets
```

Register the plugin on the panels that should support right-click menus:

```php
use Leek\FilamentRightClick\FilamentRightClickPlugin;

$panel
    ->plugin(FilamentRightClickPlugin::make());
```

## Usage

Use `contextMenuActions()` for single-record row menu items and `contextMenuBulkActions()` for selected-record menu items:

```php
use Filament\Actions\Action;
use Filament\Actions\BulkAction;
use Filament\Actions\DeleteAction;
use Filament\Support\Icons\Heroicon;
use Filament\Tables\Table;
use Leek\FilamentRightClick\Menu\ContextMenuItem;
use Leek\FilamentRightClick\Menu\ContextMenuSection;
use Leek\FilamentRightClick\Menu\ContextMenuSeparator;

public static function table(Table $table): Table
{
    return $table
        ->columns([
            // ...
        ])
        ->contextMenuActions([
            ContextMenuSection::make([
                ContextMenuItem::for(
                    Action::make('archive')
                        ->requiresConfirmation()
                        ->action(fn ($record) => $record->archive()),
                )
                    ->label('Archive')
                    ->icon(Heroicon::ArchiveBox)
                    ->color('warning'),
            ])->label('Manage'),

            ContextMenuSeparator::make(),

            ContextMenuItem::for(DeleteAction::make())
                ->label('Delete')
                ->icon(Heroicon::Trash)
                ->color('danger'),
        ])
        ->contextMenuBulkActions([
            ContextMenuItem::forBulkAction(
                BulkAction::make('archiveSelected')
                    ->label('Archive Selected')
                    ->requiresConfirmation()
                    ->action(fn ($records) => $records->each->archive()),
            )
                ->icon(Heroicon::ArchiveBox)
                ->color('warning'),
        ]);
}
```

The wrapped actions are registered as table actions, but they are not rendered in the normal row action column. On click, the package calls Filament's table action mounting path for the row record key.

Since Filament 5.12.1 a table action only mounts on a record if it is one of the table's record actions, so the menu's actions are registered as record actions in a group that never renders. `recordActions()` replaces the table's record actions: call it before `contextMenuActions()`, not after.

Bulk actions are registered as table bulk actions without rendering in the normal bulk action dropdown. When the right-clicked row is already selected, the bulk menu uses the current Filament selection, including select-all-across-pages state. When the right-clicked row is not selected, the single-record menu opens instead.

### Hiding entries per row

The menu is one payload per table, so an entry cannot evaluate `->visible()` for the record under the cursor. Tell the entry which row action it mirrors instead — the browser hides it on rows that do not render that action (hidden for the record, not authorized), because Filament keys every rendered action by name:

```php
->recordActions([
    Action::make('viewManual')
        ->visible(fn (Equipment $record): bool => filled($record->manual))
        ->url(fn (Equipment $record): string => $record->manualUrl()),
])
->contextMenuActions([
    ContextMenuItem::for(
        Action::make('contextViewManual')
            ->url(fn (Equipment $record): string => $record->manualUrl())
    )
        ->label('Open manual')
        ->mirrors('viewManual'),
])
```

Separators left dangling by hidden entries are dropped, and a section or submenu whose entries are all hidden disappears with them.

### Flowforge cards

If `relaticle/flowforge` is installed, the plugin also registers a `contextMenuCardActions()` macro on Flowforge boards:

```php
use Filament\Actions\Action;
use Filament\Support\Icons\Heroicon;
use Leek\FilamentRightClick\Menu\ContextMenuItem;
use Relaticle\Flowforge\Board;

public function board(Board $board): Board
{
    return $board
        ->query(Task::query())
        ->columns([
            // ...
        ])
        ->recordActions([
            // Visible card actions...
        ])
        ->contextMenuCardActions([
            ContextMenuItem::for(
                Action::make('viewTask')
                    ->label('View Task')
                    ->action(fn ($record) => $this->viewTask($record)),
            )
                ->icon(Heroicon::Eye),

            ContextMenuItem::for(
                Action::make('archiveTask')
                    ->requiresConfirmation()
                    ->action(fn ($record) => $record->archive()),
            )
                ->label('Archive')
                ->icon(Heroicon::ArchiveBox)
                ->color('warning'),
        ]);
}
```

Flowforge card context actions are registered with Filament's action cache, but they are not added to Flowforge's visible card action group. On click, the package calls Flowforge's native card action mounting path with the card's `recordKey`.

### Per-record visible and disabled entries

When the server already knows which entries apply to each row or card, put that on the row or card element itself. The menu keeps only the listed actions and renders the disabled ones greyed out with their reason as a tooltip:

```blade
<div
    data-filament-right-click-visible-actions="edit,renew,cancel"
    data-filament-right-click-disabled-actions='@json(["cancel" => "The cycle still needs this request."])'
>
```

Both attributes are optional. A disabled entry does nothing when clicked, and the action still refuses to mount on the server.

### Menu button

Any element with `data-filament-right-click-trigger` inside a configured row or card opens the same menu on click, anchored under the element. Use it to replace a per-row action dropdown with a single button, so the row no longer renders every action's markup:

```blade
<button type="button" data-filament-right-click-trigger aria-haspopup="menu" aria-label="More actions">
    <x-filament::icon icon="heroicon-m-ellipsis-vertical" class="size-5" />
</button>
```

The menu opens right-aligned under the button, like Filament's action dropdowns; set `data-filament-right-click-trigger="start"` to align it left. The click is handled in the capture phase, so it works inside rows and cards that stop their own click events. Clicking the button again closes the menu.

### Nested submenus

Use `ContextMenuSubmenu` for Linear-style flyouts. The parent row is **not** an action — it only opens a child menu. Nested leaf items still mount the same Filament action paths as top-level items. Submenus may nest further submenus, sections, separators, and items.

```php
use Filament\Actions\Action;
use Filament\Support\Icons\Heroicon;
use Leek\FilamentRightClick\Menu\ContextMenuItem;
use Leek\FilamentRightClick\Menu\ContextMenuSeparator;
use Leek\FilamentRightClick\Menu\ContextMenuSubmenu;

->contextMenuCardActions([
    ContextMenuSubmenu::make([
        ContextMenuItem::for(Action::make('setStatusTodo')->action(...))
            ->label('Todo')
            ->icon(Heroicon::CircleStack),
        ContextMenuItem::for(Action::make('setStatusDone')->action(...))
            ->label('Done')
            ->icon(Heroicon::CheckCircle),
    ])
        ->label('Status')
        ->icon(Heroicon::Flag),

    ContextMenuSubmenu::make([
        ContextMenuItem::for(Action::make('setPriorityHigh')->action(...))
            ->label('High')
            ->color('warning'),
        ContextMenuItem::for(Action::make('setPriorityLow')->action(...))
            ->label('Low'),
    ])
        ->label('Priority')
        ->icon(Heroicon::Signal),

    ContextMenuSeparator::make(),

    ContextMenuItem::for(Action::make('assign')->action(...))
        ->label('Assign')
        ->icon(Heroicon::UserPlus),
]);
```

Keyboard: `ArrowRight` / `Enter` opens a submenu, `ArrowLeft` / `Escape` closes it, arrow keys move within the active panel. Pointer: hover or click the parent row to open the flyout; leaving parent + flyout closes it. Moving diagonally from the parent row into its open flyout keeps it open while the pointer crosses sibling rows; pausing on a sibling for 300 ms, or heading away from the flyout, switches to that sibling.

`ContextMenuSection` remains an **inline** labeled group (children render in the same panel). Prefer `ContextMenuSubmenu` when the option list should stay off the root menu until requested.

### Trigger a workflow (Filament Workflow Engine)

Because context menu items wrap native Filament actions, any action works — including the `TriggerWorkflowAction` shipped by [Filament Workflow Engine](https://filamentphp.com/plugins/leek-workflow-engine). If `leek/filament-workflows` is installed, drop it into a row menu to let users run a manual workflow against the right-clicked record:

```php
use Filament\Support\Icons\Heroicon;
use Leek\FilamentRightClick\Menu\ContextMenuItem;
use Leek\FilamentWorkflows\Filament\Actions\TriggerWorkflowAction;

->contextMenuActions([
    ContextMenuItem::for(
        TriggerWorkflowAction::make(),
    )
        ->label('Run Workflow')
        ->icon(Heroicon::Play),
]);
```

The action opens Workflow Engine's own modal, filtered to manual workflows configured for that record's model, and queues the run — all authorization, rate limiting, and notifications stay owned by the Workflow Engine. No wiring is required beyond installing both packages.

## Screenshot

<p align="center">
    <img src="art/screenshot.png" alt="Filament Right Click table row context menu screenshot">
</p>

## Behavior

- Right-click opens the menu anywhere on a table row except existing interactive controls.
- The browser context menu is only suppressed for rows in tables with configured right-click actions.
- `ContextMenu` keyboard key and `Shift+F10` open the menu for the focused or last-hovered row.
- `Escape` closes the menu, arrow keys move through items, and `Enter` / `Space` trigger the focused item.
- A `data-filament-right-click-trigger` button opens the menu on click or `Enter` / `Space`; a keyboard open highlights the first item.
- Touch and long-press gestures are intentionally not included in v1.

## Static menu, server-enforced actions

The menu label, icon, and color are static metadata on `ContextMenuItem`. The underlying Filament action still decides whether the operation can run for the specific record.

If a right-click item points to an action that is hidden, disabled, or unauthorized for a row, Filament will refuse to mount it. The menu closes and no client-side policy decision is made.

## Asset loading

Assets are registered as `loadedOnRequest()` and are requested only by tables that use `contextMenuActions()` or `contextMenuBulkActions()`.

If you publish or bundle assets in your own build pipeline, keep the DOM contract intact:

- table root record menu: `data-filament-right-click-record-config`
- table root bulk menu: `data-filament-right-click-bulk-config`
- legacy table root record menu: `data-filament-right-click-config`
- Flowforge board card menu: `data-filament-right-click-flowforge-card-config`
- row key source: Filament's native row `wire:key`
- Flowforge card key source: `data-card-id`
- record action call: `mountTableAction(actionName, recordKey)`
- Flowforge card action call: `mountAction(actionName, [], { recordKey })`
- bulk action call: synchronize Filament's selected table record properties, then mount the bulk action

## Bulk actions

Use `contextMenuBulkActions()` with `ContextMenuItem::forBulkAction()` or pass a `BulkAction` directly:

```php
use Filament\Actions\BulkAction;
use Leek\FilamentRightClick\Menu\ContextMenuItem;

$table->contextMenuBulkActions([
    ContextMenuItem::forBulkAction(
        BulkAction::make('deleteSelected')
            ->label('Delete Selected')
            ->requiresConfirmation()
            ->action(fn ($records) => $records->each->delete()),
    )
        ->color('danger'),
]);
```

Bulk actions are still server-enforced by Filament. Hidden, disabled, and unauthorized actions will not mount.

## Compatibility

This package requires Filament 5.6.4 or later. For Filament v4, install the 1.x line: `composer require leek/filament-right-click:^1.5`.

Flowforge support is optional and is registered only when `Relaticle\Flowforge\Board` exists.

Record actions use Filament's table action mounting path. Bulk actions use the newer unified `mountAction()` path when available and fall back to Filament's table bulk action compatibility method.

## More Filament plugins by Leek

**Premium**

- [**Filament UI Plus**](https://filamentphp.com/plugins/leek-ui-plus) — Enhanced UI components: dual sub-navigation, animated sidebar, horizontal-scroll tables, loading bar, and more.
- [**Filament Workflow Engine**](https://filamentphp.com/plugins/leek-workflow-engine) — Automated workflows with a visual builder, triggers/actions, async execution, and audit logging.
- [**Filament Decision Tables**](https://filamentphp.com/plugins/leek-decision-tables) — Business rules engine with spreadsheet-style decision tables.

**Free & open source**

- [**Filament Header Filters**](https://github.com/leek/filament-header-filters) — Inline filters attached to table column headers.
- [**Filament Subtenant Scope**](https://github.com/leek/filament-subtenant-scope) — Second-level tenancy scoping via a topnav dropdown.
- [**Filament DiceBear**](https://github.com/leek/filament-dicebear) — DiceBear avatar provider with 31 styles.
