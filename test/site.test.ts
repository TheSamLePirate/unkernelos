import { expect, test } from "bun:test";
import { atHome } from "../src/core/site.ts";

test("a visitor of the former address keeps their link", () => {
  const home = "https://os.example.org/";
  expect(atHome(home, "https://a.github.io/unkernelos/?app=forge&prompt=x%20y#z")).toBe("https://os.example.org/?app=forge&prompt=x%20y#z");
  expect(atHome(home, "https://os.example.org/?app=forge")).toBeNull();
  expect(atHome(undefined, "https://a.github.io/unkernelos/")).toBeNull();
  expect(atHome("", "https://a.github.io/unkernelos/")).toBeNull();
});
