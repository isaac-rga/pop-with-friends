"use strict";

const assert = require("node:assert/strict");

async function dieAtFirstGuard(page, frame) {
  await frame.locator("canvas").click();
  await frame.waitForFunction(() => {
    const game = Phaser.GAMES[0];
    return game && !game.paused && game.state.getCurrentState()?.kid?.alive;
  }, null, { timeout: 15000 });

  async function travel(key, destination) {
    await page.keyboard.down(key);
    try {
      await frame.waitForFunction(destination, null, { timeout: 15000 });
    } catch (error) {
      const snapshot = await frame.evaluate(() => {
        const game = Phaser.GAMES[0];
        const { kid } = game.state.getCurrentState();
        return { paused: game.paused, room: kid.room, x: kid.charX, y: kid.charY, action: kid.action };
      });
      throw new Error(`Level 1 did not reach the expected position with ${key}: ${JSON.stringify(snapshot)}`, { cause: error });
    } finally {
      await page.keyboard.up(key);
    }
  }

  // Cross over the loose tile, then go back through the opening it leaves.
  await travel("ArrowRight", () => {
    const { kid } = Phaser.GAMES[0].state.getCurrentState();
    return kid.room === 1 && kid.charBlockY === 2 && kid.charX >= 125;
  });
  await travel("ArrowLeft", () => Phaser.GAMES[0].state.getCurrentState().kid.room === 2);
  // Approach the first guard unarmed and let PrinceJS resolve the combat.
  await travel("ArrowRight", () => !Phaser.GAMES[0].state.getCurrentState().kid.alive);
}

async function spawnAtLevelOneExit(page) {
  await page.route("**/assets/maps/level1.json", async (route) => {
    const response = await route.fetch();
    const map = await response.json();
    // Put the prince on the original exit's right tile, in room 9.
    map.prince = { ...map.prince, room: 9, location: 14, offset: 0 };
    await route.fulfill({ response, json: map });
  });
}

async function climbLevelOneExit(page, frame) {
  await frame.locator("canvas").click();
  await frame.waitForFunction(() => {
    const state = Phaser.GAMES[0].state.getCurrentState();
    return state.kid.room === 9 && state.kid.action === "stand" &&
      state.level.getTileAt(4, 1, 9).state === PrinceJS.Tile.ExitDoor.STATE_CLOSED;
  });
  await frame.evaluate(() => {
    const { kid, level } = Phaser.GAMES[0].state.getCurrentState();
    window.exitSignals = [];
    window.campaignTransitions = [];
    kid.onLevelFinished.add((number) => window.exitSignals.push({ number, action: kid.action }));
    kid.onNextLevel.add((number) => window.campaignTransitions.push(number));
    // Activate the map's exit-opening event via PrinceJS, as the remote plate would.
    level.fireEvent(3, PrinceJS.Level.TILE_RAISE_BUTTON);
  });
  await frame.waitForFunction(() => Phaser.GAMES[0].state.getCurrentState().level.getTileAt(4, 1, 9).open);
  await page.keyboard.down("ArrowUp");
  try {
    await frame.waitForFunction(() => Phaser.GAMES[0].state.getCurrentState().kid.action === "climbstairs");
    assert.equal(await frame.evaluate(() => window.exitSignals.length), 0);
  } finally {
    await page.keyboard.up("ArrowUp");
  }
  await frame.waitForFunction(() => window.exitSignals.length > 0);
  return frame.evaluate(() => window.exitSignals);
}

module.exports = { dieAtFirstGuard, spawnAtLevelOneExit, climbLevelOneExit };
