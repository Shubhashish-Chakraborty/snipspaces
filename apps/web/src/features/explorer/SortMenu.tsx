/** The explorer header's "sort gists" button. The choice is a setting, so it is remembered. */
import { DropdownMenu } from 'radix-ui';
import { Codicon } from '@/components/ui/Codicon';
import { Tooltip } from '@/components/ui/Tooltip';
import { isSortOrder, SORT_ORDERS } from '@/lib/sort-order';
import { useSettingsStore } from '@/stores/settings';

export function SortMenu({ buttonClass }: { buttonClass: string }) {
  const order = useSettingsStore((s) => s.settings.explorerOrder);
  const update = useSettingsStore((s) => s.update);
  return (
    <DropdownMenu.Root modal={false}>
      <Tooltip content={`Sort: ${SORT_ORDERS[order]}`}>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            aria-label={`Sort gists: ${SORT_ORDERS[order]}`}
            className={buttonClass}
          >
            <Codicon name="list-ordered" />
          </button>
        </DropdownMenu.Trigger>
      </Tooltip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="z-50 min-w-44 border border-menu-border bg-menu py-1 text-menu-fg shadow-md"
        >
          <DropdownMenu.RadioGroup
            value={order}
            onValueChange={(value) => {
              if (isSortOrder(value)) update({ explorerOrder: value });
            }}
          >
            {Object.entries(SORT_ORDERS).map(([value, label]) => (
              <DropdownMenu.RadioItem
                key={value}
                value={value}
                className="relative flex h-7 cursor-default items-center pr-4 pl-7 outline-none select-none data-highlighted:bg-menu-selection data-highlighted:text-list-active-fg"
              >
                <DropdownMenu.ItemIndicator className="absolute left-2">
                  <Codicon name="check" />
                </DropdownMenu.ItemIndicator>
                {label}
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
