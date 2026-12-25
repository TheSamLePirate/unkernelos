import { describe, expect, test } from "bun:test";
import { greeting, skyAt } from "../src/components/horizon/sky.ts";
import { matchScore } from "../src/components/horizon/app-meta.tsx";
import { isPhoneSize, keyboardHeight } from "../src/core/use-viewport.ts";
import { horizonPose, phoneArea, phoneCards, phoneFront } from "../src/wm/horizon-layout.ts";
import type { WindowInstance } from "../src/wm/wm-store.ts";

const at = (h: number, m = 0) => new Date(2026, 5, 1, h, m);
const win = (id: string, o: Partial<WindowInstance> = {}): WindowInstance => ({
  id, appId: "notes", title: id, workspace: 1, x: 0, y: 0, width: 900, height: 600,
  zIndex: 1, minimized: false, maximized: false, snap: "none", placement: "center", ...o,
});

describe("sky", () => {
  test("the sun by day, the moon by night, always inside the scene", () => {
    expect(skyAt(at(13)).body).toBe("sun");
    expect(skyAt(at(23)).body).toBe("moon");
    expect(skyAt(at(3)).body).toBe("moon");
    for (let h = 0; h < 24; h++) {
      const { x, y } = skyAt(at(h, 30));
      expect(x).toBeGreaterThanOrEqual(60);
      expect(x).toBeLessThanOrEqual(86);
      expect(y).toBeGreaterThanOrEqual(15);
      expect(y).toBeLessThanOrEqual(50);
    }
  });
  test("bonsoir in the evening and at night", () => {
    expect([greeting(at(9)), greeting(at(19)), greeting(at(2))]).toEqual(["Bonjour", "Bonsoir", "Bonsoir"]);
  });
});

describe("phone", () => {
  test("a phone held sideways is still a phone; a short desktop window is not", () => {
    expect(isPhoneSize(390, 844, true)).toBe(true);
    expect(isPhoneSize(844, 390, true)).toBe(true);
    expect(isPhoneSize(844, 390, false)).toBe(false);
    expect(isPhoneSize(820, 1180, true)).toBe(false);
  });
  test("browser bars and pinch zoom are not a keyboard", () => {
    expect(keyboardHeight(844, null)).toBe(0);
    expect(keyboardHeight(844, { height: 780, scale: 1 })).toBe(0);
    expect(keyboardHeight(844, { height: 422, scale: 2 })).toBe(0);
    expect(keyboardHeight(844, { height: 508, scale: 1 })).toBe(336);
  });
  test("an app leaves room for the navigation, and takes it all above the keyboard", () => {
    const vp = { width: 390, height: 844, visualHeight: 844, offsetTop: 0, keyboardInset: 0, isLandscape: false };
    expect(phoneArea(vp)).toEqual({ x: 0, y: 0, width: 390, height: 786 });
    expect(phoneArea({ ...vp, width: 844, height: 390, isLandscape: true })).toEqual({ x: 68, y: 0, width: 776, height: 390 });
    expect(phoneArea({ ...vp, visualHeight: 508, offsetTop: 12, keyboardInset: 336 })).toEqual({ x: 0, y: 12, width: 390, height: 508 });
  });
  test("the front app is the latest one not put away", () => {
    expect(phoneFront([])).toBeNull();
    expect(phoneFront([win("a", { zIndex: 9, minimized: true }), win("b", { zIndex: 5 }), win("c", { zIndex: 7 })])?.id).toBe("c");
  });
  test("switcher cards: the first is centred and none overlap", () => {
    for (const area of [{ x: 0, y: 0, width: 390, height: 786 }, { x: 68, y: 0, width: 776, height: 390 }]) {
      const c = phoneCards(area);
      expect(c.left(0) + c.width / 2).toBeCloseTo(area.x + area.width / 2);
      expect(c.left(1)).toBeGreaterThan(c.left(0) + c.width);
      expect(c.top + c.height).toBeLessThanOrEqual(area.y + area.height);
    }
  });
});

test("a tablet window uses the margins until side cards need them", () => {
  const a = win("a"), alone = horizonPose(a, [a], 820, 1180, 1);
  expect(alone.width).toBeGreaterThan(740);
  expect(alone.x).toBeGreaterThanOrEqual(0);
  expect(alone.x + alone.width).toBeLessThanOrEqual(820);
  expect(horizonPose(a, [a, win("b", { placement: "left" })], 820, 1180, 1).width).toBeLessThan(alone.width);
});

test("search ignores accents and prefers names over descriptions", () => {
  expect(matchScore("editeur", "Éditeur")).toBe(4);
  expect(matchScore("calcul", "Carnet de calcul")).toBe(3);
  expect(matchScore("shell", "Terminal", "commandes shell linux")).toBe(1);
  expect(matchScore("photo", "Terminal", "commandes")).toBe(0);
});
