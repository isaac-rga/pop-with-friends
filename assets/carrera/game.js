const GHOST_SILHOUETTE = "carrera-ghost-silhouette";

function shadowCounterpart(cache, princeFrame) {
  return cache.getFrameByName("shadow", `shadow-${princeFrame.name.slice(4)}`);
}

function cacheGhostSilhouette(cache) {
  const prince = cache.getImage("kid");
  const mask = document.createElement("canvas");
  mask.width = prince.width;
  mask.height = prince.height;
  const context = mask.getContext("2d");
  context.drawImage(prince, 0, 0);
  context.globalCompositeOperation = "source-in";
  context.fillStyle = "#5a6d84";
  context.fillRect(0, 0, mask.width, mask.height);
  cache.addImage(GHOST_SILHOUETTE, null, mask);
  cache.updateFrameData(GHOST_SILHOUETTE, cache.getFrameData("kid"));
}

function isCompleteLevelOne(map) {
  const { width, height } = map?.size ?? {};
  if (map?.number !== 1 || !Number.isSafeInteger(width) || width < 1 ||
      !Number.isSafeInteger(height) || height < 1 || !Array.isArray(map.room) || map.room.length !== width * height ||
      ![PrinceJS.Level.TYPE_DUNGEON, PrinceJS.Level.TYPE_PALACE].includes(map.type) ||
      !Array.isArray(map.guards) || !Array.isArray(map.events)) {
    return false;
  }

  const positionsPerRoom = 30; // LevelBuilder reads three rows of ten tiles.
  const roomIds = new Set();
  for (const room of map.room) {
    if (room?.id === -1) {
      continue;
    }
    if (!Number.isInteger(room?.id) || room.id < 1 || roomIds.has(room.id) ||
        !Array.isArray(room.tile) || room.tile.length !== positionsPerRoom ||
        !room.tile.every((tile) => Number.isInteger(tile?.element) && Number.isInteger(tile.modifier))) {
      return false;
    }
    roomIds.add(room.id);
  }

  const hasSpawn = (actor) => roomIds.has(actor?.room) && Number.isInteger(actor.location) &&
    actor.location >= 0 && actor.location < positionsPerRoom && (actor.direction === -1 || actor.direction === 1);
  return hasSpawn(map.prince) && map.guards.every(hasSpawn);
}

// This adapter runs only inside the local Carrera frame. The individual entry keeps its states.
export function registerRaceGame(game, frame) {
  const emit = (name, detail) => frame.dispatchEvent(new CustomEvent(name, { detail }));
  let failed = false;
  function fileFailed(key) {
    failed = true;
    emit("carrera:failed", key === "level" ? "map" : "asset");
  }
  const boot = new PrinceJS.Boot(game);
  boot.preload = function () {
    this.load.onFileError.addOnce(fileFailed);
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
    this.load.onFileError.remove(fileFailed);
    if (failed) {
      return;
    }
    if (!isCompleteLevelOne(this.game.cache.getJSON("level"))) {
      emit("carrera:failed", "map");
      return;
    }
    cacheGhostSilhouette(this.game.cache);
    frame.addEventListener("carrera:unlock-audio", () => {
      this.game.sound.context?.resume().catch(() => {});
    }, { once: true });
    frame.addEventListener("carrera:start", () => this.state.start("Game"), { once: true });
    const cache = this.game.cache;
    const ghostRooms = new Set(cache.getJSON("level").room.map(({ id }) => id).filter((id) => id > 0));
    emit("carrera:loaded", ({ room, frame }) => ghostRooms.has(room) && Boolean(cache.getFrameByName("kid", frame)));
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
  let life = 0;
  let ghost;
  let rivalPose;
  let sampleGhost;
  let reportGhostDraw;
  level.create = function () {
    PrinceJS.Game.prototype.create.call(this);
    life++;
    ghost = this.game.make.sprite(0, 0, "shadow", "shadow-15");
    ghost.name = "Carrera Ghost";
    ghost.anchor.setTo(0, 1);
    ghost.alpha = 0.86;
    ghost.visible = false;
    // Keep the Ghost visible over the local Prince and below the foreground tiles.
    this.world.addAt(ghost, this.world.getIndex(this.kid) + 1);
  };

  function clearGhostPath(from, to) {
    const room = level.level.rooms[from.room];
    const { cache } = game;
    const fromFrame = cache.getFrameByName("kid", from.frame);
    const toFrame = cache.getFrameByName("kid", to.frame);
    if (!room || !fromFrame || !toFrame) {
      return false;
    }
    // Include the real Ghost art and the original Prince bounds, even with a crop.
    const fromShadow = shadowCounterpart(cache, fromFrame);
    const toShadow = shadowCounterpart(cache, toFrame);
    const width = Math.max(fromFrame.sourceSizeW, toFrame.sourceSizeW, fromShadow?.sourceSizeW ?? 0, toShadow?.sourceSizeW ?? 0);
    const height = Math.max(fromFrame.sourceSizeH, toFrame.sourceSizeH, fromShadow?.sourceSizeH ?? 0, toShadow?.sourceSizeH ?? 0);
    const left = Math.min(from.x, to.x) - (from.face === 1 ? width : 0);
    const right = Math.max(from.x, to.x) + (from.face === -1 ? width : 0);
    const top = Math.min(from.y, to.y) - height;
    const bottom = Math.max(from.y, to.y);
    if (left < 0 || top < 0 || right > PrinceJS.ROOM_WIDTH || bottom > PrinceJS.ROOM_HEIGHT) {
      return false;
    }
    const roomX = room.x * PrinceJS.ROOM_WIDTH;
    const roomY = room.y * PrinceJS.ROOM_HEIGHT;
    const swept = new Phaser.Rectangle(roomX + left, roomY + top, right - left, bottom - top);
    return room.tiles.every((tile) => {
      if (!tile.isBarrier()) {
        return true;
      }
      const collision = PrinceJS.Tile.Base.prototype.getBounds.call(tile).offset(roomX, roomY);
      // Wall art starts above its solid row and can overlap the clear path above it.
      if (tile.element === PrinceJS.Level.TILE_WALL && swept.bottom < collision.top) {
        return true;
      }
      // Base bounds include a fully closed gate even when the local gate is raised.
      const bounds = PrinceJS.Tile.Base.prototype.getBoundsAbs.call(tile);
      return !swept.intersects(bounds) && !swept.intersects(collision);
    });
  }

  function drawGhost() {
    if (!ghost) {
      return;
    }
    const room = rivalPose && level.level.rooms[rivalPose.room];
    const cache = level.game.cache;
    const princeFrame = room && !finished && level.kid.alive && level.kid.room === rivalPose.room &&
      cache.getFrameByName("kid", rivalPose.frame);
    ghost.visible = Boolean(princeFrame);
    if (!princeFrame) {
      return;
    }

    const shadowFrame = shadowCounterpart(cache, princeFrame);
    const selected = shadowFrame ?? princeFrame;
    const atlas = shadowFrame ? "shadow" : GHOST_SILHOUETTE;
    const changedFrame = ghost.key !== atlas || ghost.frameName !== selected.name;
    if (ghost.cropRect && (changedFrame || !rivalPose.crop)) {
      ghost.crop(null);
    }
    if (ghost.key !== atlas) {
      ghost.loadTexture(atlas, selected.name);
    } else if (changedFrame) {
      ghost.frameName = selected.name;
    }

    ghost.x = room.x * PrinceJS.ROOM_WIDTH + rivalPose.x;
    ghost.y = room.y * PrinceJS.ROOM_HEIGHT + rivalPose.y;
    ghost.scale.x = -rivalPose.face;
    if (rivalPose.crop) {
      // The observed crop is local to the frame. Shadow Man can have different dimensions.
      const [x, y, width, height] = rivalPose.crop;
      const left = Math.max(0, x);
      const top = Math.max(0, y);
      const right = Math.min(x + width, selected.width);
      const bottom = Math.min(y + height, selected.height);
      ghost.visible = right > left && bottom > top;
      if (ghost.visible) {
        ghost.crop(new Phaser.Rectangle(left, top, right - left, bottom - top));
      }
    }
  }

  frame.addEventListener("carrera:ghost", ({ detail }) => {
    rivalPose = detail;
    drawGhost();
  });
  frame.addEventListener("carrera:ghost-sampler", ({ detail }) => {
    sampleGhost = detail;
  }, { once: true });
  frame.addEventListener("carrera:ghost-draw-reporter", ({ detail }) => {
    reportGhostDraw = detail;
  });
  frame.addEventListener("carrera:stop", () => {
    finished = true;
    drawGhost();
    window.clearTimeout(retryTimer);
    retryTimer = undefined;
  }, { once: true });
  level.update = function () {
    if (!finished) {
      PrinceJS.Game.prototype.update.call(this);
    }
  };
  level.preRender = function () {
    if (sampleGhost && ghost) {
      rivalPose = sampleGhost(clearGhostPath);
      drawGhost();
      // Phaser has already updated the stage transforms for this frame.
      if (ghost.visible) {
        ghost.updateTransform();
      }
      reportGhostDraw?.(ghost.visible && ghost.inCamera);
    }
  };
  level.updateWorld = function () {
    if (finished) {
      return;
    }
    PrinceJS.Game.prototype.updateWorld.call(this);
    if (finished) {
      return;
    }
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
    const { kid } = this;
    const room = this.level.rooms[kid.room];
    const crop = kid.cropRect;
    const pose = kid.alive && room ? {
      room: kid.room,
      x: kid.x - room.x * PrinceJS.ROOM_WIDTH,
      y: kid.y - room.y * PrinceJS.ROOM_HEIGHT,
      face: kid.charFace,
      frame: kid.frameName,
      ...(crop ? { crop: [crop.x, crop.y, crop.width, crop.height] } : {})
    } : null;
    // A null pose marks a death. An unavailable room clears the queued observation instead.
    emit("carrera:pose", { room: kid.alive && !room ? null : kid.room, life, pose });
    if (!sampleGhost) {
      drawGhost();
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
    ghost = undefined;
    if (!finished) {
      emit("carrera:pose", { room: null, life, pose: null });
    }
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
