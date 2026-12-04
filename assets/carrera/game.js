// This adapter runs only inside the local Carrera frame. The individual entry keeps its states.
export function registerRaceGame(game, frame) {
  const emit = (name, detail) => frame.dispatchEvent(new CustomEvent(name, { detail }));
  let failed = false;
  const boot = new PrinceJS.Boot(game);
  boot.preload = function () {
    this.load.onFileError.add(() => {
      failed = true;
      emit("carrera:failed");
    });
    PrinceJS.Boot.prototype.preload.call(this);
  };
  boot.create = function () {
    this.world.scale.set(PrinceJS.SCALE_FACTOR);
    this.game.stage.disableVisibilityChange = true;
    this.state.start("Preloader");
  };

  const preloader = new PrinceJS.Preloader(game);
  preloader.preload = function () {
    PrinceJS.Preloader.prototype.preload.call(this);
    PrinceJS.Game.prototype.preload.call(this);
  };
  preloader.update = function () {};
  preloader.create = function () {
    if (failed || this.game.cache.getJSON("level")?.number !== 1) {
      emit("carrera:failed");
      return;
    }
    frame.addEventListener("carrera:unlock-audio", () => {
      this.game.sound.context?.resume().catch(() => {});
    }, { once: true });
    frame.addEventListener("carrera:start", () => this.state.start("Game"), { once: true });
    emit("carrera:loaded");
  };

  const level = new PrinceJS.Game(game);
  let firstEntry = true;
  level.preload = function () {
    if (firstEntry) {
      firstEntry = false; // The Preloader has already cached this level.
    } else {
      PrinceJS.Game.prototype.preload.call(this);
    }
  };
  let firstTick = true;
  let retryTimer;
  let retryQueued = false;
  let finished = false;
  frame.addEventListener("carrera:stop", () => {
    finished = true;
    window.clearTimeout(retryTimer);
    retryTimer = undefined;
  }, { once: true });
  level.update = function () {
    if (!finished) {
      PrinceJS.Game.prototype.update.call(this);
    }
  };
  level.updateWorld = function () {
    if (finished) {
      return;
    }
    PrinceJS.Game.prototype.updateWorld.call(this);
    if (firstTick) {
      firstTick = false;
      emit("carrera:playing");
    }
    if (!this.kid.alive) {
      // PrinceJS can signal onDead after the death animation.
      this.handleDead();
    } else if (retryQueued) {
      retryQueued = false;
      emit("carrera:retry", null);
    }
  };

  // PrinceJS calls this from the last command of the stair animation,
  // before scheduling the normal campaign transition through nextLevel.
  level.levelFinished = function (number) {
    if (!finished && number === 1 && this.level.number === 1 && this.kid.alive && this.kid.action === "climbstairs") {
      finished = true;
      emit("carrera:finish");
    }
  };
  level.nextLevel = function () {};
  level.restartLevel = function (skipped) {
    if (!finished) {
      PrinceJS.Game.prototype.restartLevel.call(this, skipped);
    }
  };
  level.restartGame = function () {
    if (!finished) {
      PrinceJS.Game.prototype.restartGame.call(this);
    }
  };

  level.handleDead = function () {
    if (finished || retryTimer !== undefined || retryQueued || this.kid.alive) {
      return;
    }
    const retryAt = performance.now() + 3000;
    const countDown = () => {
      const remainingMs = retryAt - performance.now();
      const seconds = Math.max(0, Math.ceil(remainingMs / 1000));
      if (seconds === 0) {
        retryTimer = undefined;
        retryQueued = true;
        this.restartLevel();
      } else {
        retryTimer = window.setTimeout(countDown, Math.ceil(remainingMs - (seconds - 1) * 1000));
      }
      emit("carrera:retry", seconds);
    };
    countDown();
  };
  level.shutdown = function () {
    if (retryTimer !== undefined) {
      window.clearTimeout(retryTimer);
      retryTimer = undefined;
      emit("carrera:retry", null);
    }
  };

  game.state.add("Boot", boot);
  game.state.add("Preloader", preloader);
  game.state.add("Game", level);
}
