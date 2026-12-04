import levelOne from "../assets/maps/level1.json" with { type: "json" };
import kidAtlas from "../assets/gfx/kid.json" with { type: "json" };

export const GHOST_ROOMS = new Set(levelOne.room.map(({ id }) => id).filter((id) => id > 0));
export const GHOST_FRAMES = new Set(Object.keys(kidAtlas.frames));
