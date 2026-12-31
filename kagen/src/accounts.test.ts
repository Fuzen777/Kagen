import { afterEach, describe, expect, it } from "vitest";
import {
  accountFilterOptions,
  flowSign,
  hasAccountChoice,
  isOnAccount,
  mainAccountId,
  rowAccountName,
  setKnownAccounts,
  transferLabel,
  transferSides,
} from "./accounts.ts";
import type { Account } from "./types.ts";

function account(id: string, more: Partial<Account> = {}): Account {
  return {
    id,
    name: id[0].toUpperCase() + id.slice(1),
    kind: "everyday",
    included: true,
    overdraftMinor: 0,
    sortOrder: 0,
    updatedAt: 1,
    ...more,
  };
}

const PAIR = [account("checking"), account("savings", { kind: "savings", included: false })];
const MANY = [
  ...PAIR,
  account("joint"),
  account("cash", { included: false }),
  account("trip", { kind: "savings", included: false }),
];

afterEach(() => setKnownAccounts([]));

describe("with one everyday and one savings account", () => {
  it("never names or asks for an account", () => {
    setKnownAccounts(PAIR);
    expect(hasAccountChoice()).toBe(false);
    expect(transferLabel({ kind: "transfer_out" })).toBe("To Savings");
    expect(transferLabel({ kind: "transfer_in" })).toBe("From Savings");
    expect(rowAccountName({ kind: "expense" })).toBeNull();
    expect(flowSign({ kind: "transfer_out" })).toBe("−");
    expect(flowSign({ kind: "transfer_in" })).toBe("+");
    expect(hasAccountChoice([...PAIR, account("old", { archived: true })])).toBe(false);
  });
});

describe("with several accounts", () => {
  it("names both sides of a transfer", () => {
    setKnownAccounts(MANY);
    expect(transferSides({ kind: "transfer_in", accountId: "joint" })).toEqual({
      from: "savings",
      to: "joint",
    });
    expect(
      transferLabel({ kind: "transfer_out", accountId: "joint", transferAccountId: "trip" }),
    ).toBe("Joint → Trip");
    expect(rowAccountName({ kind: "expense" })).toBe("Checking");
    expect(rowAccountName({ kind: "transfer_out" })).toBeNull();
  });

  it("gives a sign only to what changes Safe to Spend", () => {
    setKnownAccounts(MANY);
    const move = (accountId: string, transferAccountId: string) =>
      flowSign({ kind: "transfer_out", accountId, transferAccountId });
    expect(move("checking", "joint")).toBe("");
    expect(move("checking", "cash")).toBe("−");
    expect(move("cash", "joint")).toBe("+");
    expect(move("savings", "trip")).toBe("");
    expect(flowSign({ kind: "income", accountId: "cash" })).toBe("+");
  });

  it("filters by either side", () => {
    const transfer = { kind: "transfer_out", accountId: "joint" } as const;
    expect(isOnAccount(transfer, "joint")).toBe(true);
    expect(isOnAccount(transfer, "savings")).toBe(true);
    expect(isOnAccount(transfer, "checking")).toBe(false);
    expect(isOnAccount({ kind: "expense" }, "checking")).toBe(true);
    // An expense has no other side, whatever is stored.
    expect(isOnAccount({ kind: "expense", transferAccountId: "savings" }, "savings")).toBe(false);
    const archived = [...PAIR, account("old", { archived: true })];
    expect(accountFilterOptions(archived, "all").map((o) => o.id)).not.toContain("old");
    expect(accountFilterOptions(archived, "old").map((o) => o.id)).toContain("old");
  });

  it("falls back to an account that can be used as the main one", () => {
    expect(mainAccountId(MANY, "joint")).toBe("joint");
    expect(mainAccountId(MANY, "trip")).toBe("checking");
    expect(mainAccountId([], "joint")).toBe("checking");
  });
});
