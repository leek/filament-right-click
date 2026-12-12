<?php

declare(strict_types=1);

namespace Leek\FilamentRightClick\Menu;

use Filament\Actions\ActionGroup;

/**
 * Carries the record menu's actions as table record actions without rendering
 * them: Filament only mounts a table action on a record when the action is one
 * of the table's record actions. Hidden for rendering only — the actions keep
 * their own visibility, which Filament still checks when one is mounted.
 */
class ContextMenuActionGroup extends ActionGroup
{
    public function isHidden(): bool
    {
        return true;
    }
}
