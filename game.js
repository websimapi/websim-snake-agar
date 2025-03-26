import * as config from 'config';
import { room, spawnFood } from './network.js';
import {
    updateRenderArea,
    playerElements,
    foodElements,
    gameArea,
    previewArea,
    targetViewportCenter,
    currentViewportCenter,
    viewportScale, // Keep import for reading
    setViewportScale, // Import setter
    showDeathMessage,
    clearAreaElements,
    updateLeaderboard,
} from './render.js';
import { getRandomColor, distance } from './utils.js';
import { returnToLobby } from './lobby.js'; // Import for death handling

// --- Game State ---
export let gameStarted = false;
let animationFrameId = null;
let mousePos = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
let lastFoodSpawnTime = 0;

// --- Main Loop ---

/**
 * The main game loop, handles input, movement, collisions, and rendering.
 */
function gameTick() {
    if (!gameStarted) {
        // Should not happen if loop is managed correctly, but acts as a safeguard.
        console.warn("gameTick called while game not started");
        return;
    }

    const playerPresence = room.presence[room.clientId];

    // Check if player is dead or hasn't fully joined yet
    if (!playerPresence || playerPresence.dead) {
        // Player is dead. Stop movement/updates, keep rendering the scene.
        // The death message is shown via the network request handler (`handleGameDeath`)
        updateRenderArea(null, false); // Continue rendering the game world
        updateLeaderboard(); // Keep leaderboard updated
        animationFrameId = requestAnimationFrame(gameTick); // Keep loop running for rendering
        return; // Don't process movement/collisions if dead
    }

    // --- Player Movement ---
    const screenPlayerX = window.innerWidth / 2; // Player is always at the center of the screen
    const screenPlayerY = window.innerHeight / 2;
    const angle = Math.atan2(mousePos.y - screenPlayerY, mousePos.x - screenPlayerX);

    const currentX = playerPresence.x;
    const currentY = playerPresence.y;
    // Speed adjusted by radius: slower when larger
    const speedFactor = Math.max(0.2, config.PLAYER_INITIAL_RADIUS / Math.max(playerPresence.radius, config.PLAYER_INITIAL_RADIUS)); // Ensure speed doesn't drop too low
    const speed = config.PLAYER_SPEED * speedFactor;

    let nextX = currentX + Math.cos(angle) * speed;
    let nextY = currentY + Math.sin(angle) * speed;

    // Boundary checks - prevent player from going outside game world
    const clampedRadius = Math.max(1, playerPresence.radius); // Ensure radius is positive
    nextX = Math.max(clampedRadius, Math.min(config.GAME_WIDTH - clampedRadius, nextX));
    nextY = Math.max(clampedRadius, Math.min(config.GAME_HEIGHT - clampedRadius, nextY));

    // --- Segment Update ---
    const currentSegments = playerPresence.segments || {};
    const newSegments = {};
    const targetSegmentCount = Math.floor((playerPresence.score || 0) / config.SCORE_PER_SEGMENT);

    // Add the head's previous position as the first segment's target
    if (targetSegmentCount > 0) {
        newSegments[0] = { x: currentX, y: currentY }; // Use the position *before* moving
    }

    // Shift existing segments, ensuring indices are numbers and sorted
    const currentIndices = Object.keys(currentSegments).map(Number).sort((a, b) => a - b);
    for (let i = 0; i < Math.min(currentIndices.length, targetSegmentCount - 1); i++) {
        const currentIndex = currentIndices[i];
        if (currentSegments[currentIndex]) { // Check if segment data exists
            newSegments[i + 1] = currentSegments[currentIndex];
        }
    }

    // --- Presence Update ---
    // Send presence update optimistically before collision checks for smoother perceived movement
    room.updatePresence({
        x: nextX,
        y: nextY,
        segments: newSegments,
        // Only include other fields if they change, but for simplicity, we resend score/radius/color
        score: playerPresence.score,
        radius: playerPresence.radius,
        color: playerPresence.color,
        dead: playerPresence.dead, // Should be false here
        deathReason: null,
    });

    // --- Collision Detection ---
    let eatenFoodId = null;
    let killedByPlayerId = null;
    let killedPlayerId = null; // ID of player this client killed

    // Food collision
    const foodState = room.roomState.food || {};
    for (const foodId in foodState) {
        const foodData = foodState[foodId];
        if (foodData) {
            const dist = distance(nextX, nextY, foodData.x, foodData.y);
            if (dist < playerPresence.radius + config.FOOD_RADIUS) {
                eatenFoodId = foodId;
                break; // Eat one food per tick
            }
        }
    }

    // Player collision
    for (const otherId in room.presence) {
        if (otherId === room.clientId) continue; // Skip self
        const otherPlayer = room.presence[otherId];
        // Skip dead or invalid players
        if (!otherPlayer || otherPlayer.dead || otherPlayer.x === undefined || otherPlayer.y === undefined) continue;

        const otherSegments = otherPlayer.segments || {};
        const otherRadius = otherPlayer.radius || config.PLAYER_INITIAL_RADIUS;

        // Check collision with other player's head
        const headDist = distance(nextX, nextY, otherPlayer.x, otherPlayer.y);
        const myRadius = playerPresence.radius || config.PLAYER_INITIAL_RADIUS;

        if (headDist < Math.max(myRadius, otherRadius)) { // Potential collision
            if (myRadius > otherRadius * config.EAT_RADIUS_MULTIPLIER) {
                // Eat smaller player
                console.log(`Collision: Eating player ${otherId}`);
                killedPlayerId = otherId;
                break; // Stop checking after eating someone
            } else if (otherRadius > myRadius * config.EAT_RADIUS_MULTIPLIER) {
                // Get eaten by larger player
                console.log(`Collision: Eaten by player ${otherId}`);
                killedByPlayerId = otherId;
                break; // Stop checking after being marked for death
            } else {
                // Head-on collision between similar sized players -> Both die
                console.log(`Collision: Head-on with ${otherId}`);
                killedByPlayerId = otherId; // Mark self for death
                // Send request for other player to die too
                room.requestPresenceUpdate(otherId, { type: 'head_collision', with: room.peers[room.clientId]?.username || 'Player' });
                break; // Stop checking
            }
        }

        // Check collision with other player's segments
        const segmentIndices = Object.keys(otherSegments).map(Number).sort((a, b) => a - b);
        for (const index of segmentIndices) {
            const segment = otherSegments[index];
            if (!segment) continue;
            const segDist = distance(nextX, nextY, segment.x, segment.y);
            // Colliding with a segment kills the player running into it
            if (segDist < otherRadius * 0.9) { // Use other player's radius for segment size
                console.log(`Collision: Ran into segment of player ${otherId}`);
                killedByPlayerId = otherId; // Mark self for death (ran into other player)
                break; // Stop checking segments for this player
            }
        }
        if (killedByPlayerId) break; // Stop checking other players if already marked for death
    }

    // --- Process Collisions ---
    let needsPresenceUpdate = false;
    const updatedPresence = {};

    if (eatenFoodId) {
        const newScore = (playerPresence.score || 0) + config.FOOD_SCORE_VALUE;
        const newRadius = config.PLAYER_INITIAL_RADIUS * Math.sqrt(1 + newScore / config.SCORE_TO_RADIUS_RATIO);
        updatedPresence.score = newScore;
        updatedPresence.radius = newRadius;
        needsPresenceUpdate = true;

        // Optimistically remove food locally & request server removal
        // Note: Local removal is mainly visual, server state is source of truth
        if (foodElements[eatenFoodId]) removeFoodElement(eatenFoodId, foodElements, gameArea);
        // if (previewFoodElements[eatenFoodId]) removeFoodElement(eatenFoodId, previewFoodElements, previewArea); // Might not be needed often
        room.updateRoomState({ food: { [eatenFoodId]: null } });

        // Check if we need to spawn more food
        const currentTime = Date.now();
        if (currentTime - lastFoodSpawnTime > config.FOOD_SPAWN_INTERVAL) {
            const currentFoodCount = Object.keys(room.roomState.food || {}).filter(id => room.roomState.food[id] !== null).length;
            if (currentFoodCount < config.FOOD_COUNT * 0.8) { // Spawn if below 80%
                spawnFood();
                lastFoodSpawnTime = currentTime;
            }
        }
    }

    if (killedPlayerId) {
        const killedPlayerData = room.presence[killedPlayerId];
        if (killedPlayerData) {
            const scoreGain = Math.floor((killedPlayerData.score || 0) * config.EAT_SCORE_TRANSFER_RATIO);
            const newScore = (updatedPresence.score ?? playerPresence.score) + scoreGain; // Use already updated score if food was also eaten
            const newRadius = config.PLAYER_INITIAL_RADIUS * Math.sqrt(1 + newScore / config.SCORE_TO_RADIUS_RATIO);
            updatedPresence.score = newScore;
            updatedPresence.radius = newRadius;
            needsPresenceUpdate = true;

            // Request the other player be marked as dead
            room.requestPresenceUpdate(killedPlayerId, { type: 'eaten', by: room.peers[room.clientId]?.username || 'Player' });
        }
    }

    if (killedByPlayerId) {
        const killerPlayer = room.presence[killedByPlayerId];
        const killerName = room.peers[killedByPlayerId]?.username || 'Player';
        let reason = `Killed by ${killerName}`;
        // Check if it was a head-on collision or running into segments
        // This distinction relies on which collision was detected first.
        // The logic above prioritizes head-on, then segment collision.
        // If head-on occurred, requestPresenceUpdate was already sent to the other player.
        const headDist = distance(nextX, nextY, killerPlayer.x, killerPlayer.y);
        const myRadius = playerPresence.radius || config.PLAYER_INITIAL_RADIUS;
        const otherRadius = killerPlayer.radius || config.PLAYER_INITIAL_RADIUS;
        if (headDist < Math.max(myRadius, otherRadius) && Math.abs(myRadius - otherRadius) < myRadius * (config.EAT_RADIUS_MULTIPLIER - 1)) {
            reason = `Head-on collision with ${killerName}`;
        } else if (otherRadius <= myRadius * config.EAT_RADIUS_MULTIPLIER) { // If killed by smaller/equal or ran into segment
            reason = `Ran into ${killerName}`;
        }

        updatedPresence.dead = true;
        updatedPresence.deathReason = reason;
        needsPresenceUpdate = true;
        handleGameDeath(reason); // Trigger visual death confirmation immediately
    }

    // Send combined presence update if anything changed
    if (needsPresenceUpdate) {
        room.updatePresence(updatedPresence);
    }

    // --- Render ---
    updateRenderArea(null, false);
    updateLeaderboard(); // Update leaderboard during game too

    // --- Loop ---
    if (!updatedPresence.dead) { // Only continue loop if not dead
        animationFrameId = requestAnimationFrame(gameTick);
    } else {
        // If dead, ensure loop stops after this frame renders the dead state.
        // The loop might be restarted by requestAnimationFrame before the dead flag check,
        // so we explicitly cancel it here if needed.
        if (animationFrameId) {
            cancelAnimationFrame(animationFrameId);
            animationFrameId = null;
        }
        console.log("Player died, stopping game loop.");
        // Death message display is handled by handleGameDeath/showDeathMessage
    }
}

/**
 * Handles the game logic consequences of the player dying.
 * @param {string} reason The reason for death.
 */
export function handleGameDeath(reason) {
    console.log("handleGameDeath called, reason:", reason);
    if (gameStarted) { // Only show message if game was actually running
        showDeathMessage(reason, () => {
            // This callback runs when 'Back to Lobby' is clicked
            room.updatePresence({ dead: false, x: -1000, y: -1000, score: 0, radius: config.PLAYER_INITIAL_RADIUS, segments: {} }); // Reset presence
            returnToLobby(); // Transition UI back to lobby
        });
    }
    // Stop the game loop if it's somehow still running
    if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
    }
}

/**
 * Starts the game logic and rendering loop.
 */
export function startGame() {
    if (gameStarted) return;
    console.log("Starting game...");
    gameStarted = true;

    // Reset relevant game state if needed (e.g., viewport)
    // Cannot reassign imported bindings directly. Modify properties instead.
    targetViewportCenter.x = config.GAME_WIDTH / 2;
    targetViewportCenter.y = config.GAME_HEIGHT / 2;
    currentViewportCenter.x = config.GAME_WIDTH / 2;
    currentViewportCenter.y = config.GAME_HEIGHT / 2;
    setViewportScale(config.VIEWPORT_SCALE_FACTOR); // Use setter function

    // Initial player state
    const startX = Math.random() * (config.GAME_WIDTH - 200) + 100; // Start away from edges
    const startY = Math.random() * (config.GAME_HEIGHT - 200) + 100;
    room.updatePresence({
        x: startX,
        y: startY,
        radius: config.PLAYER_INITIAL_RADIUS,
        score: 0,
        color: getRandomColor(),
        segments: {}, // Start with empty object for segments
        dead: false,
        deathReason: null,
    });

    // Set initial viewport focus on the player
    targetViewportCenter.x = startX;
    targetViewportCenter.y = startY;
    currentViewportCenter.x = startX;
    currentViewportCenter.y = startY;

    // Clear any leftover elements from previous game sessions
    clearAreaElements(gameArea);

    // Start the game loop
    if (animationFrameId) cancelAnimationFrame(animationFrameId); // Ensure no duplicate loops
    animationFrameId = requestAnimationFrame(gameTick);

    // Focus game container (useful if keyboard controls were added)
    gameArea.focus();
}

/**
 * Stops the game logic and rendering loop.
 */
export function stopGame() {
    if (!gameStarted) return;
    console.log("Stopping game...");
    gameStarted = false;
    if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
    }
    // Optionally clear game elements immediately
    // clearAreaElements(gameArea);
}

/**
 * Sets up game-related event listeners.
 */
export function setupGameListeners() {
    window.addEventListener('mousemove', (event) => {
        mousePos.x = event.clientX;
        mousePos.y = event.clientY;
    });
}