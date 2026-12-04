// This adapter runs only inside the local Carrera frame. The individual entry keeps its states.
export function registerRaceGame(game, frame) {
  const emit = (name) => frame.dispatchEvent(new CustomEvent(name));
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
  level.updateWorld = function () {
    PrinceJS.Game.prototype.updateWorld.call(this);
    if (firstTick) {
      firstTick = false;
      emit("carrera:playing");
    }
  };

  game.state.add("Boot", boot);
  game.state.add("Preloader", preloader);
  game.state.add("Game", level);
}
