/**
 * Spec 217: a disabled ⋯ menu item says why it is disabled.
 *
 * Runner note: `.vitest.test.tsx` because it renders the menu. Run from the
 * parent:
 * `NODE_ENV=development npx vitest run core/tests/actionMenuDisabledReason.vitest.test.tsx`.
 *
 * The item itself takes no pointer events while disabled, so in a browser the
 * hover lands on its parent. jsdom has no stylesheet; the tests hover what the
 * browser would: the parent of the disabled item.
 */
import { Trash2 } from "lucide-react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ActionMenuItems } from "../src/components/bots/ActionMenuItems";
import { DropdownMenu } from "../src/components/ui/dropdown-menu";

const REASON = "Stop the bot before deleting";

const renderMenu = (disabled: boolean, disabledReason?: string) => {
  const onSelect = vi.fn();
  render(
    <DropdownMenu open>
      <ActionMenuItems
        items={[
          {
            id: "delete",
            label: "Delete",
            icon: Trash2,
            disabled,
            disabledReason,
          },
        ]}
        onSelect={onSelect}
      />
    </DropdownMenu>,
  );
  return { onSelect, item: screen.getByRole("menuitem", { name: "Delete" }) };
};

afterEach(cleanup);

describe("⋯ menu, disabled items (spec 217)", () => {
  it("§3.1 shows the reason on hover, and the item does nothing", () => {
    const { item, onSelect } = renderMenu(true, REASON);
    // The premise: the item cannot receive the hover itself.
    expect(item.className).toContain("data-[disabled]:pointer-events-none");

    expect(screen.queryByText(REASON)).toBeNull();
    fireEvent.mouseEnter(item.parentElement as HTMLElement);
    expect(screen.getByRole("tooltip").textContent).toContain(REASON);

    fireEvent.click(item);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("§3.2 an enabled item has no tooltip and still runs", () => {
    const { item, onSelect } = renderMenu(false, REASON);
    fireEvent.mouseEnter(item.parentElement as HTMLElement);
    expect(screen.queryByText(REASON)).toBeNull();
    fireEvent.click(item);
    expect(onSelect).toHaveBeenCalledWith("delete");
  });

  it("§3.2 a disabled item without a reason shows none", () => {
    const { item } = renderMenu(true);
    fireEvent.mouseEnter(item.parentElement as HTMLElement);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
});
