import { test } from "node:test";
import assert from "node:assert/strict";
import { givingFood, NOT_GIVING_FOOD_MESSAGE } from "./food-status.ts";

test("Plenty does not promise food unless the switch is on", () => {
  assert.equal(givingFood({}), false);
  assert.equal(givingFood({ PLENTY_GIVING_FOOD: "" }), false);
  assert.equal(givingFood({ PLENTY_GIVING_FOOD: "off" }), false);
  assert.equal(givingFood({ PLENTY_GIVING_FOOD: "true" }), false);
  assert.equal(givingFood({ PLENTY_GIVING_FOOD: "on" }), true);
  assert.equal(givingFood({ PLENTY_GIVING_FOOD: " ON " }), true);
});

test("the refusal points to food people can get today", () => {
  assert.match(NOT_GIVING_FOOD_MESSAGE, /\/around/);
  assert.match(NOT_GIVING_FOOD_MESSAGE, /211/);
  assert.doesNotMatch(NOT_GIVING_FOOD_MESSAGE, /God.s Store/i);
});
