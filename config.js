export const GAME_WIDTH = 3000;
export const GAME_HEIGHT = 3000;
export const PLAYER_SPEED = 4;
export const PLAYER_INITIAL_RADIUS = 12;
export const FOOD_RADIUS = 6;
export const FOOD_COUNT = 250;
export const FOOD_SCORE_VALUE = 1;
export const FOOD_SPAWN_INTERVAL = 500; // ms between trying to spawn new food

export const VIEWPORT_SCALE_FACTOR = 1.0;
export const MIN_VIEWPORT_SCALE = 0.3;
export const MAX_VIEWPORT_SCALE = 1.5;
export const PREVIEW_VIEWPORT_SCALE = 0.15; // Fixed smaller scale for lobby preview
export const LERP_FACTOR = 0.08;

export const SCORE_PER_SEGMENT = 10; // How many score points per segment
export const SEGMENT_DISTANCE_FACTOR = 0.8; // How far segments trail (as factor of radius)
export const SCORE_TO_RADIUS_RATIO = 10; // Determines how radius grows with score

export const EAT_RADIUS_MULTIPLIER = 1.15; // How much bigger a snake needs to be to eat another (e.g., 1.15 = 15% bigger)
export const EAT_SCORE_TRANSFER_RATIO = 0.5; // % of eaten snake's score transferred to eater