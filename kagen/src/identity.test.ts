import { describe, expect, it } from "vitest";
import { appIdentity } from "./identity.ts";

describe("appIdentity", () => {
  it("names Kagen Dev apart from the daily app", () => {
    expect(appIdentity(true)).toEqual({ name: "Kagen Dev", icon: "/icon-dev.svg", pill: "Dev" });
    expect(appIdentity(false)).toEqual({ name: "Kagen", icon: "/icon.svg" });
    expect(appIdentity(undefined).name).toBe("Kagen");
  });
});
