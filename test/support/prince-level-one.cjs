"use strict";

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

module.exports = { dieAtFirstGuard };
